import { asc, eq, inArray, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { recipes, rotationSlots } from '../db/schema';
import { DEFAULT_PORTIONS, MAX_PORTIONS } from '../domain/constants';
import { parse, ServiceError } from './errors';
import { lockMeals } from './lock';

const recipeId = z.uuid('Use a recipe id');

export const rotationChangeInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('set_order'),
    /** The whole order. Give slotId to keep an existing place; leave it out to add one. */
    slots: z.array(z.strictObject({
      slotId: z.uuid().optional(), recipeId, portions: z.int().min(1).max(MAX_PORTIONS).default(DEFAULT_PORTIONS),
    })).min(1, 'Keep at least one recipe in the rotation').max(52),
  }),
  /** Moves a place to the back without cooking it. The slotId stops a second tap skipping the next one too. */
  z.strictObject({ action: z.literal('skip'), slotId: z.uuid('Use a slotId from the rotation') }),
]);
export type RotationChange = z.input<typeof rotationChangeInput>;
export type Rotation = Awaited<ReturnType<typeof getRotation>>;

/** What to cook next, first to last. It has no dates: cooking or skipping a recipe moves it to the back. */
export async function getRotation(db: Executor = getDb()) {
  const order = await db.select({ slotId: rotationSlots.id, portions: rotationSlots.portions, recipe: { id: recipes.id, name: recipes.name, colour: recipes.colour } })
    .from(rotationSlots).innerJoin(recipes, eq(recipes.id, rotationSlots.recipeId)).orderBy(asc(rotationSlots.position), asc(rotationSlots.id));
  return { order };
}

/** Every change you make to the rotation goes through here. Returns the rotation before and after. */
export async function updateRotation(input: RotationChange, db: Executor = getDb()) {
  const change = parse(rotationChangeInput, input);
  return db.transaction(async (tx) => {
    await lockMeals(tx);
    const before = await getRotation(tx);
    if (change.action === 'set_order') await setOrder(tx, before, change.slots);
    else {
      if (!before.order.some(({ slotId }) => slotId === change.slotId)) throw stale();
      await moveToBack(tx, before, change.slotId);
    }
    return { before, after: await getRotation(tx) };
  });
}
const stale = () => new ServiceError('conflict', 'The rotation has changed since you loaded it. Load it again, then make your change.');

async function moveToBack(tx: Executor, { order }: Rotation, slotId: string) {
  const ids = [...order.map((slot) => slot.slotId).filter((id) => id !== slotId), slotId];
  for (const [position, id] of ids.entries()) await tx.update(rotationSlots).set({ position }).where(eq(rotationSlots.id, id));
}

/** Call with the lock held. A recipe that is in the order twice only moves its first place. */
export async function moveCookedToBack(tx: Executor, id: string) {
  const rotation = await getRotation(tx);
  const slot = rotation.order.find(({ recipe }) => recipe.id === id);
  if (slot) await moveToBack(tx, rotation, slot.slotId);
}

async function setOrder(tx: Executor, { order }: Rotation, slots: Extract<z.output<typeof rotationChangeInput>, { action: 'set_order' }>['slots']) {
  const known = new Set(order.map((slot) => slot.slotId));
  const kept = slots.flatMap((slot) => slot.slotId ?? []);
  if (new Set(kept).size !== kept.length) throw new ServiceError('invalid', 'Each slotId can appear only once.');
  if (kept.some((id) => !known.has(id))) throw stale();
  // Recipes already in the order were checked when they were added.
  const already = new Set(order.map((slot) => slot.recipe.id));
  await assertCookable(tx, slots.map((slot) => slot.recipeId).filter((id) => !already.has(id)));

  const ids: string[] = [];
  for (const [position, { slotId, ...slot }] of slots.entries()) {
    if (slotId) {
      await tx.update(rotationSlots).set({ ...slot, position }).where(eq(rotationSlots.id, slotId));
      ids.push(slotId);
    } else {
      const [created] = await tx.insert(rotationSlots).values({ ...slot, position }).returning({ id: rotationSlots.id });
      ids.push(created!.id);
    }
  }
  await tx.delete(rotationSlots).where(notInArray(rotationSlots.id, ids));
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

/** Stops a recipe disappearing from under the rotation. */
export async function assertNotPlanned(id: string, db: Executor) {
  const [slot] = await db.select({ id: rotationSlots.id }).from(rotationSlots).where(eq(rotationSlots.recipeId, id)).limit(1);
  if (slot) throw new ServiceError('conflict', 'This recipe is in your rotation. Remove it from the rotation first.');
}
