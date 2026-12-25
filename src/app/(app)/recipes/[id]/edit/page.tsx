import type { Metadata } from 'next';
import { RecipeForm } from '@/components/recipe-form';
import { requireUser } from '@/lib/auth';
import { listIngredients } from '@/services/recipes';
import { loadRecipe } from '../load';

export const metadata: Metadata = { title: 'Edit recipe' };

export default async function EditRecipePage({ params }: PageProps<'/recipes/[id]/edit'>) {
  await requireUser();
  const [recipe, known] = await Promise.all([loadRecipe((await params).id), listIngredients()]);
  return <RecipeForm recipe={recipe} known={known} />;
}
