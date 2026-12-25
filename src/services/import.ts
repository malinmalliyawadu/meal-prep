import { isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { ingredients as ingredientTable, recipes } from '../db/schema';
import { guessAisle } from '../domain/aisle-guess';
import { DEFAULT_PORTIONS } from '../domain/constants';
import { parseIngredientLine } from '../domain/ingredient-line';
import { matchKey } from '../domain/ingredient-names';
import { readPastedRecipe, readRecipePage, type RecipeText } from '../domain/recipe-page';
import { fetchPage } from '../lib/fetch-page';
import { parse, ServiceError } from './errors';
import { addRecipe } from './recipes';

/** Never fetched, even if the page would answer, because reading it needs a subscription. */
const PAYWALLED = ['nytimes.com'];
const paywalled = () => new ServiceError('invalid', 'That recipe is behind a paywall, so it can’t be imported. Paste the recipe instead.');

export const importInput = z.strictObject({ url: z.string().trim().min(1, 'Enter the recipe’s web address').max(2000) });
const pasteInput = z.strictObject({ text: z.string().trim().min(1, 'Paste the recipe first').max(50_000, 'That is too long. Paste only the recipe') });

type Found = Awaited<ReturnType<typeof readRecipeFromUrl>>;
/** Pasted text has no link. */
export type ImportedRecipe = Omit<Found, 'sourceUrl'> & { sourceUrl: string | null };

/** Reads a recipe page and saves nothing. */
export async function readRecipeFromUrl(url: string, db: Executor = getDb()) {
  const given = parse(importInput, { url }).url;
  const address = /^[a-z][a-z\d+.-]*:/i.test(given) ? given : `https://${given}`;
  assertNotPaywalled(address);
  const page = await fetchPage(address);
  assertNotPaywalled(page.url);
  const recipe = readRecipePage(page.html);
  if (recipe === 'paywalled') throw paywalled();
  if (!recipe) throw new ServiceError('invalid', 'That page has no recipe data to read. Paste the recipe instead.');
  const sourceUrl = withoutTracking(page.url);
  return { ...(await describe(recipe, db)), sourceUrl, existing: await findBySource([address, page.url], db) };
}

/** Reads pasted text and saves nothing. */
export async function readRecipeFromText(text: string, db: Executor = getDb()): Promise<ImportedRecipe> {
  const recipe = readPastedRecipe(parse(pasteInput, { text }).text);
  if (!recipe.ingredients.length && !recipe.steps.length) throw new ServiceError('invalid', 'Couldn’t find ingredients or steps in that. Put the word “Ingredients” above the ingredients and “Method” above the steps.');
  return { ...(await describe(recipe, db)), sourceUrl: null, existing: null };
}

/**
 * For Claude. A new recipe is saved as a draft, which stays out of the rotation and shopping lists.
 * For a link you already have, nothing is saved, so an import can never overwrite a recipe unseen.
 */
export async function importRecipe(input: z.input<typeof importInput>, db: Executor = getDb()) {
  const { existing, check, ...recipe } = await readRecipeFromUrl(parse(importInput, input).url, db);
  if (existing) return { saved: null, existing, found: recipe, check };
  return { saved: await addRecipe({ ...recipe, servings: recipe.servings ?? DEFAULT_PORTIONS, status: 'draft' }, db), existing: null, found: null, check };
}

async function describe(recipe: RecipeText, db: Executor) {
  const lines = recipe.ingredients.map(parseIngredientLine).slice(0, 100);
  const known = await knownIngredients(lines.map((line) => matchKey(line.name)), db);
  const check = [
    !recipe.name && 'No name was found.',
    recipe.servings === null && `It doesn’t say how many portions it makes. ${DEFAULT_PORTIONS} is a placeholder, so check it.`,
    !lines.length && 'No ingredients were found.',
    !recipe.steps.length && 'No steps were found.',
    recipe.ingredients.length > 100 && 'Only the first 100 ingredients were read.',
  ].filter((line) => line !== false);
  return {
    name: (recipe.name || 'Untitled recipe').slice(0, 200), servings: recipe.servings, proteinPerPortion: recipe.proteinPerPortion, steps: recipe.steps, check,
    ingredients: lines.map((line) => ({ ...line, ...(known.get(matchKey(line.name)) ?? guessAisle(line.name)) })),
  };
}

/** Your own aisle and staple settings win over a guess. */
async function knownIngredients(keys: string[], db: Executor) {
  if (!keys.length) return new Map();
  const list = sql`array[${sql.join(keys.map((key) => sql`${key}`), sql`, `)}]::text[]`;
  const rows = await db.select({ key: ingredientTable.matchKey, aliases: ingredientTable.aliases, aisle: ingredientTable.aisle, pantryStaple: ingredientTable.pantryStaple })
    .from(ingredientTable).where(sql`${ingredientTable.matchKey} = any(${list}) or ${ingredientTable.aliases} && ${list}`);
  return new Map(rows.flatMap(({ key, aliases, ...own }) => [...aliases, key].map((name) => [name, own] as const)));
}

async function findBySource(urls: string[], db: Executor) {
  const wanted = urls.map(sourceKey);
  const rows = await db.select({ id: recipes.id, name: recipes.name, sourceUrl: recipes.sourceUrl, archivedAt: recipes.archivedAt,
    hasIngredients: sql<boolean>`exists (select 1 from recipe_ingredients line where line.recipe_id = "recipes"."id")`,
  }).from(recipes).where(isNotNull(recipes.sourceUrl)).orderBy(sql`${recipes.archivedAt} nulls first`, recipes.createdAt);
  const match = rows.find((row) => wanted.includes(sourceKey(row.sourceUrl!)));
  return match ? { id: match.id, name: match.name, archived: match.archivedAt !== null, hasIngredients: match.hasIngredients } : null;
}

function assertNotPaywalled(address: string) {
  if (!URL.canParse(address)) return; // fetchPage explains this one
  const { hostname } = new URL(address);
  if (PAYWALLED.some((site) => hostname === site || hostname.endsWith(`.${site}`))) throw paywalled();
}

function withoutTracking(address: string): string {
  const url = new URL(address);
  for (const name of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|mc_|igshid$)/i.test(name)) url.searchParams.delete(name);
  return url.href;
}

/** The same page, whether or not it was saved with www, http or a final slash. */
function sourceKey(address: string): string {
  const url = new URL(withoutTracking(address));
  return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}`;
}
