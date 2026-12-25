import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { cookLogs, recipes, rotationOverrides, rotationSlots, rotationState } from '../db/schema';
import { DEFAULT_PORTIONS, MAX_PORTIONS } from '../domain/constants';
import { addDays, formatDate, todayInNz, weekStart, weeksBetween } from '../domain/dates';
import { placeInOrder } from '../domain/rotation';
import { parse, ServiceError } from './errors';

const MAX_WEEKS_AHEAD = 52;
/** Any day works. It is moved to the Monday of its week. */
const week = z.iso.date('Use a real date, like 2026-12-28').transform(weekStart);
const recipeId = z.uuid('Use a recipe id');

export const rotationChangeInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('set_order'),
    /** The whole order. Give slotId to keep an existing place; leave it out to add one. */
    slots: z.array(z.strictObject({
      slotId: z.uuid().optional(), recipeId, portions: z.int().min(1).max(MAX_PORTIONS).default(DEFAULT_PORTIONS),
    })).min(1, 'Keep at least one recipe in the rotation').max(52),
    /** Which place, counting from 1, is this week's batch. Left out, this week stays as it is. */
    thisWeek: z.int().min(1).optional(),
  }),
  z.strictObject({ action: z.literal('skip'), week }),
  z.strictObject({ action: z.literal('swap'), week, recipeId }),
  z.strictObject({ action: z.literal('swap_with_next_week'), week }),
  z.strictObject({ action: z.literal('restore'), week }),
]);
export type RotationChange = z.input<typeof rotationChangeInput>;
export type Rotation = Awaited<ReturnType<typeof getRotation>>;
export type RotationWeek = Rotation['weeks'][number];

const card = { id: recipes.id, name: recipes.name, colour: recipes.colour };

async function loadPlan(db: Executor) {
  const slots = await db.select({ slotId: rotationSlots.id, portions: rotationSlots.portions, recipe: card })
    .from(rotationSlots).innerJoin(recipes, eq(recipes.id, rotationSlots.recipeId)).orderBy(asc(rotationSlots.position));
  const [state] = await db.select().from(rotationState);
  const overrides = await db.select({ weekStart: rotationOverrides.weekStart, kind: rotationOverrides.kind, recipe: card })
    .from(rotationOverrides).leftJoin(recipes, eq(recipes.id, rotationOverrides.recipeId));
  const place = {
    anchorWeek: state?.anchorWeek ?? '9999-12-31', length: slots.length,
    anchorPlace: slots.findIndex((slot) => slot.slotId === state?.anchorSlotId),
    skippedWeeks: overrides.filter((override) => override.kind === 'skip').map((override) => override.weekStart),
  };
  return { slots, state, overrides, slotFor: (monday: string) => slots[placeInOrder(monday, place) ?? -1] ?? null };
}

function planWeek(plan: Awaited<ReturnType<typeof loadPlan>>, monday: string) {
  const slot = plan.slotFor(monday);
  const override = slot && plan.overrides.find((candidate) => candidate.weekStart === monday);
  const base = { weekStart: monday, weekEnd: addDays(monday, 6), portions: slot?.portions ?? DEFAULT_PORTIONS };
  if (!slot) return { ...base, status: 'not_started' as const, recipe: null, usual: null };
  if (override?.kind === 'skip') return { ...base, status: 'skipped' as const, recipe: null, usual: slot.recipe };
  if (override?.recipe) return { ...base, status: 'swapped' as const, recipe: override.recipe, usual: slot.recipe };
  return { ...base, status: 'planned' as const, recipe: slot.recipe, usual: slot.recipe };
}

