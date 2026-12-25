import type { Metadata, Viewport } from 'next';
import { COLOURS } from '@/domain/constants';
import { requireUser } from '@/lib/auth';
import { getCookLog } from '@/services/cook-log';
import { loadRecipe, readPortions } from './load';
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
  return <RecipeView recipe={recipe} cooks={await getCookLog({ recipeId: recipe.id })} startPortions={readPortions((await searchParams).portions)} />;
}
