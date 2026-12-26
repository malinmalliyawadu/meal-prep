'use server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { disconnect } from '@/lib/connections';
import { formatDate } from '@/domain/dates';
import { asTheme, THEME_COOKIE } from '@/lib/theme';
import type { z } from 'zod';
import { ServiceError } from '@/services/errors';
import { saveRegularFood, saveSupplement, setDietSettings, setRegularFoodArchived, setSupplementArchived, type dietSettingsInput, type regularFoodInput, type supplementInput } from '@/services/diet';
import { addLeftovers, correctPortions, markMeal, setMealBatch, type leftoversInput, type mealBatchInput, type mealMarkInput, type portionsLeftInput } from '@/services/batches';
import { logCook, setCookArchived, updateCook, type CookChanges, type NewCook } from '@/services/cook-log';
import { setIngredientMatch, setIngredientWeight, setLineSettings, type lineSettingsInput, type matchInput, type weightInput } from '@/services/ingredient-foods';
import { readRecipeFromText, readRecipeFromUrl, type ImportedRecipe } from '@/services/import';
import { addRecipe, getRecipe, setRecipeArchived, updateRecipe, type NewRecipe, type Recipe } from '@/services/recipes';
import { updateRotation, type RotationChange } from '@/services/rotation';
import { setNutritionProfile, type profileInput } from '@/services/targets';
import { createShoppingList, updateShoppingList, type ListChanges, type NewList } from '@/services/shopping';

export type ActionResult = { error: string } | undefined;

/** The service names fields as the MCP tools do. The site shows the form's labels. */
const FIELD_LABELS: Record<string, string> = {
  name: 'Name', sourceUrl: 'Link to the original', servings: 'Portions it makes', proteinPerPortion: 'Protein', tweaks: 'My tweaks',
  tags: 'Tags', ingredients: 'Ingredient', steps: 'Step', cookedOn: 'Date', rating: 'Rating', notes: 'Notes', portions: 'Portions',
  quantity: 'Amount', measure: 'Measure', timesPerWeek: 'Times a week', doses: 'Nutrient', mealShare: 'Share for one meal', portionsLeft: 'Portions left',
  dateOfBirth: 'Date of birth', sex: 'Sex', proteinTarget: 'Protein',
  grams: 'Weight', shareEaten: 'Share eaten', foodId: 'Food', usdaFoodId: 'USDA food',
};

async function attempt<T>(work: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await work() };
  } catch (error) {
    if (error instanceof ServiceError) return { error: error.message.replace(/^\w+/gm, (field) => FIELD_LABELS[field] ?? field) };
    console.error(error);
    return { error: 'That did not save because of a problem on the server. Your changes are still here, so try again.' };
  }
}

export async function saveRecipeAction(id: string | null, input: NewRecipe): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(async () => (id ? (await updateRecipe(id, input)).after : await addRecipe(input)));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect(`/recipes/${result.value.id}`);
}

/** Reads a recipe for you to check. Nothing is saved until you save the form. */
export async function readRecipeAction(from: { url: string } | { text: string }, into: string | null): Promise<{ error: string } | { found: ImportedRecipe; recipe: Recipe | null }> {
  await requireUser();
  try {
    const found = 'url' in from ? await readRecipeFromUrl(from.url) : await readRecipeFromText(from.text);
    const id = into ?? found.existing?.id;
    return { found, recipe: id ? await getRecipe(id) : null };
  } catch (error) {
    if (error instanceof ServiceError) return { error: error.message.replace(/^(url|text): /, '') };
    console.error(error);
    return { error: 'Couldn’t read that because of a problem on the server. Try again, or paste the recipe.' };
  }
}

export async function approveRecipeAction(id: string): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => updateRecipe(id, { status: 'active' }));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
}

export async function archiveRecipeAction(id: string, archived: boolean): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setRecipeArchived(id, archived));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect(archived ? '/recipes' : `/recipes/${id}`);
}

export async function logCookAction(input: NewCook): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => logCook(input));
  if ('error' in result) return result;
  const { alreadyLogged, cook } = result.value;
  if (alreadyLogged) return { error: `You’ve already logged this for ${formatDate(cook.cookedOn!)}, so nothing was added. To change it, edit that cook.` };
  revalidatePath('/', 'layout');
  redirect('/');
}

export async function saveCookAction(recipeId: string, cookId: string, input: CookChanges): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => updateCook(cookId, input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect(`/recipes/${recipeId}#cook-log`);
}

export async function setMealBatchAction(input: z.input<typeof mealBatchInput>, goTo?: '/'): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setMealBatch(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  if (goTo) redirect(goTo);
}

export async function markMealAction(input: z.input<typeof mealMarkInput>, goTo?: '/'): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => markMeal(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  if (goTo) redirect(goTo);
}

export async function correctPortionsAction(input: z.input<typeof portionsLeftInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => correctPortions(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
}

export async function addLeftoversAction(input: z.input<typeof leftoversInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => addLeftovers(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect('/batches');
}

export async function setCookArchivedAction(id: string, archived: boolean): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setCookArchived(id, archived));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
}

export async function updateRotationAction(change: RotationChange, goTo?: '/'): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => updateRotation(change));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  if (goTo) redirect(goTo);
}

export async function createShoppingListAction(input: NewList): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => createShoppingList(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect(`/shopping/${result.value.id}`);
}

export async function updateShoppingListAction(id: string, change: ListChanges, goTo?: '/shopping'): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => updateShoppingList(id, change));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  if (goTo) redirect(goTo);
}

export async function disconnectAction(clientId: string): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => disconnect(clientId));
  if ('error' in result) return { error: 'Still connected because of a problem on the server. Try again.' };
  revalidatePath('/settings');
}

export async function setThemeAction(theme: string) {
  await requireUser();
  (await cookies()).set(THEME_COOKIE, asTheme(theme), { maxAge: 31_536_000, sameSite: 'lax', path: '/', httpOnly: true, secure: process.env.APP_URL?.startsWith('https:') });
  revalidatePath('/', 'layout');
}

export async function saveMatchAction(input: z.input<typeof matchInput>, goTo?: { recipeId: string } | 'matches'): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setIngredientMatch(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  if (goTo) redirect(goTo === 'matches' ? '/foods/match' : `/recipes/${goTo.recipeId}/amounts`);
}

export async function saveWeightAction(input: z.input<typeof weightInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setIngredientWeight(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
}

export async function saveLineSettingsAction(recipeId: string, lineId: string, input: z.input<typeof lineSettingsInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setLineSettings(recipeId, lineId, input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
}

export async function saveNutritionProfileAction(input: z.input<typeof profileInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setNutritionProfile(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
}

export async function saveRegularFoodAction(id: string | null, input: z.input<typeof regularFoodInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => saveRegularFood(id, input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect('/diet');
}

export async function saveSupplementAction(id: string | null, input: z.input<typeof supplementInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => saveSupplement(id, input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect('/diet');
}

/** Stops counting a regular food or supplement, or counts it again. */
export async function stopCountingAction(what: 'food' | 'supplement', id: string, stopped: boolean): Promise<ActionResult> {
  await requireUser();
  const result = await attempt<unknown>(() => (what === 'food' ? setRegularFoodArchived(id, stopped) : setSupplementArchived(id, stopped)));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
  redirect('/diet');
}

export async function saveDietSettingsAction(input: z.input<typeof dietSettingsInput>): Promise<ActionResult> {
  await requireUser();
  const result = await attempt(() => setDietSettings(input));
  if ('error' in result) return result;
  revalidatePath('/', 'layout');
}