/** The order, plus this week and the weeks after it. */
export async function getRotation({ weeks = 2 }: { weeks?: number } = {}, db: Executor = getDb()) {
  const count = parse(z.int().min(1).max(MAX_WEEKS_AHEAD + 2), weeks);
  const today = todayInNz();
  const thisWeek = weekStart(today);
  const plan = await loadPlan(db);
  const planned = Array.from({ length: count }, (_, i) => planWeek(plan, addDays(thisWeek, i * 7)));
  const ids = [...new Set(planned.flatMap((entry) => entry.recipe?.id ?? []))];
  const cooks = ids.length === 0 ? [] : await db.select({ recipeId: cookLogs.recipeId, cookedOn: cookLogs.cookedOn }).from(cookLogs)
    .where(and(inArray(cookLogs.recipeId, ids), isNull(cookLogs.archivedAt), isNotNull(cookLogs.cookedOn), gte(cookLogs.cookedOn, thisWeek), lte(cookLogs.cookedOn, today)))
    .orderBy(asc(cookLogs.cookedOn));
  // Before the rotation starts, this is the batch it will start with.
  const current = plan.slotFor(startOrThisWeek(plan.state, thisWeek));
  return {
    today, thisWeek,
    startsOn: plan.state && plan.state.anchorWeek > thisWeek ? plan.state.anchorWeek : null,
    currentSlotId: current?.slotId ?? null,
    order: plan.slots,
    weeks: planned.map((entry) => ({
      ...entry,
      cookedOn: cooks.findLast((cook) => cook.recipeId === entry.recipe?.id && cook.cookedOn! >= entry.weekStart && cook.cookedOn! <= entry.weekEnd)?.cookedOn ?? null,
    })),
  };
}

const startOrThisWeek = (state: { anchorWeek: string } | undefined, thisWeek: string) => (state && state.anchorWeek > thisWeek ? state.anchorWeek : thisWeek);

