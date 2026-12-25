import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPage } from '../src/lib/fetch-page';
import { serveMcp } from '../src/mcp/endpoint';
import { addRecipe, updateRecipe } from '../src/services/recipes';
import { updateRotation } from '../src/services/rotation';
import { connect, RESOURCE, testAuth } from './claude';
import { emptyDatabase } from './helpers';

vi.mock('../src/lib/fetch-page', () => ({ fetchPage: vi.fn() }));

let client: Client;
beforeEach(async () => {
  await emptyDatabase();
  const auth = testAuth();
  const { tokens } = await connect(auth);
  client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(RESOURCE), {
    requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
    fetch: async (url, init) => {
      const request = new Request(url, init);
      request.headers.set('host', 'localhost:3000');
      return serveMcp(request, auth);
    },
  }));
});
afterEach(async () => { vi.restoreAllMocks(); await client.close(); });

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const [block] = result.content as { type: 'text'; text: string }[];
  return { failed: result.isError === true, text: block!.text };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ok = async (name: string, args?: Record<string, unknown>): Promise<any> => {
  const { failed, text } = await call(name, args);
  expect(failed, text).toBe(false);
  return JSON.parse(text);
};
const nobody = '00000000-0000-4000-8000-000000000000';
const curry = { name: 'Curry', servings: 8, proteinPerPortion: 30, ingredients: [
  { name: 'Chicken thighs', quantity: 1, unit: 'kg' as const, aisle: 'meat_fish' as const }, { name: 'Salt', pantryStaple: true }], steps: ['Cook it'] };

describe('the tool list', () => {
  it('has every tool, says which only read, and offers no delete', async () => {
    const { tools } = await client.listTools();
    const reads = tools.filter((tool) => tool.annotations?.readOnlyHint).map((tool) => tool.name).sort();
    const writes = tools.filter((tool) => tool.annotations?.readOnlyHint === false).map((tool) => tool.name).sort();
    expect(reads).toEqual(['get_cook_log', 'get_recipe', 'get_rotation', 'get_shopping_list', 'search_recipes']);
    expect(writes).toEqual(['add_recipe', 'create_shopping_list', 'import_recipe', 'log_cook', 'update_recipe', 'update_rotation', 'update_shopping_list']);
    expect(tools).toHaveLength(12);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.description).toBeTruthy();
      if (!tool.annotations?.readOnlyHint) expect(typeof tool.annotations?.destructiveHint).toBe('boolean');
      // Claude refuses a choice of shapes at the top level.
      expect(tool.inputSchema.type).toBe('object');
      for (const key of ['anyOf', 'oneOf', 'allOf']) expect(tool.inputSchema).not.toHaveProperty(key);
    }
  });
  it('tells Claude how to use it', () => expect(client.getInstructions()).toMatch(/Monday/));
});

describe('recipes', () => {
  it('add_recipe, search_recipes and get_recipe', async () => {
    const added = await ok('add_recipe', curry);
    expect(added).toMatchObject({ name: 'Curry', proteinIsEstimate: true, proteinAgainstTarget: '5 g under your 35 to 45 g target', url: `http://localhost:3000/recipes/${added.id}` });
    expect(await ok('search_recipes', { query: 'chicken' })).toMatchObject([{ id: added.id, timesMade: 0 }]);
    expect(await ok('search_recipes', { query: 'tofu' })).toEqual([]);
    const found = await ok('get_recipe', { recipeId: added.id });
    expect(found.ingredients[0]).toMatchObject({ quantity: 1000, unit: 'g' });
    expect(found.scaled).toEqual({ portions: 4, ingredients: ['500 g Chicken thighs', 'Salt'] });
  });
  it('update_recipe changes only what is given and returns before and after', async () => {
    const { id } = await addRecipe(curry);
    const { before, after } = await ok('update_recipe', { recipeId: id, tweaks: 'Less salt' });
    expect([before.tweaks, after.tweaks]).toEqual(['', 'Less salt']);
    expect(after.ingredients).toEqual(before.ingredients);
  });
  it('update_recipe archives and restores, but not a recipe in the rotation', async () => {
    const { id } = await addRecipe(curry);
    expect((await ok('update_recipe', { recipeId: id, archived: true })).after.archivedAt).toBeTruthy();
    expect(await ok('search_recipes')).toEqual([]);
    expect((await ok('update_recipe', { recipeId: id, archived: false })).after.archivedAt).toBeNull();
    await updateRotation({ action: 'set_order', slots: [{ recipeId: id }] });
    expect(await call('update_recipe', { recipeId: id, archived: true })).toMatchObject({ failed: true, text: expect.stringMatching(/rotation/) });
  });
});

