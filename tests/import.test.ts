import { beforeEach, describe, expect, it, vi } from 'vitest';
import { guessAisle } from '../src/domain/aisle-guess';
import { parseIngredientLine } from '../src/domain/ingredient-line';
import { readPastedRecipe, readRecipePage, type RecipeText } from '../src/domain/recipe-page';
import { fetchPage } from '../src/lib/fetch-page';
import { ServiceError } from '../src/services/errors';
import { importRecipe, readRecipeFromText, readRecipeFromUrl } from '../src/services/import';
import { addRecipe, getRecipe, searchRecipes, updateRecipe } from '../src/services/recipes';
import { updateRotation } from '../src/services/rotation';
import { createShoppingList } from '../src/services/shopping';
import { emptyDatabase } from './helpers';

vi.mock('../src/lib/fetch-page', () => ({ fetchPage: vi.fn() }));

const page = (...blocks: unknown[]) => `<html><head>${blocks.map((block) => `<script type="application/ld+json">${typeof block === 'string' ? block : JSON.stringify(block)}</script>`).join('')}</head></html>`;
const stew = {
  '@context': 'https://schema.org', '@type': 'Recipe', name: 'Bean &amp; beef stew', recipeYield: ['6', '6 bowls'], nutrition: { proteinContent: '31.5 g' },
  recipeIngredient: ['500 g beef', '2 cups water', '1/4 cup chopped cilantro'], recipeInstructions: [{ '@type': 'HowToStep', text: 'Brown the beef.' }, { '@type': 'HowToStep', text: 'Simmer.' }],
};
const read = (block: unknown) => readRecipePage(page(block)) as RecipeText;

describe('reading an ingredient line', () => {
  it.each([
    ['150g (5oz) chicken breast (, finely sliced)', 150, 'g', 'Chicken breast', 'finely sliced'],
    ['300g / 10oz chicken or other protein (, sliced (Note 2))', 300, 'g', 'Chicken', 'or other protein, sliced'],
    ['2 pounds boneless (skinless chicken thighs (you can use chicken breast))', 2, 'lb', 'Chicken thighs', 'boneless, skinless, you can use chicken breast'],
    ['3-4 garlic cloves (minced)', 4, 'clove', 'Garlic', 'minced'],
    ['¼ cup olive oil + 1 tablespoon for cooking', 0.25, 'cup', 'Olive oil', '+ 1 tablespoon for cooking'],
    ['1½ cups chopped fresh cilantro', 1.5, 'cup', 'Fresh coriander', 'chopped'],
    ['1 1/2 tsp salt', 1.5, 'tsp', 'Salt', ''],
    ['1/2 cup plus 2 tbsp milk', 0.5, 'cup', 'Milk', 'plus 2 tbsp'],
    ['1 - small carrot', 1, null, 'Carrot', 'small'],
    ['2 - cans canned whole peeled tomatoes', 2, 'can', 'Canned whole peeled tomatoes', ''],
    ['pinch - ground pepper', 1, 'pinch', 'Ground pepper', ''],
    ['2 x 400g tins tomatoes', 2, 'can', 'Tomatoes', '400g'],
    ['1 (14 oz) can black beans, drained', 1, 'can', 'Black beans', '14 oz, drained'],
    ['4 whole cloves', 4, null, 'Whole cloves', ''],
    ['1 large red capsicum / bell pepper (, sliced)', 1, null, 'Red capsicum', 'large, bell pepper, sliced'],
    ['Salt and pepper to taste', null, null, 'Salt and pepper', 'to taste'],
    ['Lettuce, tomato, pita bread', null, null, 'Lettuce, tomato, pita bread', ''],
  ])('%s', (line, quantity, unit, name, note) => {
    expect(parseIngredientLine(line)).toEqual({ quantity, unit, name, note, originalText: line });
  });
  it.each(['', '()', '1/0 cup', '((((', '½', '99999999999 g x', '(note 1'])('copes with %j', (line) => {
    const { quantity } = parseIngredientLine(line);
    expect(quantity === null || (quantity > 0 && Number.isFinite(quantity))).toBe(true);
  });
  it.each([['Chicken stock', 'pantry', false], ['Chicken thighs', 'meat_fish', false], ['Coconut milk', 'international', false], ['Unsalted butter', 'chilled', false], ['Ground coriander', 'herbs_spices', true], ['Fresh coriander', 'fruit_veg', false], ['Olive oil', 'pantry', true], ['Moon dust', 'other', false]])('guesses an aisle for %s', (name, aisle, pantryStaple) => {
    expect(guessAisle(name)).toEqual({ aisle, pantryStaple });
  });
});

