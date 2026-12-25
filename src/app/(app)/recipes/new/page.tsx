import type { Metadata } from 'next';
import { RecipeForm } from '@/components/recipe-form';
import { requireUser } from '@/lib/auth';
import { listIngredients } from '@/services/recipes';

export const metadata: Metadata = { title: 'Add a recipe' };

export default async function NewRecipePage() {
  await requireUser();
  return <RecipeForm recipe={null} known={await listIngredients()} />;
}
