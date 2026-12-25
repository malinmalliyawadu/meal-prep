import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate } from '@/domain/dates';
import { NUTRITION_ROWS } from '@/domain/nutrition';
import type { DailyTarget } from '@/domain/targets';
import { requireUser } from '@/lib/auth';
import { describeLimit, showAmount } from '@/lib/nutrition-text';
import { getMyTargets } from '@/services/targets';

export const metadata: Metadata = { title: 'Daily targets' };

const GROUPS = { main: 'Main nutrients', minerals: 'Minerals', vitamins: 'Vitamins' } as const;
const official = (target: DailyTarget) => `${target.kind === 'rdi' ? 'Recommended' : 'Adequate'} ${showAmount(target.amount, target.unit)}`;

export default async function TargetsPage() {
  await requireUser();
  const mine = await getMyTargets();
  return (
    <main className="page">
      <header className="masthead">
        <h1>Daily targets</h1>
        <Link className="icon-button" href="/settings" aria-label="Back to settings"><ArrowLeft aria-hidden /></Link>
      </header>
      {!mine ? (
        <div className="empty"><h2>No targets yet</h2><p>Add your date of birth and sex first.</p><Link className="button" href="/settings">Open settings</Link></div>
      ) : (
        <>
          <p>Official figures for age {mine.age}, {mine.sex}. They do not cover pregnancy or breastfeeding.</p>
          {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((group) => (
            <section className="nutrition" key={group}>
              <h2>{GROUPS[group]}</h2>
              <dl className="nutrients">
                {mine.targets.filter((target) => NUTRITION_ROWS[target.nutrient].group === group).map((target) => {
                  const limit = describeLimit(target);
                  return (
                    <div key={target.nutrient}>
                      <dt>{NUTRITION_ROWS[target.nutrient].label}</dt>
                      <dd className="nutrient-amount">{showAmount(target.yours ?? target.amount, target.unit)}</dd>
                      <dd className="nutrient-note">{target.yours !== null && 'Your own target. '}{official(target)}{target.ear !== null && `, average need ${showAmount(target.ear, target.unit)}`}.</dd>
                      {limit && <dd className="nutrient-note">{limit}.</dd>}
                      <dd className="nutrient-note"><a href={target.sourceUrl} target="_blank" rel="noreferrer">Source<span className="visually-hidden"> for {NUTRITION_ROWS[target.nutrient].label}</span></a>, checked {formatDate(target.checkedOn)}.</dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          ))}
          <section className="nutrition">
            <h2>What these mean</h2>
            <p><strong>Recommended</strong> is enough for nearly everyone your age and sex.</p>
            <p><strong>Average need</strong> is enough for half of them.</p>
            <p><strong>Adequate</strong> is used where there is too little evidence to work out the other two.</p>
            <p>There is no official daily target for energy here, because it depends on your size and activity. There is none for carbohydrate, sugars, fat or saturated fat.</p>
            <p>These come from the Nutrient Reference Values for Australia and New Zealand. They are for healthy people, so ask your GP if you have a health condition.</p>
          </section>
        </>
      )}
    </main>
  );
}
