import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { getRegularFood, listMeasures } from '@/services/diet';
import { ServiceError } from '@/services/errors';
import { suggestUsdaFoods } from '@/services/ingredient-foods';
import { CountButton } from '../../count-button';
import { FoodForm } from '../food-form';

export const metadata: Metadata = { title: 'Regular food' };

export default async function RegularFoodPage({ params }: PageProps<'/diet/foods/[id]'>) {
  await requireUser();
  const saved = await getRegularFood((await params).id).catch((error: unknown) => { if (error instanceof ServiceError) notFound(); throw error; });
  const [measures, usda] = await Promise.all([listMeasures(saved.food.id, saved.usdaFood?.id ?? null), suggestUsdaFoods(saved.food.name.split(',')[0]!, saved.food.name)]);
  const kept = saved.measure && !measures.some(({ label }) => label === saved.measure) ? [{ label: saved.measure, grams: saved.measureGrams, from: saved.measureFrom }] : [];
  return (
    <main className="page form">
      <header className="masthead"><h1 className="food-name">{saved.food.name}</h1><Link className="icon-button" href="/diet" aria-label="Back to the rest of your diet"><ArrowLeft aria-hidden /></Link></header>
      <FoodForm foodId={saved.food.id} saved={saved} measures={[...kept, ...measures]} usdaFoodId={saved.usdaFood?.id ?? null} usdaFoods={[...(saved.usdaFood ? [saved.usdaFood] : []), ...usda.foods.filter(({ id }) => id !== saved.usdaFood?.id)]} />
      <CountButton what="food" id={saved.id} name={saved.food.name} stopped={saved.archivedAt !== null} />
    </main>
  );
}
