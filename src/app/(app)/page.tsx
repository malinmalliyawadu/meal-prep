import { ArrowUpDown, ChefHat, Refrigerator } from 'lucide-react';
import type { Viewport } from 'next';
import Link from 'next/link';
import { cache, ViewTransition } from 'react';
import { Containers } from '@/components/containers';
import { MealActions } from '@/components/meal-actions';
import { SkipButton } from '@/components/skip-button';
import { Tabs } from '@/components/tabs';
import { COLOURS } from '@/domain/constants';
import { addDays, formatDay } from '@/domain/dates';
import { MEAL_LABELS, MEALS, type Meal } from '@/domain/meals';
import { requireUser } from '@/lib/auth';
import { dishStyle } from '@/lib/dish-style';
import { countPortions, mealStatus } from '@/lib/meal-text';
import { getMealPlan, getMeals, type MealPlan, type MealView } from '@/services/batches';

const loadPlan = cache(() => getMealPlan({ days: 8 }));

export async function generateViewport(): Promise<Viewport> {
  await requireUser();
  const dish = (await loadPlan()).lunch.batch?.recipe;
  return dish ? { themeColor: COLOURS[dish.colour].bg } : {};
}

export default async function TodayPage() {
  await requireUser();
  const plan = await loadPlan();
  const past = await getMeals(addDays(plan.today, -7), addDays(plan.today, -1));
  const days = [...new Set(past.map(({ date }) => date))].reverse().map((date) => ({ date, meals: past.filter((item) => item.date === date) }));
  return (
    <main className="today">
      <MealPanel plan={plan} meal="lunch" />
      <MealPanel plan={plan} meal="dinner" />
      <div className="ahead">
        <CookNext plan={plan} />
        <section>
          <h2>Coming days</h2>
          <DayList days={plan.coming.map(({ date, lunch, dinner }) => ({ date, meals: [lunch, dinner] }))} />
        </section>
        <section>
          <details>
            <summary>Past days</summary>
            <p className="muted">Days that pass without a mark count as eaten. Open a day to correct it.</p>
            <DayList days={days} />
          </details>
        </section>
      </div>
      <Tabs current="/" />
    </main>
  );
}

function MealPanel({ plan, meal }: { plan: MealPlan; meal: Meal }) {
  const { status, batch, next } = plan[meal];
  const other = plan[meal === 'lunch' ? 'dinner' : 'lunch'];
  const spare = plan.batches.length > 0;
  const suggestion = plan.nextRecipe?.recipe;
  const panel = (
    <section className={`meal meal-${meal}`} data-empty={!batch || undefined} style={batch ? dishStyle(batch.recipe.colour) : undefined}>
      <header className="meal-bar">
        <h2>{MEAL_LABELS[meal]}<span>{meal === 'lunch' ? formatDay(plan.today) : 'Tonight'}</span></h2>
        {meal === 'lunch' && <Link className="icon-button on-dish" href="/batches" aria-label="All batches"><Refrigerator aria-hidden /></Link>}
      </header>
      <div className="meal-dish">
        <h1>{batch ? <Link href={`/recipes/${batch.recipe.id}`}>{batch.recipe.name}</Link> : status === 'skipped' ? 'Skipped' : 'No batch'}</h1>
        {batch && <p className="meal-note">{status !== 'planned' && `${mealStatus({ status })}. `}{batch.left === 0 ? 'None left' : `${countPortions(batch.left)} left`}{status === 'planned' && (next ? `, then ${next.recipe.name}` : '')}</p>}
        {status === 'no_batch' && <p className="meal-note">{suggestion ? `Next in your rotation: ${suggestion.name}.` : 'Your rotation is empty.'}{spare && ' Or choose a batch you have.'}</p>}
      </div>
      {batch && batch.left > 0 && <Containers count={batch.left} />}
      <div className="meal-actions">
        <MealActions meal={meal} date={plan.today} status={status} canSwitch={spare} />
        {status === 'no_batch' && !spare && <Link className="button on-dish-solid" href={suggestion ? `/recipes/${suggestion.id}` : '/rotation'}><ChefHat aria-hidden />{suggestion ? 'Open recipe' : 'Set up the rotation'}</Link>}
      </div>
    </section>
  );
  // Keyed by dish, so one that changes meals is seen to move there.
  const shared = meal === 'dinner' && other.batch?.recipe.id === batch?.recipe.id;
  return batch && !shared ? <ViewTransition key={batch.recipe.id} name={`dish-${batch.recipe.id}`} share="dish" default="none">{panel}</ViewTransition> : panel;
}

function CookNext({ plan: { cook, nextRecipe, today } }: { plan: MealPlan }) {
  const when = !cook ? 'You have enough for the next two months.'
    : `Cook ${cook.cookOn === today ? 'today' : `on ${formatDay(cook.cookOn)}`}. There’s nothing for ${cook.neededFor.meal}${cook.neededFor.date === today ? ' today' : cook.neededFor.date === cook.cookOn ? ' that day' : ' the next day'}.`;
  return (
    <section>
      <div className="section-head"><h2>Cook next</h2><Link className="text-link" href="/rotation"><ArrowUpDown aria-hidden />Rotation</Link></div>
      {nextRecipe ? (
        <div className="cook-card" style={dishStyle(nextRecipe.recipe.colour)}>
          <h3>{nextRecipe.recipe.name}</h3>
          <p>{when}</p>
          <div className="meal-actions">
            <Link className="button on-dish-solid" href={`/recipes/${nextRecipe.recipe.id}?portions=${nextRecipe.portions}`}><ChefHat aria-hidden />Open recipe</Link>
            <SkipButton slotId={nextRecipe.slotId} name={nextRecipe.recipe.name} />
          </div>
        </div>
      ) : <><p>{when}</p><Link className="button" href="/rotation">Set up the rotation</Link></>}
    </section>
  );
}

function DayList({ days }: { days: { date: string; meals: MealView[] }[] }) {
  return (
    <ul className="days">
      {days.map(({ date, meals }) => (
        <li key={date}>
          <Link href={`/days/${date}`}>
            <h3>{formatDay(date)}</h3>
            {MEALS.map((meal) => {
              const item = meals.find((own) => own.meal === meal)!;
              return <p key={meal} data-empty={!item.batch || undefined} style={item.batch ? dishStyle(item.batch.recipe.colour) : undefined}><small>{MEAL_LABELS[meal]}{item.status !== 'planned' && item.batch && `, ${mealStatus(item).toLowerCase()}`}</small>{item.batch?.recipe.name ?? mealStatus(item)}</p>;
            })}
          </Link>
        </li>
      ))}
    </ul>
  );
}
