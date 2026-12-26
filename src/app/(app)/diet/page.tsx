import { ArrowLeft, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { describeOver, showDose, showFoodAmount, showTimes } from '@/lib/diet-text';
import { getRestOfDiet } from '@/services/diet';
import { getFoodData } from '@/services/foods';
import { getNutritionProfile } from '@/services/targets';
import { CountButton } from './count-button';
import { DietSettings } from './diet-settings';

export const metadata: Metadata = { title: 'Rest of your diet' };

const sentence = (text: string) => text.replace(/^./, (first) => first.toUpperCase());

export default async function DietPage() {
  await requireUser();
  const [diet, profile, sources] = await Promise.all([getRestOfDiet(), getNutritionProfile(), getFoodData()]);
  const { foods, supplements, stopped, over } = diet;
  return (
    <main className="page form">
      <header className="masthead">
        <h1>Rest of your diet</h1>
        <Link className="icon-button" href="/settings" aria-label="Back to settings"><ArrowLeft aria-hidden /></Link>
      </header>
      <p>What you eat and take besides your meal prep.</p>
      {over.length > 0 && (
        <section>
          <h2>Above a limit</h2>
          <ul className="foods">
            {over.map((item) => { const { title, detail } = describeOver(item); return <li key={item.label}><strong>{title}</strong><small>{detail} <a href={item.sourceUrl} target="_blank" rel="noreferrer">Source<span className="visually-hidden"> for {item.label}</span></a></small></li>; })}
          </ul>
          <p className="muted">This doesn’t count your meal prep. <Link href="/nutrition">Nutrition</Link> does. If a supplement takes you over, ask your GP or pharmacist about it.</p>
        </section>
      )}
      <section>
        <h2>Regular foods</h2>
        {foods.length > 0 && <ul className="foods">{foods.map((item) => <li key={item.id}><Link href={`/diet/foods/${item.id}`}>{item.food.name}</Link><small>{showFoodAmount(item)}, {showTimes(item.timesPerWeek)}</small></li>)}</ul>}
        {sources.length > 0
          ? <Link className="button quiet" href="/diet/foods/new"><Plus aria-hidden />Add a food</Link>
          : <p>Upload food data in <Link href="/settings">Settings</Link> before you add foods.</p>}
      </section>
      <section>
        <h2>Supplements</h2>
        {supplements.length > 0 && <ul className="foods">{supplements.map((item) => <li key={item.id}><Link href={`/diet/supplements/${item.id}`}>{item.name}</Link><small>{item.doses.map(showDose).join(', ')}</small><small>{sentence(showTimes(item.timesPerWeek))}</small></li>)}</ul>}
        <Link className="button quiet" href="/diet/supplements/new"><Plus aria-hidden />Add a supplement</Link>
      </section>
      <section>
        <h2 id="meals">How meals are compared</h2>
        {profile ? <DietSettings mealShare={profile.mealShare} mealsPerDay={profile.mealsPerDay} coversMost={profile.coversMost} /> : <><p>Add your date of birth and sex first, so there are targets to compare with.</p><Link className="button quiet" href="/settings">Open settings</Link></>}
      </section>
      {stopped.foods.length + stopped.supplements.length > 0 && (
        <section>
          <h2>Not counted now</h2>
          <ul className="foods">
            {stopped.foods.map((item) => <li key={item.id}>{item.food.name}<small>{showFoodAmount(item)}, {showTimes(item.timesPerWeek)}</small><CountButton what="food" id={item.id} name={item.food.name} stopped /></li>)}
            {stopped.supplements.map((item) => <li key={item.id}>{item.name}<small>{sentence(showTimes(item.timesPerWeek))}</small><CountButton what="supplement" id={item.id} name={item.name} stopped /></li>)}
          </ul>
        </section>
      )}
    </main>
  );
}
