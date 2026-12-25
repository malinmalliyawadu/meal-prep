import type { Metadata, Viewport } from 'next';
import { COLOURS } from '@/domain/constants';
import { requireUser } from '@/lib/auth';
import { getCookLog } from '@/services/cook-log';
import { getFoodData } from '@/services/foods';
import { getRecipeNutrition } from '@/services/nutrition';
import { getMyTargets } from '@/services/targets';
import { loadRecipe, readPortions } from './load';
import { Nutrition } from './nutrition';
import { RecipeView } from './recipe-view';

type Props = PageProps<'/recipes/[id]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireUser();
  return { title: (await loadRecipe((await params).id)).name };
}
export async function generateViewport({ params }: Props): Promise<Viewport> {
  await requireUser();
  return { themeColor: COLOURS[(await loadRecipe((await params).id)).colour].bg };
}

export default async function RecipePage({ params, searchParams }: Props) {
  await requireUser();
  const recipe = await loadRecipe((await params).id);
  const [cooks, sources, mine] = await Promise.all([getCookLog({ recipeId: recipe.id }), getFoodData(), getMyTargets()]);
  const nutrition = sources.length > 0 && recipe.ingredients.length > 0 ? <Nutrition nutrition={await getRecipeNutrition(recipe.id)} yourProtein={recipe.proteinPerPortion} mine={mine} /> : null;
  return <RecipeView recipe={recipe} cooks={cooks} nutrition={nutrition} startPortions={readPortions((await searchParams).portions)} />;
}
