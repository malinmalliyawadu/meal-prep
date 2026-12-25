import { sql } from 'drizzle-orm';
import type { Colour } from '../domain/constants';
import { cookLogs, recipes, rotationSlots, rotationState } from './schema';
import type { Db } from './index';

// Names and links only. Ingredients and steps come from importing the pages.
// Servings is a required field, so it starts at the default batch until then.
const SEED: { name: string; sourceUrl: string; colour: Colour }[] = [
  { name: 'Halal cart chicken and rice', sourceUrl: 'https://www.chilipeppermadness.com/recipes/halal-cart-chicken/', colour: 'turmeric' },
  { name: 'Beef and lentil bolognese', sourceUrl: 'https://heartfoundation.org.nz/wellbeing/healthy-recipes/beef-and-lentil-bolognese', colour: 'tomato' },
  { name: 'Chicken fried rice', sourceUrl: 'https://www.recipetineats.com/chicken-fried-rice/', colour: 'spring_onion' },
  { name: 'Chicken tinga bowls', sourceUrl: 'https://www.rickbayless.com/recipe/chicken-tinga-tacos/', colour: 'chilli' },
  { name: 'Lo mein', sourceUrl: 'https://www.recipetineats.com/lo-mein-noodles/', colour: 'soy' },
];

/** Fills an empty database once. Does nothing if any recipe exists. */
export async function seed(db: Db): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${recipes} in share row exclusive mode`);
    if ((await tx.select({ id: recipes.id }).from(recipes).limit(1)).length) return false;
    const slots: string[] = [];
    for (const [position, entry] of SEED.entries()) {
      const [recipe] = await tx.insert(recipes).values({ ...entry, servings: 4 }).returning({ id: recipes.id });
      const [slot] = await tx.insert(rotationSlots).values({ position, recipeId: recipe!.id }).returning({ id: rotationSlots.id });
      slots.push(slot!.id);
      if (position === 0) await tx.insert(cookLogs).values({ recipeId: recipe!.id, rating: 'love', dateNote: 'December 2026, day not recorded' });
    }
    // Halal cart has been cooked, so the next batch, bolognese, takes the week of Monday 28 December 2026.
    await tx.insert(rotationState).values({ anchorWeek: '2026-12-28', anchorSlotId: slots[1]! });
    return true;
  });
}
