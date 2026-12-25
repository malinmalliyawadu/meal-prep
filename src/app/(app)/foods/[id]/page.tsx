import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FOOD_SOURCES, VALUE_KIND_LABELS } from '@/domain/nutrients';
import { requireUser } from '@/lib/auth';
import { ServiceError } from '@/services/errors';
import { getFood } from '@/services/foods';

export const metadata: Metadata = { title: 'Food' };

export default async function FoodPage({ params }: PageProps<'/foods/[id]'>) {
  await requireUser();
  const food = await getFood((await params).id).catch((error: unknown) => {
    if (error instanceof ServiceError && error.code === 'not_found') notFound();
    throw error;
  });
  const source = FOOD_SOURCES[food.source];
  return (
    <main className="page">
      <header className="masthead">
        <h1 className="food-name">{food.name}</h1>
        <Link className="icon-button" href="/foods" aria-label="Back to foods"><ArrowLeft aria-hidden /></Link>
      </header>
      <p className="muted">{food.foodGroup}. Food id {food.sourceFoodId}.{food.ediblePercent !== null && food.ediblePercent < 100 && ` ${food.ediblePercent}% of it is edible.`}</p>
      <div className="food-tables">
        <table>
          <caption>Per 100 g, edible part</caption>
          <tbody>
            {food.nutrients.map(({ nutrient, label, unit, value }) => (
              <tr key={nutrient}>
                <th scope="row">{label}{value && VALUE_KIND_LABELS[value.kind] && <small>{VALUE_KIND_LABELS[value.kind]}</small>}</th>
                <td>{value ? `${value.amount} ${unit}` : <span className="muted">No data</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {food.measures.length > 0 && (
          <table>
            <caption>Weights</caption>
            <tbody>{food.measures.map((measure, i) => <tr key={i}><th scope="row">{measure.label}</th><td>{measure.grams === null ? <span className="muted">No data</span> : `${measure.grams} g`}</td></tr>)}</tbody>
          </table>
        )}
      </div>
      <p className="muted source-note">Source: {source.citation}. {food.release}. Use of this data is subject to its <a href={source.termsUrl} target="_blank" rel="noreferrer">terms of use</a>.</p>
    </main>
  );
}
