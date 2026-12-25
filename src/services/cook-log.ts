import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { cookLogs, recipes } from '../db/schema';
import { MAX_PORTIONS, RATINGS } from '../domain/constants';
import type { CookStats } from '../domain/cooks';
import { formatDate, TIME_ZONE, todayInNz } from '../domain/dates';
import { parse, ServiceError } from './errors';

const cookedOn = z.iso.date('Use a real date, like 2026-12-25')
  .refine((date) => date <= todayInNz(), { error: () => `Use a date up to today, ${formatDate(todayInNz())}` });
const cookFields = {
  cookedOn,
  rating: z.enum(RATINGS).nullable(),
  notes: z.string().trim().max(5000),
  portions: z.int('Use a whole number').min(1).max(MAX_PORTIONS).nullable(),
};
export const newCookInput = z.strictObject({ recipeId: z.uuid('Use a recipe id'), ...cookFields }).partial().required({ recipeId: true });
export const cookChangesInput = z.strictObject(cookFields).partial();
export const cookLogFilter = z.strictObject({
  recipeId: z.uuid('Use a recipe id').optional(),
  rating: z.enum(RATINGS).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  limit: z.int().min(1).max(500).default(100),
});
export type NewCook = z.input<typeof newCookInput>;
export type CookChanges = z.input<typeof cookChangesInput>;
export type Cook = Awaited<ReturnType<typeof getCook>>;

/** An undated cook sorts by the day it was written down. */
const sortDate = sql`coalesce(${cookLogs.cookedOn}, (${cookLogs.createdAt} at time zone ${sql.raw(`'${TIME_ZONE}'`)})::date)`;
const newestFirst = [desc(sortDate), desc(cookLogs.createdAt)];

const selectCooks = (db: Executor) => db.select({
  id: cookLogs.id, recipeId: cookLogs.recipeId, recipeName: recipes.name, colour: recipes.colour,
  cookedOn: cookLogs.cookedOn, dateNote: cookLogs.dateNote, rating: cookLogs.rating, notes: cookLogs.notes,
  portions: cookLogs.portions, archivedAt: cookLogs.archivedAt,
}).from(cookLogs).innerJoin(recipes, eq(recipes.id, cookLogs.recipeId));

const missing = () => new ServiceError('not_found', 'That cook log entry does not exist.');

export async function getCook(id: string, db: Executor = getDb()) {
  if (!z.uuid().safeParse(id).success) throw missing();
  const [cook] = await selectCooks(db).where(eq(cookLogs.id, id));
  if (!cook) throw missing();
  return cook;
}

export async function getCookLog(input: z.input<typeof cookLogFilter> = {}, db: Executor = getDb()) {
  const { recipeId, rating, from, to, limit } = parse(cookLogFilter, input);
  return selectCooks(db).where(and(
    isNull(cookLogs.archivedAt),
    recipeId ? eq(cookLogs.recipeId, recipeId) : undefined,
    rating ? eq(cookLogs.rating, rating) : undefined,
    from ? gte(cookLogs.cookedOn, from) : undefined,
    to ? lte(cookLogs.cookedOn, to) : undefined,
  )).orderBy(...newestFirst).limit(limit);
}

/** Records a cook. With no date given, it was today in New Zealand. */
export async function logCook(input: NewCook, db: Executor = getDb()) {
  const { recipeId, ...fields } = parse(newCookInput, input);
  return db.transaction(async (tx) => {
    const [recipe] = await tx.select({ id: recipes.id }).from(recipes).where(eq(recipes.id, recipeId));
    if (!recipe) throw new ServiceError('not_found', 'That recipe does not exist.');
    const [created] = await tx.insert(cookLogs).values({ recipeId, ...fields, cookedOn: fields.cookedOn ?? todayInNz() }).returning({ id: cookLogs.id });
    return { cook: await getCook(created!.id, tx), stats: await getCookStats(recipeId, tx) };
  });
}

/** Changes only the fields given. Setting a date replaces a "day not recorded" note. */
export async function updateCook(id: string, input: CookChanges, db: Executor = getDb()) {
  const fields = parse(cookChangesInput, input);
  return change(id, db, { ...fields, ...(fields.cookedOn && { dateNote: '' }) });
}

/** Takes an entry out of the log and the counts. It can be put back. */
export async function setCookArchived(id: string, archived: boolean, db: Executor = getDb()) {
  return change(id, db, { archivedAt: archived ? new Date() : null });
}

async function change(id: string, db: Executor, values: Partial<typeof cookLogs.$inferInsert>) {
  return db.transaction(async (tx) => {
    const before = await getCook(id, tx);
    if (Object.keys(values).length) await tx.update(cookLogs).set(values).where(eq(cookLogs.id, id));
    return { before, after: await getCook(id, tx) };
  });
}

/** One row per recipe that has been made, ready to join to a recipe query. */
export const cookStatsQuery = (db: Executor) => db.select({
  recipeId: cookLogs.recipeId,
  timesMade: sql<number>`count(*)::int`.as('times_made'),
  lastMade: sql<string | null>`max(${cookLogs.cookedOn})::text`.as('last_made'),
  lastMadeNote: sql<string | null>`(array_agg(${cookLogs.dateNote} order by ${cookLogs.createdAt} desc) filter (where ${cookLogs.cookedOn} is null))[1]`.as('last_made_note'),
  lastRating: sql<CookStats['lastRating']>`(array_agg(${cookLogs.rating} order by ${sortDate} desc, ${cookLogs.createdAt} desc) filter (where ${cookLogs.rating} is not null))[1]`.as('last_rating'),
}).from(cookLogs).where(isNull(cookLogs.archivedAt)).groupBy(cookLogs.recipeId).as('cook_stats');

export async function getCookStats(recipeId: string, db: Executor = getDb()): Promise<CookStats> {
  const stats = cookStatsQuery(db);
  const [row] = await db.select().from(stats).where(eq(stats.recipeId, recipeId));
  return { timesMade: row?.timesMade ?? 0, lastMade: row?.lastMade ?? null, lastMadeNote: row?.lastMadeNote ?? null, lastRating: row?.lastRating ?? null };
}
