import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { addDays, formatDay, todayInNz } from '@/domain/dates';
import { requireUser } from '@/lib/auth';
import { getMeals, listBatches } from '@/services/batches';
import { DayMeal } from './day-meal';

export const metadata: Metadata = { title: 'Edit a day' };

export default async function DayPage({ params }: PageProps<'/days/[date]'>) {
  await requireUser();
  const { date } = await params;
  const today = todayInNz();
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date)) || date > addDays(today, 60) || date < addDays(today, -365)) notFound();
  const [meals, batches] = await Promise.all([getMeals(date, date), listBatches()]);
  return (
    <main className="page form">
      <header className="masthead">
        <h1>{formatDay(date)}</h1>
        <Link className="icon-button" href="/" aria-label="Back to today"><X aria-hidden /></Link>
      </header>
      <p className="muted">{date > today ? 'You can skip a meal here. To change what’s planned, switch the batch on the Today page.' : 'Portions left change to match.'}</p>
      {meals.map((item) => (
        <DayMeal key={`${date} ${item.meal} ${item.status} ${item.batch?.id}`} date={date} meal={item.meal} status={item.status} future={date > today}
          batch={item.batch && { id: item.batch.id, name: item.batch.recipe.name, left: item.batch.left }}
          batches={batches.filter(({ cookedOn }) => !cookedOn || cookedOn <= date).map(({ id, recipe, left }) => ({ id, name: recipe.name, left }))} />
      ))}
      <nav className="day-nav" aria-label="Other days">
        <Link className="text-link" href={`/days/${addDays(date, -1)}`}><ChevronLeft aria-hidden />Day before</Link>
        <Link className="text-link" href={`/nutrition?date=${date}`}>Nutrition</Link>
        <Link className="text-link" href={`/days/${addDays(date, 1)}`}>Day after<ChevronRight aria-hidden /></Link>
      </nav>
    </main>
  );
}