describe('import_recipe', () => {
  const url = 'https://example.com/pie';
  const data = { '@type': 'Recipe', name: 'Pie', recipeYield: 4, recipeIngredient: ['500 g mince'], recipeInstructions: ['Bake.'] };
  it('saves a draft to approve, and shows a recipe you already have without changing it', async () => {
    vi.mocked(fetchPage).mockResolvedValue({ url, html: `<script type="application/ld+json">${JSON.stringify(data)}</script>` });
    const { saved, check } = await ok('import_recipe', { url });
    expect(saved).toMatchObject({ status: 'draft', sourceUrl: url, proteinIsEstimate: true });
    expect(check).toEqual([]);
    expect(await ok('import_recipe', { url })).toMatchObject({ saved: null, existing: { id: saved.id, hasIngredients: true }, found: { name: 'Pie' } });
    expect(await ok('search_recipes')).toHaveLength(1);
    expect((await ok('update_recipe', { recipeId: saved.id, status: 'active' })).after.status).toBe('active');
  });
  it('explains a paywall and says it reaches the web', async () => {
    expect(await call('import_recipe', { url: 'https://cooking.nytimes.com/recipes/1' })).toMatchObject({ failed: true, text: expect.stringMatching(/Paste/) });
    const { tools } = await client.listTools();
    expect(tools.filter((tool) => tool.annotations?.openWorldHint).map((tool) => tool.name)).toEqual(['import_recipe']);
  });
});

describe('cooks', () => {
  it('log_cook records today by default, and get_cook_log finds it', async () => {
    const { id } = await addRecipe(curry);
    const { cook, stats } = await ok('log_cook', { recipeId: id, rating: 'love', notes: 'More chilli' });
    expect(cook.cookedOn).toBe((await ok('get_rotation')).today);
    expect(stats).toMatchObject({ timesMade: 1, lastRating: 'love' });
    expect(await ok('get_cook_log', { rating: 'love' })).toMatchObject([{ recipeName: 'Curry', notes: 'More chilli' }]);
    expect(await ok('get_cook_log', { rating: 'ok' })).toEqual([]);
  });
});

describe('the rotation', () => {
  it("answers what's next, and update_rotation makes each change", async () => {
    const [a, b, c] = [await addRecipe(curry), await addRecipe({ ...curry, name: 'Stew' }), await addRecipe({ ...curry, name: 'Pie' })];
    const names = (rotation: { weeks: { name?: string; recipe: { name: string } | null }[] }) => rotation.weeks.map((week) => week.recipe?.name ?? null);
    expect(names((await ok('update_rotation', { action: 'set_order', slots: [{ recipeId: a.id }, { recipeId: b.id, portions: 6 }] })).after)).toEqual(['Curry', 'Stew']);
    const rotation = await ok('get_rotation');
    expect(rotation.weeks[1]).toMatchObject({ portions: 6, status: 'planned', recipe: { recipeId: b.id } });
    const week = rotation.thisWeek;
    const change = await ok('update_rotation', { action: 'skip', week });
    expect([names(change.before), names(change.after)]).toEqual([['Curry', 'Stew'], [null, 'Curry']]);
    expect(names((await ok('update_rotation', { action: 'restore', week })).after)).toEqual(['Curry', 'Stew']);
    const swapped = (await ok('update_rotation', { action: 'swap', week, recipeId: c.id })).after;
    expect(names(swapped)).toEqual(['Pie', 'Stew']);
    expect(swapped.weeks[0].insteadOf.name).toBe('Curry');
    await ok('update_rotation', { action: 'restore', week });
    expect(names((await ok('update_rotation', { action: 'swap_with_next_week', week })).after)).toEqual(['Stew', 'Curry']);
    await ok('update_rotation', { action: 'restore', week });
    const slots = rotation.order.map(({ slotId, recipeId }: { slotId: string; recipeId: string }) => ({ slotId, recipeId }));
    expect((await ok('update_rotation', { action: 'set_order', slots: [...slots, { recipeId: c.id }] })).after.order).toHaveLength(3);
  });
  it('explains a change with something missing', async () => {
    expect((await call('update_rotation', { action: 'swap', week: '2099-01-05' })).text).toMatch(/recipeId/);
    expect((await call('update_rotation', { action: 'skip' })).text).toMatch(/week/);
  });
});

