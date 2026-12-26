import { sql } from 'drizzle-orm';
import type { Colour } from '../domain/constants';
import { cookLogs, recipes, rotationSlots } from './schema';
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
    for (const [position, entry] of SEED.entries()) {
      const [recipe] = await tx.insert(recipes).values({ ...entry, servings: 4 }).returning({ id: recipes.id });
      // Halal cart has been cooked, so it goes to the back.
      await tx.insert(rotationSlots).values({ position: (position || SEED.length) - 1, recipeId: recipe!.id });
      if (position === 0) await tx.insert(cookLogs).values({ recipeId: recipe!.id, rating: 'love', dateNote: 'December 2026, day not recorded' });
    }
    return true;
  });
}
