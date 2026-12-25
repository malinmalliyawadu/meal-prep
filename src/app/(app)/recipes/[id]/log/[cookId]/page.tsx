import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { CookForm } from '@/components/cook-form';
import { COLOURS } from '@/domain/constants';
import { todayInNz } from '@/domain/dates';
import { requireUser } from '@/lib/auth';
import { getCook } from '@/services/cook-log';
import { ServiceError } from '@/services/errors';
import { loadRecipe } from '../../load';

type Props = PageProps<'/recipes/[id]/log/[cookId]'>;

export const metadata: Metadata = { title: 'Edit a cook' };
export async function generateViewport({ params }: Props): Promise<Viewport> {
  await requireUser();
  return { themeColor: COLOURS[(await loadRecipe((await params).id)).colour].bg };
}

export default async function EditCookPage({ params }: Props) {
  await requireUser();
  const { id: recipeId, cookId } = await params;
  const { id, name, colour } = await loadRecipe(recipeId);
  const cook = await getCook(cookId).catch((error) => {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  });
  if (cook.recipeId !== id || cook.archivedAt) notFound();
  return <main><CookForm recipe={{ id, name, colour }} cook={cook} today={todayInNz()} /></main>;
}
