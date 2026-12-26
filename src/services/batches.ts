import { and, asc, eq, gt, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { batches, cookLogs, mealPlans, mealRecords, recipes } from '../db/schema';
import { MAX_PORTIONS } from '../domain/constants';
import { addDays, daysFrom, formatDate, todayInNz } from '../domain/dates';
import { cookDayFor, MARKS, MEALS, moveOn, walkDays, type Meal, type MealRecord, type MealStatus, type Plan, type PlannedMeal, type Plans } from '../domain/meals';
import { parse, ServiceError } from './errors';
import { lockMeals } from './lock';
import { getRotation } from './rotation';

/** How far ahead to look for the next cook, and to let you skip a meal. */
const HORIZON = 60;
const portionCount = z.int('Use a whole number').max(MAX_PORTIONS);
const batchId = z.uuid('Use a batch id');

async function readBatches(db: Executor) {
  const rows = await db.select({
    id: batches.id, cookId: batches.cookLogId, cookedOn: cookLogs.cookedOn, made: batches.portionsMade, correction: batches.correction,
    removed: sql<boolean>`${cookLogs.archivedAt} is not null`, recipe: { id: recipes.id, name: recipes.name, colour: recipes.colour },
    eaten: sql<number>`(select count(*)::int from ${mealRecords} where ${mealRecords.batchId} = ${batches.id})`,
  }).from(batches).innerJoin(recipes, eq(recipes.id, batches.recipeId)).leftJoin(cookLogs, eq(cookLogs.id, batches.cookLogId)).orderBy(asc(batches.createdAt), asc(batches.id));
  // A cook taken out of the log has nothing left to eat. Putting it back brings the portions back.
  return rows.map(({ correction, ...row }) => ({ ...row, leftovers: row.cookId === null, left: row.removed ? 0 : Math.max(0, row.made + correction - row.eaten) }));
}
export type Batch = Awaited<ReturnType<typeof readBatches>>[number];
export type MealView = { date: string; meal: Meal; status: MealStatus; batch: Batch | null };

/** Where things stand at the start of today. Days that passed with nothing said count as eaten, but nothing is saved here. */
async function loadState(db: Executor) {
  const today = todayInNz();
  const yesterday = addDays(today, -1);
  const rows = await db.select().from(mealPlans);
  const settledTo = rows[0]?.settledTo ?? yesterday;
  const planOf = (meal: Meal): Plan => { const row = rows.find((item) => item.meal === meal); return { current: row?.currentBatchId ?? null, next: row?.nextBatchId ?? null }; };
  const records: MealRecord[] = await db.select().from(mealRecords).where(gt(mealRecords.date, settledTo));
  const all = await readBatches(db);
  const passed = walkDays({ plans: { lunch: planOf('lunch'), dinner: planOf('dinner') }, left: new Map(all.map((batch) => [batch.id, batch.left])), records, from: addDays(settledTo, 1), to: yesterday, today });
  const byId = new Map(all.map((batch) => {
    const left = passed.left.get(batch.id)!;
    return [batch.id, { ...batch, left, eaten: batch.eaten + batch.left - left }];
  }));
  return { today, yesterday, settledTo, records, byId, plans: passed.plans, left: passed.left, passed: passed.meals };
}
type State = Awaited<ReturnType<typeof loadState>>;
const walkFrom = (state: State, days: number, findSpare?: Parameters<typeof walkDays>[0]['findSpare']) => walkDays({ ...state, from: state.today, to: addDays(state.today, days - 1), findSpare }).meals;
const view = (state: State, { date, meal, status, batchId: id }: Pick<PlannedMeal, 'date' | 'meal' | 'status' | 'batchId'>): MealView => ({ date, meal, status, batch: id ? state.byId.get(id) ?? null : null });

/** Reads everything as it was at one moment, so a change saved half way through is not counted twice. */
const atOnce = <T>(db: Executor, work: (db: Executor) => Promise<T>) => (db === getDb() ? getDb().transaction(work, { isolationLevel: 'repeatable read', accessMode: 'read only' }) : work(db));

/** Saves the days that have passed, so a later change to the plan cannot rewrite them. Every change starts here. */
async function settle(tx: Executor): Promise<State> {
  await lockMeals(tx);
  const state = await loadState(tx);
  const assumed = state.passed.filter(({ status }) => status === 'assumed');
  if (assumed.length) await tx.insert(mealRecords).values(assumed.map(({ date, meal, batchId: id }) => ({ date, meal, batchId: id, status: 'eaten' as const, assumed: true }))).onConflictDoNothing();
  if (state.settledTo < state.yesterday || (await tx.select({ meal: mealPlans.meal }).from(mealPlans)).length < MEALS.length) {
    for (const meal of MEALS) await savePlan(tx, meal, state.plans[meal], state.yesterday);
  }
  return loadState(tx);
}
async function savePlan(tx: Executor, meal: Meal, { current, next }: Plan, settledTo: string) {
  const values = { currentBatchId: current, nextBatchId: next, settledTo };
  await tx.insert(mealPlans).values({ meal, ...values }).onConflictDoUpdate({ target: mealPlans.meal, set: values });
}

async function mealsBetween(state: State, from: string, to: string, db: Executor): Promise<MealView[]> {
  const saved = await db.select().from(mealRecords).where(and(gte(mealRecords.date, from), lte(mealRecords.date, to)));
  const ahead = to < state.today ? [] : walkDays({ ...state, from: state.today, to }).meals;
  const known = new Map([...saved.map((row) => ({ ...row, status: row.assumed ? 'assumed' as const : row.status })), ...state.passed, ...ahead].map((item) => [`${item.date} ${item.meal}`, item]));
  const count = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  return daysFrom(from, count).flatMap((date) => MEALS.map((meal) => view(state, known.get(`${date} ${meal}`) ?? { date, meal, status: 'not_recorded', batchId: null })));
}
/** Lunch and dinner for each day: what was eaten, or what is planned. */
export const getMeals = (from: string, to: string, db: Executor = getDb()) => atOnce(db, async (tx) => mealsBetween(await loadState(tx), from, to, tx));

const usable = (state: State) => [...state.byId.values()].filter(({ left }) => left > 0);
/** Batches with portions left. The rest are only listed when asked for. */
export const listBatches = ({ finished = false }: { finished?: boolean } = {}, db: Executor = getDb()) => atOnce(db, async (tx) => {
  const state = await loadState(tx);
  return finished ? [...state.byId.values()].filter(({ removed }) => !removed) : usable(state);
});
const missing = () => new ServiceError('not_found', 'That batch does not exist.');
function find(state: State, id: string): Batch {
  const batch = state.byId.get(id);
  if (!batch) throw missing();
  return batch;
}

export type MealPlan = Awaited<ReturnType<typeof getMealPlan>>;
/** Today's lunch and dinner, the days after, and when to cook. "days" counts today. */
export const getMealPlan = ({ days = 7 }: { days?: number } = {}, db: Executor = getDb()) => atOnce(db, async (tx) => {
  const count = parse(z.int().min(1).max(28), days);
  const state = await loadState(tx);
  const { order } = await getRotation(tx);
  const ahead = walkFrom(state, count);
  const mealToday = (meal: Meal) => {
    const now = ahead.find((item) => item.meal === meal)!;
    return { ...view(state, now), ...batchesOf(state, now.plan) };
  };
  // A batch nobody has chosen yet still puts off the next cook, unless the other meal is using it.
  const findSpare = (left: ReadonlyMap<string, number>, plans: Plans) => {
    const taken = MEALS.flatMap((meal) => [plans[meal].current, plans[meal].next]);
    return [...state.byId.keys()].find((id) => left.get(id)! > 0 && !taken.includes(id)) ?? null;
  };
  const gap = walkFrom(state, HORIZON, findSpare).find(({ status }) => status === 'no_batch');
  return {
    today: state.today, lunch: mealToday('lunch'), dinner: mealToday('dinner'),
    coming: daysFrom(state.today, count).slice(1).map((date) => {
      const [lunch, dinner] = MEALS.map((meal) => view(state, ahead.find((item) => item.date === date && item.meal === meal)!));
      return { date, lunch: lunch!, dinner: dinner! };
    }),
    batches: usable(state),
    /** Empty when there is enough for the next two months. */
    cook: gap ? { cookOn: cookDayFor(gap, state.today), neededFor: { date: gap.date, meal: gap.meal } } : null,
    order, nextRecipe: order[0] ?? null,
  };
});
const batchesOf = (state: State, { current, next }: Plan) => ({ current: current ? state.byId.get(current)! : null, next: next ? state.byId.get(next)! : null });
/** The batches a meal uses from here on. Once today's meal is marked, that means from tomorrow. */
const planNow = (state: State, meal: Meal) => walkFrom(state, 1).find((item) => item.meal === meal)!.plan;

export const mealBatchInput = z.strictObject({ meal: z.enum(MEALS), current: batchId.nullable(), next: batchId.nullable() }).partial().required({ meal: true })
  .refine(({ current, next }) => current !== undefined || next !== undefined, 'Say which batch to use now or next.');
/** Switches a meal to another batch from here on, or sets the one after. Leaves the other alone when only one is given. */
export async function setMealBatch(input: z.input<typeof mealBatchInput>, db: Executor = getDb()) {
  const { meal, ...wanted } = parse(mealBatchInput, input);
  return db.transaction(async (tx) => {
    const state = await settle(tx);
    const was = planNow(state, meal);
    for (const id of [wanted.current, wanted.next]) if (id && find(state, id).left === 0) throw new ServiceError('conflict', `There are no portions of ${find(state, id).recipe.name} left. Choose another batch, or correct its portions first.`);
    const current = wanted.current === undefined ? was.current : wanted.current;
    if (wanted.next && wanted.next === current) throw new ServiceError('invalid', 'next: Choose a different batch from the current one.');
    const next = wanted.next === undefined ? (was.next === current ? null : was.next) : wanted.next;
    const plan = moveOn({ current, next }, state.left);
    await savePlan(tx, meal, plan, state.settledTo);
    const after = await loadState(tx);
    return { meal, before: batchesOf(state, was), after: batchesOf(after, planNow(after, meal)) };
  });
}

export const mealMarkInput = z.strictObject({
  meal: z.enum(MEALS), date: z.iso.date('Use a real date, like 2026-12-28').optional(),
  /** clear takes the mark off again. */
  status: z.enum([...MARKS, 'clear']), batchId: batchId.optional(),
});
/** Says what happened at one meal, today by default. Portions left follow from it. */
export async function markMeal(input: z.input<typeof mealMarkInput>, db: Executor = getDb()) {
  const { meal, date = todayInNz(), status, batchId: chosen } = parse(mealMarkInput, input);
  return db.transaction(async (tx) => {
    const state = await settle(tx);
    const { today } = state;
    if (date > today && status !== 'skipped' && status !== 'clear') throw new ServiceError('invalid', 'date: A meal still to come can only be skipped. To change what is planned, switch the batch.');
    if (date > addDays(today, HORIZON) || date < addDays(today, -365)) throw new ServiceError('invalid', `date: Use a date in the past year or the next ${HORIZON} days.`);
    const at = async (from: State) => (await mealsBetween(from, date, date, tx)).find((item) => item.meal === meal)!;
    const before = await at(state);
    if (status === 'skipped' || status === 'clear') {
      if (chosen) throw new ServiceError('invalid', 'batchId: Leave this out unless the meal was eaten or swapped.');
    } else if (status === 'swapped' && !chosen) throw new ServiceError('invalid', 'batchId: Say which batch it was swapped for.');
    else if (status === 'swapped' && before.status === 'planned' && before.batch?.id === chosen) throw new ServiceError('invalid', 'batchId: That batch is already planned for this meal. Mark it as eaten.');

    const same = and(eq(mealRecords.date, date), eq(mealRecords.meal, meal));
    if (status === 'clear') await tx.delete(mealRecords).where(same);
    else {
      let id: string | null = null;
      if (status !== 'skipped') {
        id = chosen ?? before.batch?.id ?? (date === today ? planNow(state, meal).current : null);
        if (!id) throw new ServiceError('invalid', 'batchId: Say which batch was eaten.');
        const batch = find(state, id);
        const [saved] = await tx.select({ batchId: mealRecords.batchId }).from(mealRecords).where(same);
        if (batch.left === 0 && saved?.batchId !== id) throw new ServiceError('conflict', `There are no portions of ${batch.recipe.name} left. Correct its portions first.`);
        if (batch.cookedOn && batch.cookedOn > date) throw new ServiceError('conflict', `${batch.recipe.name} was cooked on ${formatDate(batch.cookedOn)}, after this meal.`);
      }
      const values = { status, batchId: id, assumed: false };
      await tx.insert(mealRecords).values({ date, meal, ...values }).onConflictDoUpdate({ target: [mealRecords.date, mealRecords.meal], set: values });
    }
    return { before, after: await at(await loadState(tx)) };
  });
}

const changeBatch = (id: string, db: Executor, change: (tx: Executor, batch: Batch) => Promise<unknown>) => db.transaction(async (tx) => {
  const before = find(await settle(tx), id);
  await change(tx, before);
  return { before, after: find(await loadState(tx), id) };
});
export const portionsLeftInput = z.strictObject({ batchId, portionsLeft: portionCount.min(0, 'Use 0 or more') });
/** Sets how many portions are left now, for when the count is wrong. Past meals stay as they are. */
export async function correctPortions(input: z.input<typeof portionsLeftInput>, db: Executor = getDb()) {
  const { batchId: id, portionsLeft } = parse(portionsLeftInput, input);
  return changeBatch(id, db, (tx, batch) => {
    if (batch.removed) throw new ServiceError('conflict', 'This cook was removed from the log. Put it back first.');
    return tx.update(batches).set({ correction: portionsLeft - batch.made + batch.eaten }).where(eq(batches.id, id));
  });
}

/** Which meals a new batch is for: start on it now, or have it next. */
export const useForInput = z.strictObject({ lunch: z.enum(['now', 'next']), dinner: z.enum(['now', 'next']) }).partial();
export type UseFor = z.input<typeof useForInput>;
async function useBatch(tx: Executor, id: string, useFor: UseFor) {
  for (const meal of MEALS) {
    if (!useFor[meal]) continue;
    // A meal with nothing left has no "next" to wait for.
    const waits = useFor[meal] === 'next' && planNow(await loadState(tx), meal).current !== null;
    await setMealBatch({ meal, [waits ? 'next' : 'current']: id }, tx);
  }
}

export const leftoversInput = z.strictObject({ recipeId: z.uuid('Use a recipe id'), portionsLeft: portionCount.min(1, 'Use 1 or more'), useFor: useForInput.default({}) });
/** Food that is already cooked. It is not added to the cook log and does not move the rotation. */
export async function addLeftovers(input: z.input<typeof leftoversInput>, db: Executor = getDb()) {
  const { recipeId, portionsLeft, useFor } = parse(leftoversInput, input);
  return db.transaction(async (tx) => {
    await settle(tx);
    if (!(await tx.select({ id: recipes.id }).from(recipes).where(eq(recipes.id, recipeId))).length) throw new ServiceError('not_found', 'That recipe does not exist.');
    return addBatch(tx, { recipeId, portionsMade: portionsLeft }, useFor);
  });
}
/** Call with the lock held. */
export async function addBatch(tx: Executor, values: Pick<typeof batches.$inferInsert, 'recipeId' | 'cookLogId' | 'portionsMade'>, useFor: UseFor) {
  await settle(tx);
  const [created] = await tx.insert(batches).values(values).returning({ id: batches.id });
  await useBatch(tx, created!.id, useFor);
  return find(await loadState(tx), created!.id);
}

export async function batchOfCook(cookId: string, db: Executor = getDb()): Promise<Batch | null> {
  return [...(await loadState(db)).byId.values()].find((batch) => batch.cookId === cookId) ?? null;
}
/** Keeps a batch in step when its cook is corrected. Older cooks have no batch, so nothing happens. */
export async function setPortionsMade(tx: Executor, cookId: string, portions: number | null) {
  await settle(tx);
  const batch = await batchOfCook(cookId, tx);
  if (!batch || portions === batch.made) return;
  if (portions === null) throw new ServiceError('invalid', 'portions: Say how many portions this cook made, as you are eating from it.');
  if (!batch.removed && batch.left + portions - batch.made < 0) throw new ServiceError('conflict', `portions: ${batch.eaten} of these have been eaten, so it cannot have made only ${portions}. Correct those days first.`);
  await tx.update(batches).set({ portionsMade: portions }).where(eq(batches.id, batch.id));
}
/** Saves the days up to now, before a cook is taken out or put back. */
export const settleMeals = settle;