/** Every change to the rotation goes through here. Returns the rotation before and after. */
export async function updateRotation(input: RotationChange, db: Executor = getDb()) {
  const change = parse(rotationChangeInput, input);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7261002)`);
    const thisWeek = weekStart(todayInNz());
    const weeks = 'week' in change ? Math.max(2, Math.min(MAX_WEEKS_AHEAD, weeksBetween(thisWeek, change.week)) + 2) : 2;
    const before = await getRotation({ weeks }, tx);
    if (change.action === 'set_order') await setOrder(tx, change, thisWeek);
    else await changeWeek(tx, change, thisWeek);
    return { before, after: await getRotation({ weeks }, tx) };
  });
}

async function setOrder(tx: Executor, change: Extract<z.output<typeof rotationChangeInput>, { action: 'set_order' }>, thisWeek: string) {
  const plan = await loadPlan(tx);
  const known = new Set(plan.slots.map((slot) => slot.slotId));
  const kept = change.slots.flatMap((slot) => slot.slotId ?? []);
  if (new Set(kept).size !== kept.length) throw new ServiceError('invalid', 'Each slotId can appear only once.');
  if (kept.some((id) => !known.has(id))) throw new ServiceError('conflict', 'The rotation has changed since you loaded it. Load it again, then make your change.');
  if (change.thisWeek && change.thisWeek > change.slots.length) throw new ServiceError('invalid', `thisWeek must be between 1 and ${change.slots.length}.`);

  const from = startOrThisWeek(plan.state, thisWeek);
  const current = plan.slotFor(from);
  if (current && !change.thisWeek && !kept.includes(current.slotId)) {
    throw new ServiceError('conflict', `${current.recipe.name} is the current batch. Choose a different batch for this week before removing it.`);
  }
  // Recipes already in the order were checked when they were added.
  const already = new Set(plan.slots.map((slot) => slot.recipe.id));
  await assertCookable(tx, change.slots.map((slot) => slot.recipeId).filter((id) => !already.has(id)));

  const ids: string[] = [];
  for (const [position, { slotId, ...slot }] of change.slots.entries()) {
    if (slotId) {
      await tx.update(rotationSlots).set({ ...slot, position }).where(eq(rotationSlots.id, slotId));
      ids.push(slotId);
    } else {
      const [created] = await tx.insert(rotationSlots).values({ ...slot, position }).returning({ id: rotationSlots.id });
      ids.push(created!.id);
    }
  }
  // Counting restarts from the current batch, so a new order only affects the weeks after it.
  const anchor = change.thisWeek || !current ? { anchorWeek: thisWeek, anchorSlotId: ids[(change.thisWeek ?? 1) - 1]! } : { anchorWeek: from, anchorSlotId: current.slotId };
  await tx.insert(rotationState).values(anchor).onConflictDoUpdate({ target: rotationState.id, set: anchor });
  if (change.thisWeek) await tx.delete(rotationOverrides).where(eq(rotationOverrides.weekStart, thisWeek));
  await tx.delete(rotationSlots).where(notInArray(rotationSlots.id, ids));
}

async function changeWeek(tx: Executor, change: Exclude<z.output<typeof rotationChangeInput>, { action: 'set_order' }>, thisWeek: string) {
  const plan = await loadPlan(tx);
  if (change.week < thisWeek) throw new ServiceError('invalid', 'That week has passed. Choose this week or a later one.');
  if (weeksBetween(thisWeek, change.week) > MAX_WEEKS_AHEAD) throw new ServiceError('invalid', 'Choose a week within the next year.');
  if (!plan.state) throw new ServiceError('conflict', 'The rotation is empty. Add a recipe to it first.');
  if (change.week < plan.state.anchorWeek) throw new ServiceError('conflict', `The rotation starts on ${formatDate(plan.state.anchorWeek)}, so there is nothing to change that week.`);

  const put = (monday: string, values: { kind: 'skip'; recipeId: null } | { kind: 'swap'; recipeId: string }) => tx.insert(rotationOverrides)
    .values({ weekStart: monday, ...values }).onConflictDoUpdate({ target: rotationOverrides.weekStart, set: values });
  const clear = (monday: string) => tx.delete(rotationOverrides).where(eq(rotationOverrides.weekStart, monday));
  // Swapping a week back to its usual batch is the same as undoing the swap.
  const cook = (monday: string, id: string) => (plan.slotFor(monday)?.recipe.id === id ? clear(monday) : put(monday, { kind: 'swap', recipeId: id }));

  if (change.action === 'restore') {
    const chosen = planWeek(plan, change.week);
    await clear(change.week);
    // Undo both halves of a trade, or one dish would be planned twice and the other dropped.
    for (const days of chosen.status === 'swapped' ? [-7, 7] : []) {
      const other = planWeek(plan, addDays(change.week, days));
      if (other.weekStart >= thisWeek && other.status === 'swapped' && other.recipe.id === chosen.usual?.id && other.usual.id === chosen.recipe?.id) await clear(other.weekStart);
    }
  }
  if (change.action === 'skip') await put(change.week, { kind: 'skip', recipeId: null });
  if (change.action === 'swap') {
    await assertCookable(tx, [change.recipeId]);
    await cook(change.week, change.recipeId);
  }
  if (change.action === 'swap_with_next_week') {
    const next = addDays(change.week, 7);
    const [first, second] = [planWeek(plan, change.week).recipe, planWeek(plan, next).recipe];
    if (!first || !second) throw new ServiceError('conflict', 'One of those weeks is skipped. Undo the skip first.');
    await cook(change.week, second.id);
    await cook(next, first.id);
  }
}

async function assertCookable(db: Executor, ids: string[]) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return;
  const found = await db.select({ id: recipes.id, name: recipes.name, status: recipes.status, archivedAt: recipes.archivedAt }).from(recipes).where(inArray(recipes.id, wanted));
  if (found.length < wanted.length) throw new ServiceError('not_found', 'That recipe does not exist.');
  for (const recipe of found) {
    if (recipe.archivedAt) throw new ServiceError('conflict', `${recipe.name} is archived. Restore it before adding it to the rotation.`);
    if (recipe.status === 'draft') throw new ServiceError('conflict', `${recipe.name} is still a draft. Review it before adding it to the rotation.`);
  }
}

/** Stops a recipe disappearing from under a week that needs it. */
export async function assertNotPlanned(id: string, db: Executor) {
  const [slot] = await db.select({ id: rotationSlots.id }).from(rotationSlots).where(eq(rotationSlots.recipeId, id)).limit(1);
  const [swap] = await db.select({ week: rotationOverrides.weekStart }).from(rotationOverrides)
    .where(and(eq(rotationOverrides.recipeId, id), gte(rotationOverrides.weekStart, weekStart(todayInNz())))).limit(1);
  if (slot) throw new ServiceError('conflict', 'This recipe is in your rotation. Remove it from the rotation first.');
  if (swap) throw new ServiceError('conflict', `This recipe is planned for the week of ${formatDate(swap.week)}. Undo that swap first.`);
}