describe('reading a page', () => {
  it('reads schema.org data', () => {
    expect(read(stew)).toEqual({ name: 'Bean & beef stew', servings: 6, proteinPerPortion: 31.5, ingredients: stew.recipeIngredient, steps: ['Brown the beef.', 'Simmer.'] });
  });
  it('finds the recipe among other data, broken data and line breaks', () => {
    expect((readRecipePage(page('{broken', { '@graph': [{ '@type': 'WebSite' }, { ...stew, '@type': ['Recipe', 'NewsArticle'] }] })) as RecipeText).servings).toBe(6);
    expect((readRecipePage(page('{"@type":"Recipe","name":"Pie","recipeIngredient":["1 egg"],"recipeInstructions":"Mix.\nBake."}')) as RecipeText).ingredients).toEqual(['1 egg']);
  });
  it('reads steps in every usual shape', () => {
    const steps = (recipeInstructions: unknown) => read({ ...stew, recipeInstructions }).steps;
    expect(steps('<ol><li>1. Mix &amp; rest.</li><li>2. Bake.</li></ol>')).toEqual(['Mix & rest.', 'Bake.']);
    expect(steps(['Mix.', 'Bake.'])).toEqual(['Mix.', 'Bake.']);
    expect(steps([{ '@type': 'HowToSection', name: 'MAKE THE SAUCE', itemListElement: [{ '@type': 'HowToStep', text: 'Whisk.' }, { '@type': 'HowToStep', text: 'Chill.' }] }])).toEqual(['Make the sauce: Whisk.', 'Chill.']);
  });
  it('does not guess what is missing', () => {
    expect(read({ '@type': 'Recipe', name: 'X', recipeIngredient: ['1 egg'], nutrition: { proteinContent: '9 g', servingSize: '100 g' } })).toMatchObject({ servings: null, proteinPerPortion: null, steps: [] });
    expect(readRecipePage('<p>No data</p>')).toBeNull();
    expect(readRecipePage(page({ '@type': 'Recipe', name: 'Empty' }))).toBeNull();
  });
  it.each([false, 'False', 'https://schema.org/False'])('respects a paywall marked %j, even with the recipe in the page', (isAccessibleForFree) => {
    expect(readRecipePage(page({ ...stew, isAccessibleForFree }))).toBe('paywalled');
    expect(readRecipePage(page(stew, { '@type': 'WebPage', hasPart: { isAccessibleForFree } }))).toBe('paywalled');
  });
  it('stays quick on hostile pages', () => {
    const start = performance.now();
    for (const bad of ['<script'.repeat(300_000), '<script type="application/ld+json">'.repeat(50_000), page({ ...stew, name: '<a '.repeat(100_000) })]) readRecipePage(bad);
    for (const bad of ['(note 1'.repeat(70), '('.repeat(500), '1 '.repeat(250), '- '.repeat(250)]) parseIngredientLine(bad);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe('reading pasted text', () => {
  it('uses the headings, and skips the rest of the page', () => {
    expect(readPastedRecipe(`Chicken tinga\nA lovely story about my trip.\nServes 4\nPrep time: 10 minutes\n\nIngredients\nFor the sauce:\n▢ 2 tomatoes\n1\nonion, sliced\n\nInstructions\nStep 1\nBlend the sauce.\n2. Simmer for 10 minutes.\n\nNutrition\nProtein: 38 g\nNotes\nFreezes well.`))
      .toEqual({ name: 'Chicken tinga', servings: 4, proteinPerPortion: 38, ingredients: ['▢ 2 tomatoes', '1 onion, sliced'], steps: ['Blend the sauce.', 'Simmer for 10 minutes.'] });
  });
  it('sorts lines by their amounts when there are no headings', () => {
    expect(readPastedRecipe('Quick eggs\n2 eggs\n1 tbsp butter\nMelt the butter.\nFry the eggs.')).toMatchObject({ name: 'Quick eggs', ingredients: ['2 eggs', '1 tbsp butter'], steps: ['Melt the butter.', 'Fry the eggs.'] });
  });
});

describe('importing', () => {
  const url = 'https://www.example.com/stew/';
  const serve = (html: string, at = url) => vi.mocked(fetchPage).mockResolvedValue({ url: at, html });
  beforeEach(async () => { await emptyDatabase(); vi.mocked(fetchPage).mockReset(); });

  it('shows what it found and saves nothing', async () => {
    serve(page(stew), `${url}?utm_source=x`);
    const found = await readRecipeFromUrl('example.com/stew');
    expect(fetchPage).toHaveBeenCalledWith('https://example.com/stew');
    expect(found).toMatchObject({ name: 'Bean & beef stew', sourceUrl: url, existing: null, check: [] });
    expect(found.ingredients[2]).toMatchObject({ name: 'Coriander', aisle: 'fruit_veg', originalText: '1/4 cup chopped cilantro' });
    expect(await searchRecipes()).toEqual([]);
  });
  it('keeps your own aisles, whatever the guess', async () => {
    await addRecipe({ name: 'Mine', servings: 1, ingredients: [{ name: 'Beef', aisle: 'frozen', pantryStaple: true }] });
    serve(page(stew));
    expect((await readRecipeFromUrl(url)).ingredients[0]).toMatchObject({ aisle: 'frozen', pantryStaple: true });
  });
  it('saves a draft, which stays out of the rotation and shopping lists until approved', async () => {
    serve(page(stew));
    const { saved } = await importRecipe({ url });
    expect(saved).toMatchObject({ status: 'draft', servings: 6, sourceUrl: url });
    const plan = () => updateRotation({ action: 'set_order', slots: [{ recipeId: saved!.id }] });
    const shop = () => createShoppingList({ batches: [{ recipeId: saved!.id }] });
    await expect(plan()).rejects.toThrow(/draft/i);
    await expect(shop()).rejects.toThrow(/draft/);
    await updateRecipe(saved!.id, { status: 'active' });
    await plan();
    expect((await shop()).items.map((item) => item.name)).toEqual(['Coriander', 'Beef']); // and no water
  });
  it('never changes a recipe you already have from that link', async () => {
    const mine = await addRecipe({ name: 'My stew', servings: 4, sourceUrl: 'http://example.com/stew' });
    serve(page(stew));
    const result = await importRecipe({ url });
    expect(result).toMatchObject({ saved: null, existing: { id: mine.id, name: 'My stew', hasIngredients: false, archived: false }, found: { name: 'Bean & beef stew' } });
    expect(await getRecipe(mine.id)).toEqual(mine);
    // What Claude is told to do next, once you agree.
    const { ingredients, steps, servings, proteinPerPortion } = result.found!;
    expect((await updateRecipe(mine.id, { ingredients, steps, servings: servings!, proteinPerPortion })).after).toMatchObject({ name: 'My stew', servings: 6, steps: ['Brown the beef.', 'Simmer.'] });
  });
  it('says when the number of portions is a placeholder', async () => {
    serve(page({ ...stew, recipeYield: undefined }));
    const { saved, check } = await importRecipe({ url });
    expect(saved!.servings).toBe(4);
    expect(check.join()).toMatch(/placeholder/);
  });
  it.each(['https://cooking.nytimes.com/recipes/1', 'http://www.nytimes.com/x', 'cooking.nytimes.com/recipes/1'])('does not even open %s', async (address) => {
    await expect(importRecipe({ url: address })).rejects.toThrow(/paywall/);
    expect(fetchPage).not.toHaveBeenCalled();
  });
  it('asks for a paste when a page cannot be used, and saves nothing', async () => {
    serve(page({ ...stew, isAccessibleForFree: false }));
    await expect(importRecipe({ url })).rejects.toThrow(/paywall.*Paste/);
    serve('<h1>Tinga</h1>');
    await expect(importRecipe({ url })).rejects.toThrow(/no recipe data.*Paste/);
    vi.mocked(fetchPage).mockRejectedValue(new ServiceError('invalid', 'That site does not allow automatic import. Paste the recipe instead.'));
    await expect(importRecipe({ url })).rejects.toThrow(/Paste/);
    expect(await searchRecipes()).toEqual([]);
  });
  it('reads pasted text the same way', async () => {
    expect(await readRecipeFromText('Tacos\nServes 4\nIngredients\n500 g beef\nMethod\nCook.')).toMatchObject({ name: 'Tacos', servings: 4, sourceUrl: null, ingredients: [{ name: 'Beef', quantity: 500, unit: 'g', aisle: 'meat_fish' }], steps: ['Cook.'] });
    await expect(readRecipeFromText('Tacos')).rejects.toThrow(/Ingredients/);
  });
});
