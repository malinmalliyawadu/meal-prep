import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth';
import { searchRecipes } from '@/services/recipes';
import { getRotation } from '@/services/rotation';
import { OrderEditor } from './order-editor';

export const metadata: Metadata = { title: 'Rotation order' };

export default async function RotationPage() {
  await requireUser();
  const [rotation, recipes] = await Promise.all([getRotation(), searchRecipes({ status: 'active' })]);
  return <OrderEditor rotation={rotation} recipes={recipes.map(({ id, name, colour }) => ({ id, name, colour }))} />;
}
