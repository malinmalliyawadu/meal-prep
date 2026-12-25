import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';
import { COLOURS } from '@/domain/constants';
import { requireUser } from '@/lib/auth';
import { loadRecipe, readPortions } from '../load';
import { CookView } from './cook-view';

type Props = PageProps<'/recipes/[id]/cook'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireUser();
  return { title: `Cooking ${(await loadRecipe((await params).id)).name}` };
}
export async function generateViewport({ params }: Props): Promise<Viewport> {
  await requireUser();
  return { themeColor: COLOURS[(await loadRecipe((await params).id)).colour].bg };
}

export default async function CookPage({ params, searchParams }: Props) {
  await requireUser();
  const recipe = await loadRecipe((await params).id);
  if (!recipe.steps.length) redirect(`/recipes/${recipe.id}`);
  return <CookView recipe={recipe} portions={readPortions((await searchParams).portions)} />;
}
