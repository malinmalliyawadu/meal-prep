import { asc, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { foodMeasures, foods, nutritionProfile, regularFoods, supplementNutrients, supplements } from '../db/schema';
import { addUp, knownAmount, type NutritionLine } from '../domain/nutrition';
import { addDoses, dailyDoses, DOSE_FORM_KEYS, DOSE_UNITS, doseProblem, overLimits, SUPPLEMENT_NUTRIENTS } from '../domain/supplements';
import { parse, ServiceError } from './errors';
import { loadFoodValues } from './nutrition';
import { getMyTargets, getNutritionProfile } from './targets';

const timesPerWeek = z.number().positive('Use a number above zero').max(100, 'Use 100 or less');
const sourceName = { nzfcd: 'FOODfiles', usda_sr: 'USDA' } as const;

/** Weights the databases give for a food, such as "1 slice". Its own come before the USDA food's. */
export async function listMeasures(foodId: string, usdaFoodId: string | null, db: Executor = getDb()) {
  const rows = await db.select({ foodId: foods.id, source: foods.source, sourceFoodId: foods.sourceFoodId, label: foodMeasures.label, grams: foodMeasures.grams }).from(foodMeasures)
    .innerJoin(foods, eq(foods.id, foodMeasures.foodId)).where(inArray(foodMeasures.foodId, usdaFoodId ? [foodId, usdaFoodId] : [foodId])).orderBy(asc(foodMeasures.position));
  const seen = new Set<string>();
  return rows.sort((a, b) => Number(b.foodId === foodId) - Number(a.foodId === foodId)).flatMap(({ label, grams, source, sourceFoodId }) => {
    if (!grams || seen.has(label)) return [];
    seen.add(label);
    return [{ label, grams, from: `${sourceName[source]} ${sourceFoodId}` }];
  });
}

export type RegularFood = Awaited<ReturnType<typeof readFoods>>[number];
async function readFoods(db: Executor, id?: string) {
  const usda = alias(foods, 'usda_food');
  const rows = await db.select({
    id: regularFoods.id, quantity: regularFoods.quantity, measure: regularFoods.measure, measureGrams: regularFoods.measureGrams, measureFrom: regularFoods.measureFrom, guess: regularFoods.guess,
    timesPerWeek: regularFoods.timesPerWeek, archivedAt: regularFoods.archivedAt,
    food: { id: foods.id, source: foods.source, sourceFoodId: foods.sourceFoodId, name: foods.name, foodGroup: foods.foodGroup }, usdaFood: { id: usda.id, source: usda.source, sourceFoodId: usda.sourceFoodId, name: usda.name },
  }).from(regularFoods).innerJoin(foods, eq(foods.id, regularFoods.foodId)).leftJoin(usda, eq(usda.id, regularFoods.usdaFoodId)).where(id ? eq(regularFoods.id, id) : undefined).orderBy(asc(regularFoods.createdAt), asc(regularFoods.id));
  return rows.map((row) => ({ ...row, /** Each time you eat it. */ grams: row.quantity * row.measureGrams }));
}
export type SavedSupplement = Awaited<ReturnType<typeof readSupplements>>[number];
async function readSupplements(db: Executor, id?: string) {
  const rows = await db.select({ id: supplements.id, name: supplements.name, timesPerWeek: supplements.timesPerWeek, archivedAt: supplements.archivedAt }).from(supplements).where(id ? eq(supplements.id, id) : undefined).orderBy(asc(supplements.createdAt), asc(supplements.id));
  const doses = rows.length ? await db.select().from(supplementNutrients).where(inArray(supplementNutrients.supplementId, rows.map((row) => row.id))).orderBy(asc(supplementNutrients.position)) : [];
  return rows.map((row) => ({ ...row, doses: doses.filter((dose) => dose.supplementId === row.id).map(({ nutrient, amount, unit, form }) => ({ nutrient, amount, unit, form })) }));
}

async function find<T>(read: (db: Executor, id: string) => Promise<T[]>, id: string, what: string, db: Executor): Promise<T> {
  const [row] = z.uuid().safeParse(id).success ? await read(db, id) : [];
  if (!row) throw new ServiceError('not_found', `That ${what} does not exist.`);
  return row;
}
export const getRegularFood = (id: string, db: Executor = getDb()) => find(readFoods, id, 'regular food', db);
export const getSupplement = (id: string, db: Executor = getDb()) => find(readSupplements, id, 'supplement', db);

export const regularFoodInput = z.strictObject({
  foodId: z.uuid(),
  /** Fills in vitamin K. Not given keeps what is saved. */
  usdaFoodId: z.uuid().nullable().optional(),
  quantity: z.number().positive('Use an amount above zero').max(10_000, 'Use 10,000 or less'),
  /** One of the food's own measures, such as "1 slice". Empty means grams of the part you eat. */
  measure: z.string().max(500).nullable().default(null),
  guess: z.boolean().default(false),
  timesPerWeek,
});
/** Adds one, or changes it when there is an id. */
export async function saveRegularFood(id: string | null, input: z.input<typeof regularFoodInput>, db: Executor = getDb()) {
  const { foodId, measure, ...rest } = parse(regularFoodInput, input);
  return db.transaction(async (tx) => {
    const before = id ? await getRegularFood(id, tx) : null;
    const [food] = await tx.select({ source: foods.source, name: foods.name }).from(foods).where(eq(foods.id, foodId));
    if (!food) throw new ServiceError('not_found', 'That food does not exist.');
    if (food.source !== 'nzfcd') throw new ServiceError('invalid', 'Choose a food from the New Zealand database. USDA foods only fill in vitamin K and weights.');
    const usdaFoodId = rest.usdaFoodId === undefined ? (before?.food.id === foodId ? before.usdaFood?.id ?? null : null) : rest.usdaFoodId;
    if (usdaFoodId && (await tx.select({ source: foods.source }).from(foods).where(eq(foods.id, usdaFoodId)))[0]?.source !== 'usda_sr') throw new ServiceError('invalid', 'Choose a USDA food for vitamin K and weights.');
    const found = measure === null ? null : (await listMeasures(foodId, usdaFoodId, tx)).find(({ label }) => label === measure)
      // A newer release may have dropped the measure you chose before.
      ?? (before?.food.id === foodId && before.measure === measure ? { label: measure, grams: before.measureGrams, from: before.measureFrom } : undefined);
    if (found === undefined) throw new ServiceError('invalid', `measure: ${food.name} has no weight for “${measure}”. Choose another, or use grams.`);
    const values = { ...rest, foodId, usdaFoodId, measure, measureGrams: found?.grams ?? 1, measureFrom: found?.from ?? '', updatedAt: new Date() };
    const [saved] = id ? await tx.update(regularFoods).set(values).where(eq(regularFoods.id, id)).returning({ id: regularFoods.id }) : await tx.insert(regularFoods).values(values).returning({ id: regularFoods.id });
    return { before, after: await getRegularFood(saved!.id, tx) };
  });
}
/** Stops counting it, or counts it again. Nothing is deleted. */
export async function setRegularFoodArchived(id: string, archived: boolean, db: Executor = getDb()) {
  return db.transaction(async (tx) => {
    const before = await getRegularFood(id, tx);
    await tx.update(regularFoods).set({ archivedAt: archived ? before.archivedAt ?? new Date() : null }).where(eq(regularFoods.id, id));
    return { before, after: await getRegularFood(id, tx) };
  });
}

export const supplementInput = z.strictObject({
  name: z.string().trim().min(1, 'Add a name').max(200),
  timesPerWeek,
  /** From the label, for what you take each time. */
  doses: z.array(z.strictObject({
    nutrient: z.enum(SUPPLEMENT_NUTRIENTS, 'Choose a nutrient'), amount: z.number('Add an amount').positive('Use an amount above zero').max(1_000_000), unit: z.enum(DOSE_UNITS), form: z.enum(DOSE_FORM_KEYS).nullable().default(null),
  }).superRefine((dose, context) => { const message = doseProblem(dose); if (message) context.addIssue({ code: 'custom', message }); })).min(1, 'Add at least one nutrient').max(50)
    .refine((doses) => new Set(doses.map(({ nutrient, form }) => `${nutrient} ${form}`)).size === doses.length, 'The same nutrient is listed twice'),
});
export async function saveSupplement(id: string | null, input: z.input<typeof supplementInput>, db: Executor = getDb()) {
  const { doses, ...values } = parse(supplementInput, input);
  return db.transaction(async (tx) => {
    const before = id ? await getSupplement(id, tx) : null;
    const [saved] = id ? await tx.update(supplements).set({ ...values, updatedAt: new Date() }).where(eq(supplements.id, id)).returning({ id: supplements.id }) : await tx.insert(supplements).values(values).returning({ id: supplements.id });
    const supplementId = saved!.id;
    await tx.delete(supplementNutrients).where(eq(supplementNutrients.supplementId, supplementId));
    await tx.insert(supplementNutrients).values(doses.map((dose, position) => ({ supplementId, position, ...dose })));
    return { before, after: await getSupplement(supplementId, tx) };
  });
}
export async function setSupplementArchived(id: string, archived: boolean, db: Executor = getDb()) {
  return db.transaction(async (tx) => {
    const before = await getSupplement(id, tx);
    await tx.update(supplements).set({ archivedAt: archived ? before.archivedAt ?? new Date() : null }).where(eq(supplements.id, id));
    return { before, after: await getSupplement(id, tx) };
  });
}

const NOTHING = 'Say what to change.';
/** Changes only what is given, or adds a food when there is no id. */
export const regularFoodChanges = regularFoodInput.extend({ measure: regularFoodInput.shape.measure.unwrap().optional(), guess: z.boolean().optional() }).partial().extend({ archived: z.boolean().optional() });
export async function changeRegularFood(id: string | null, input: z.input<typeof regularFoodChanges>, db: Executor = getDb()) {
  const { archived, ...changes } = parse(regularFoodChanges, input);
  const changing = Object.values(changes).some((value) => value !== undefined);
  if (!changing && (archived === undefined || !id)) throw new ServiceError('invalid', id ? NOTHING : 'Give a foodId, quantity and timesPerWeek to add a food.');
  return db.transaction(async (tx) => {
    const before = id ? await getRegularFood(id, tx) : null;
    // 50 g must not turn into 50 slices.
    if (before && changes.quantity === undefined && ((changes.measure !== undefined && changes.measure !== before.measure) || (changes.foodId && changes.foodId !== before.food.id))) throw new ServiceError('invalid', 'quantity: Give the new amount too, as the food or measure is changing.');
    let after = before;
    if (changing) {
      const sameFood = before && (!changes.foodId || changes.foodId === before.food.id);
      after = (await saveRegularFood(id, {
        foodId: changes.foodId ?? before?.food.id as string, usdaFoodId: changes.usdaFoodId, quantity: changes.quantity ?? before?.quantity as number,
        measure: changes.measure !== undefined ? changes.measure : sameFood ? before.measure : null,
        guess: changes.guess ?? (changes.quantity === undefined ? before?.guess : false), timesPerWeek: changes.timesPerWeek ?? before?.timesPerWeek as number,
      }, tx)).after;
    }
    if (archived !== undefined) after = (await setRegularFoodArchived(after!.id, archived, tx)).after;
    return { before, after: after! };
  });
}
/** Changes only what is given, or adds a supplement when there is no id. A given list of doses replaces the whole list. */
export const supplementChanges = supplementInput.partial().extend({ archived: z.boolean().optional() });
export async function changeSupplement(id: string | null, input: z.input<typeof supplementChanges>, db: Executor = getDb()) {
  const { archived, ...changes } = parse(supplementChanges, input);
  const changing = Object.values(changes).some((value) => value !== undefined);
  if (!changing && (archived === undefined || !id)) throw new ServiceError('invalid', id ? NOTHING : 'Give a name, doses and timesPerWeek to add a supplement.');
  return db.transaction(async (tx) => {
    const before = id ? await getSupplement(id, tx) : null;
    let after = before;
    if (changing) after = (await saveSupplement(id, { name: changes.name ?? before?.name as string, timesPerWeek: changes.timesPerWeek ?? before?.timesPerWeek as number, doses: changes.doses ?? before?.doses as z.input<typeof supplementInput>['doses'] }, tx)).after;
    if (archived !== undefined) after = (await setSupplementArchived(after!.id, archived, tx)).after;
    return { before, after: after! };
  });
}

export const dietSettingsInput = z.strictObject({ mealShare: z.number().min(1, 'Use 1 to 100').max(100, 'Use 1 to 100'), mealsPerDay: z.number().min(0.1, 'Use 0.1 to 10').max(10, 'Use 0.1 to 10'), coversMost: z.boolean() }).partial();
export async function setDietSettings(input: z.input<typeof dietSettingsInput>, db: Executor = getDb()) {
  const changes = parse(dietSettingsInput, input);
  return db.transaction(async (tx) => {
    const before = await getNutritionProfile(tx);
    if (!before) throw new ServiceError('invalid', 'Add your date of birth and sex in Settings first.');
    if (Object.keys(changes).length) await tx.update(nutritionProfile).set({ ...changes, updatedAt: new Date() }).where(eq(nutritionProfile.id, 1));
    return { before, after: (await getNutritionProfile(tx))! };
  });
}

export type RestOfDiet = Awaited<ReturnType<typeof getRestOfDiet>>;
/** Everything besides meal prep, as an average day. Food and supplements stay separate. */
export async function getRestOfDiet(db: Executor = getDb()) {
  const [allFoods, allSupplements, mine] = [await readFoods(db), await readSupplements(db), await getMyTargets(db)];
  const eaten = allFoods.filter(({ archivedAt }) => !archivedAt);
  const taken = allSupplements.filter(({ archivedAt }) => !archivedAt);
  const valuesOf = await loadFoodValues(eaten.flatMap(({ food, usdaFood }) => [food.id, usdaFood?.id]), db);
  const lines: NutritionLine[] = eaten.map((item) => ({ id: item.id, name: item.food.name, matters: true, counted: true, grams: (item.grams * item.timesPerWeek) / 7, values: valuesOf(item.food.id, item.usdaFood?.id) }));
  const doses = dailyDoses(taken);
  return {
    /** For adding meal prep to. */
    lines, doses,
    foods: eaten, supplements: taken, stopped: { foods: allFoods.filter(({ archivedAt }) => archivedAt), supplements: allSupplements.filter(({ archivedAt }) => archivedAt) },
    averageDay: { food: addUp(lines, 1), supplements: addDoses(doses) },
    /** Meal prep is not in this yet, so the full amount is higher still. */
    over: overLimits(mine?.targets ?? [], (nutrient) => knownAmount(lines, nutrient), doses),
  };
}
