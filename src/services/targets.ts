import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Executor } from '../db';
import { nutrientTargets, nutritionProfile } from '../db/schema';
import { todayInNz } from '../domain/dates';
import { NUTRITION_KEYS } from '../domain/nutrition';
import { ageOn, pickTargets, SEXES, YOUNGEST } from '../domain/targets';
import { parse } from './errors';

export const profileInput = z.strictObject({
  dateOfBirth: z.iso.date('Enter your date of birth'),
  sex: z.enum(SEXES, 'Choose female or male'),
  /** Grams a day. Empty uses the official target. */
  proteinTarget: z.number().min(20, 'Use 20 to 400 g').max(400, 'Use 20 to 400 g').nullable().default(null),
}).refine(({ dateOfBirth }) => { const age = ageOn(dateOfBirth, todayInNz()); return age >= YOUNGEST && age <= 120; }, { path: ['dateOfBirth'], message: `The targets here are for ages ${YOUNGEST} to 120` });

const columns = { dateOfBirth: nutritionProfile.dateOfBirth, sex: nutritionProfile.sex, proteinTarget: nutritionProfile.proteinTarget, mealShare: nutritionProfile.mealShare, mealsPerDay: nutritionProfile.mealsPerDay, coversMost: nutritionProfile.coversMost };
export type NutritionProfile = NonNullable<Awaited<ReturnType<typeof getNutritionProfile>>>;
/** Empty until you fill it in. There is no default age or sex, because a wrong one gives wrong targets. */
export async function getNutritionProfile(db: Executor = getDb()) {
  const [profile] = await db.select(columns).from(nutritionProfile);
  return profile ?? null;
}

export async function setNutritionProfile(input: z.input<typeof profileInput>, db: Executor = getDb()) {
  const values = parse(profileInput, input);
  return db.transaction(async (tx) => {
    const before = await getNutritionProfile(tx);
    await tx.insert(nutritionProfile).values(values).onConflictDoUpdate({ target: nutritionProfile.id, set: { ...values, updatedAt: new Date() } });
    return { before, after: (await getNutritionProfile(tx))! };
  });
}

export type MyTargets = NonNullable<Awaited<ReturnType<typeof getMyTargets>>>;
/** Your daily targets, each with its source. Empty until age and sex are set. */
export async function getMyTargets(db: Executor = getDb(), today = todayInNz()) {
  const profile = await getNutritionProfile(db);
  if (!profile) return null;
  const age = ageOn(profile.dateOfBirth, today);
  const rows = await db.select().from(nutrientTargets).where(eq(nutrientTargets.sex, profile.sex)).orderBy(asc(nutrientTargets.ageFrom));
  const targets = pickTargets(rows, age, profile.proteinTarget).sort((a, b) => NUTRITION_KEYS.indexOf(a.nutrient) - NUTRITION_KEYS.indexOf(b.nutrient));
  return { age, sex: profile.sex, mealShare: profile.mealShare, mealsPerDay: profile.mealsPerDay, coversMost: profile.coversMost, targets };
}