describe('shopping lists', () => {
  it('create_shopping_list, get_shopping_list and update_shopping_list', async () => {
    expect(await call('get_shopping_list')).toMatchObject({ failed: true, text: expect.stringMatching(/no shopping list yet/) });
    const { id } = await addRecipe(curry);
    const list = await ok('create_shopping_list', { batches: [{ recipeId: id }, { recipeId: id, portions: 8 }] });
    expect(list.aisles).toMatchObject([{ aisle: 'Meat and fish', items: [{ name: 'Chicken thighs', toBuy: '1.5 kg', ticked: false }] }, { aisle: 'Check at home', items: [{ name: 'Salt' }] }]);
    const [chicken, salt] = list.aisles.map((aisle: { items: { id: string }[] }) => aisle.items[0]!.id);
    const { before, after } = await ok('update_shopping_list', { listId: list.id, tick: [chicken], need: [salt], add: [{ name: 'Milk', aisle: 'chilled' }] });
    expect(before.text).toContain('Chicken');
    expect(after.text).toBe('Curry\n\nDairy, eggs and chilled:\n- Milk\n\nOther:\n- Salt');
    expect(await ok('get_shopping_list')).toMatchObject({ id: list.id, text: after.text, otherListsInUse: [] });
  });
  it('refuses a recipe with no ingredients, and an empty change', async () => {
    const { id } = await addRecipe(curry);
    const list = await ok('create_shopping_list', { batches: [{ recipeId: id }] });
    expect((await call('update_shopping_list', { listId: list.id })).text).toMatch(/Say what to change/);
    await updateRecipe(id, { ingredients: [] });
    expect((await call('create_shopping_list', { batches: [{ recipeId: id }] })).text).toMatch(/no ingredients/);
  });
});

describe('errors', () => {
  it.each([['get_recipe', { recipeId: nobody }], ['get_recipe', { recipeId: 'made-up' }], ['update_recipe', { recipeId: nobody, name: 'x' }], ['log_cook', { recipeId: nobody }],
    ['get_shopping_list', { listId: 'made-up' }], ['update_shopping_list', { listId: nobody, name: 'x' }], ['create_shopping_list', { batches: [{ recipeId: nobody }] }]])('%s says what was not found', async (name, args) => {
    expect(await call(name, args)).toMatchObject({ failed: true, text: expect.stringMatching(/does not exist/) });
  });
  it.each([['add_recipe', { name: 'x' }, /servings/], ['add_recipe', { ...curry, surprise: 1 }, /surprise/], ['log_cook', { recipeId: nobody, cookedOn: '2999-01-01' }, /up to today/],
    ['log_cook', { recipeId: nobody, rating: 'amazing' }, /rating/], ['search_recipes', { limit: 9999 }, /limit/]] as const)('%s explains bad input', async (name, args, message) => {
    const { failed, text } = await call(name, args);
    expect(failed).toBe(true);
    expect(text).toMatch(message);
  });
  it('hides the details of a server fault', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { getDb } = await import('../src/db');
    vi.spyOn(getDb(), 'transaction').mockRejectedValueOnce(new Error('secret connection string'));
    const { failed, text } = await call('add_recipe', curry);
    expect(failed).toBe(true);
    expect(text).toMatch(/nothing was changed/);
    expect(text).not.toMatch(/secret/);
    expect(log).toHaveBeenCalled();
  });
});
