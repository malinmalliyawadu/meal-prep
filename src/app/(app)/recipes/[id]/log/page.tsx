import type { Metadata, Viewport } from 'next';
import { CookForm } from '@/components/cook-form';
import { COLOURS } from '@/domain/constants';
import { todayInNz } from '@/domain/dates';
import { requireUser } from '@/lib/auth';
import { loadRecipe, readPortions } from '../load';

type Props = PageProps<'/recipes/[id]/log'>;

export const metadata: Metadata = { title: 'Log a cook' };
export async function generateViewport({ params }: Props): Promise<Viewport> {
  await requireUser();
  return { themeColor: COLOURS[(await loadRecipe((await params).id)).colour].bg };
}

export default async function LogCookPage({ params, searchParams }: Props) {
  await requireUser();
  const { id, name, colour } = await loadRecipe((await params).id);
  return <main><CookForm recipe={{ id, name, colour }} cook={null} today={todayInNz()} portions={readPortions((await searchParams).portions)} /></main>;
}
