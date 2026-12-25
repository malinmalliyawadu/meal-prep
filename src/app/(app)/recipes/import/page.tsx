import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth';
import { listIngredients } from '@/services/recipes';
import { loadRecipe } from '../[id]/load';
import { Importer } from './importer';

export const metadata: Metadata = { title: 'Import a recipe' };

export default async function ImportPage({ searchParams }: PageProps<'/recipes/import'>) {
  await requireUser();
  const { recipe: id } = await searchParams;
  const [recipe, known] = await Promise.all([typeof id === 'string' ? loadRecipe(id) : null, listIngredients()]);
  return <Importer into={recipe} known={known} />;
}
