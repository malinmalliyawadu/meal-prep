import { ArrowLeft, SlidersHorizontal } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Tabs } from '@/components/tabs';
import { addDays, formatDay, todayInNz } from '@/domain/dates';
import type { GapStatus } from '@/domain/gaps';
import { MEAL_LABELS } from '@/domain/meals';
import { requireUser } from '@/lib/auth';
import { describeOver } from '@/lib/diet-text';
import { mealStatus } from '@/lib/meal-text';
import { describeGain, describeIdea, NUTRIENT_CAUTIONS, showAmount, showContributors, showCoverage, showNumber, showPercent } from '@/lib/nutrition-text';
import { getAverageDay, type AverageDay } from '@/services/average-day';
import { detailId, Glance } from './glance';

export const metadata: Metadata = { title: 'Nutrition' };

type Row = AverageDay['gaps'][number];
const SECTIONS: { status: GapStatus; title: string; intro?: string }[] = [
  { status: 'likely_low', title: 'Likely low', intro: 'Biggest gap first.' },
  { status: 'below_yours', title: 'Below your own target', intro: 'You set this target. You already have at least the official average need.' },
  { status: 'too_much', title: 'More than suggested' },
  { status: 'on_track', title: 'On track' },
];

function Gaps({ rows, day }: { rows: Row[]; day: AverageDay }) {
  const daily = day.basis === 'day';
  const recipes = new Set(day.batches.map(({ recipeId }) => recipeId)).size;
  return (
    <dl className="nutrients">
      {rows.map((row) => {
        const enough = row.status !== 'not_enough_data';
        const { ear } = row.target;
        const notes = enough ? [
          `${showPercent(row.percent)} of ${row.most ? (daily ? 'the most to have in a day' : 'the most for one meal') : daily ? 'your daily target' : 'one meal’s share'}, ${showAmount(row.goal, row.unit)}`,
          daily && row.total > 0 && (row.supplements > 0 ? `${showAmount(row.food ?? 0, row.unit)} from food, ${showAmount(row.supplements, row.unit)} from supplements` : 'All from food'),
          row.status === 'likely_low' && (ear === null ? 'The official target here is an adequate intake, so this is weaker evidence' : `The average need is ${showAmount(ear, row.unit)}`),
          showContributors(row.from),
          `Based on ${showCoverage(row.from.coverage)} of ${daily ? 'your food' : 'the ingredients'}`,
          row.from.mayBeHigher && 'May be higher, as the source is missing part of it',
          NUTRIENT_CAUTIONS[row.key],
        ] : [row.from.unmeasured ? `${row.from.unmeasured} isn’t counted, and it matters most here` : `Based on ${showCoverage(row.from.coverage)} of ${daily ? 'your food' : 'the ingredients'}`];
        return (
          <div key={row.key} id={detailId(row.key)}>
            <dt>{row.label}</dt>
            <dd className={enough ? 'nutrient-amount' : 'nutrient-amount muted'}>{enough ? showAmount(row.total, row.unit) : 'Not enough data'}</dd>
            {notes.filter(Boolean).map((note) => <dd className="nutrient-note" key={String(note)}>{note}.</dd>)}
            {row.ideas.length > 0 && (
              <dd className="ideas">
                <ul>{row.ideas.map((idea) => <li key={`${idea.kind} ${idea.sourceFoodId}`}>{describeIdea(idea, recipes)}<small>{describeGain(idea.amount, row.unit)} {daily ? 'a day' : 'per meal'} on average, {showPercent(idea.percent)} of {daily ? 'your target' : 'one meal’s share'}</small></li>)}</ul>
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}
/** The seven days behind the average, with the ones still to come labelled. */
function Days({ days }: { days: AverageDay['days'] }) {
  return (
    <ul className="foods">
      {days.map(({ date, planned, meals, protein }) => (
        <li key={date}>
          <div className="amount-row"><Link href={`/nutrition?date=${date}`}>{formatDay(date)}</Link>{planned && <span className="planned">Planned</span>}</div>
          <MealLines meals={meals} planned={planned} />
          <small>{protein === null ? 'Protein: not enough data' : `${showAmount(protein, 'g')} protein`}</small>
        </li>
      ))}
    </ul>
  );
}
const MealLines = ({ meals, planned }: { meals: AverageDay['days'][number]['meals']; planned: boolean }) => meals.map((item) => (
  <small key={item.meal}>{MEAL_LABELS[item.meal]}: {item.batch ? `${item.batch.recipe.name}${item.status === 'assumed' || (planned && item.status !== 'planned') ? ` (${mealStatus(item).toLowerCase()})` : ''}` : mealStatus(item).toLowerCase()}</small>
));
const Fold = ({ title, children }: { title: string; children: ReactNode }) => <details><summary>{title}</summary>{children}</details>;

export default async function NutritionPage({ searchParams }: PageProps<'/nutrition'>) {
  await requireUser();
  const params = await searchParams;
  const date = typeof params.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(params.date) && !Number.isNaN(Date.parse(params.date)) ? params.date : null;
  if (date) return <OneDay date={date} />;
  const period = params.period === 'rotation' ? 'rotation' : 'week';
  const day = await getAverageDay({ period });
  const daily = day.basis === 'day';
  const lacking = day.gaps.filter(({ status }) => status === 'not_enough_data');
  const nothing = day.batches.length === 0 && !(daily && day.regular.foods > 0);
  const { unknownMeals } = day;
  return (
    <main className="page tabbed">
      <header className="masthead">
        <h1>Nutrition</h1>
        <Link className="icon-button" href="/diet" aria-label="Regular foods and supplements"><SlidersHorizontal aria-hidden /></Link>
      </header>
      <nav className="segments two" aria-label="Time covered">
        <Link href="/nutrition" aria-current={period === 'week' ? 'page' : undefined}>This week</Link>
        <Link href="/nutrition?period=rotation" aria-current={period === 'rotation' ? 'page' : undefined}>Whole rotation</Link>
      </nav>
      <section className="nutrition">
        {nothing ? <p>{period === 'week' ? <>There are no meals from a batch this week. <Link href="/batches/new">Add leftovers</Link> or log a cook.</> : <>There are no recipes in your rotation yet. <Link href="/rotation">Set up the rotation</Link></>}</p> : (
          <p>{period === 'week' ? (daily ? 'The average of this week’s seven days, using planned meals for days still to come.' : 'An average meal this week, using planned meals for days still to come.') : daily ? 'An average day across your rotation, at two portions a day.' : 'An average meal across your rotation.'}{daily && ` It adds ${day.regular.foods} regular ${day.regular.foods === 1 ? 'food' : 'foods'} and ${day.regular.supplements} ${day.regular.supplements === 1 ? 'supplement' : 'supplements'}.`}</p>
        )}
        {unknownMeals > 0 && !nothing && <p>{unknownMeals} of 14 meals {unknownMeals === 1 ? 'is' : 'are'} unknown. {daily ? 'They count as missing, not zero.' : 'They’re left out.'} <Link href="/">Fill in a day</Link></p>}
      </section>
      {!nothing && <Glance day={day} />}
      {period === 'week' && <section className="nutrition"><h2>Day by day</h2><Days days={day.days} /></section>}
      {(!nothing || !day.who || !daily) && <section className="nutrition">
        {!nothing && (
          <>
            <p>An estimate, based on {showCoverage(day.coverage)} of {daily ? 'your food' : 'the ingredients'}. It can’t show a deficiency. If you’re worried, see your GP, who can order a blood test.</p>
            {day.emptyRecipes.length > 0 && <p>No ingredients yet: {day.emptyRecipes.join(', ')}.</p>}
          </>
        )}
        {!day.who && <p><Link href="/settings">Add your age and sex</Link> to compare this with daily targets.</p>}
        {day.who && !daily && <p>This covers your meal prep only, so it can’t say what you’re likely low in. Add your <Link href="/diet">regular foods and supplements</Link>, then tick that they cover most of what you eat.</p>}
      </section>}
      {day.limits.length > 0 && (
        <section className="nutrition">
          <h2>Above a limit</h2>
          {!daily && <p>For a whole day, with your prepped meals, regular foods and supplements.</p>}
          <ul className="foods">{day.limits.map((item) => { const { title, detail } = describeOver(item, 'food'); return <li key={item.label}><strong>{title}</strong><small>{detail} <a href={item.sourceUrl} target="_blank" rel="noreferrer">Source<span className="visually-hidden"> for {item.label}</span></a></small></li>; })}</ul>
        </section>
      )}
      {!nothing && (daily ? SECTIONS.map(({ status, title, intro }) => {
        const rows = day.gaps.filter((row) => row.status === status);
        return rows.length > 0 && <section className="nutrition" key={status}><h2>{title}</h2>{intro && <p>{intro}</p>}<Gaps rows={rows} day={day} /></section>;
      }) : day.gaps.length > lacking.length && (
        <section className="nutrition">
          <h2>Compared with one meal’s share</h2>
          <p>One meal’s share is {showNumber(day.mealShare!)}% of your daily target. The smallest share is first.</p>
          <Gaps rows={day.gaps.filter(({ status }) => status !== 'not_enough_data')} day={day} />
        </section>
      ))}
      {!nothing && (
        <section className="nutrition">
          {lacking.length > 0 && <Fold title={`Not enough data (${lacking.length})`}><p>Less than 80% of {daily ? 'your food' : 'the ingredients'} has a figure for these, or an amount that matters is missing. <Link href="/foods/match">Check your foods</Link></p><Gaps rows={lacking} day={day} /></Fold>}
          <Fold title={day.who ? 'No daily target' : 'Amounts'}>
            <dl className="nutrients">{day.others.map((row) => <div key={row.key}><dt>{row.label}</dt><dd className={row.enough ? 'nutrient-amount' : 'nutrient-amount muted'}>{row.enough ? showAmount(row.amount!, row.unit) : 'Not enough data'}</dd><dd className="nutrient-note">Based on {showCoverage(row.coverage)} of {daily ? 'your food' : 'the ingredients'}.</dd></div>)}</dl>
          </Fold>
          <Fold title={`Different plants: ${day.plants.length}`}>
            {day.plants.length > 0 && <p>{day.plants.join(', ').replace(/^./, (first) => first.toUpperCase())}.</p>}
            <p>Fruit, vegetables, pulses, nuts, seeds and wholegrains you have confirmed. Herbs, spices, oils and juices aren’t counted. There’s no official target.</p>
          </Fold>
          <Fold title="Where this comes from">
            <p>Food values are from the New Zealand Food Composition Database, with USDA figures for vitamin K where it has none. Suggestions use the same values, after cooking losses.</p>
            <p>“Likely low” means less than the average need, or less than the adequate intake where there is no average need. <Link href="/targets">See your daily targets</Link></p>
          </Fold>
        </section>
      )}
      <Tabs current="/nutrition" />
    </main>
  );
}

/** One day on its own. It says nothing about being low, because one day cannot show that. */
async function OneDay({ date }: { date: string }) {
  const day = await getAverageDay({ date });
  const [own] = day.days;
  const known = day.gaps.filter(({ status }) => status !== 'not_enough_data');
  const lacking = [...day.gaps.filter(({ status }) => status === 'not_enough_data').map(({ label }) => label), ...day.others.filter(({ enough }) => !enough).map(({ label }) => label)];
  return (
    <main className="page tabbed">
      <header className="masthead">
        <h1>{formatDay(date)}</h1>
        <Link className="icon-button" href="/nutrition" aria-label="Back to the week"><ArrowLeft aria-hidden /></Link>
      </header>
      <section className="nutrition">
        <div className="foods">
          {own!.planned && <p className="planned-day"><span className="planned">Planned</span></p>}
          <MealLines meals={own!.meals} planned={own!.planned} />
        </div>
        <p>{day.regular.foods + day.regular.supplements > 0 ? 'These portions, plus an average day of your regular foods and supplements.' : 'These portions only. You have no regular foods or supplements yet.'} Based on {showCoverage(day.coverage)} of your food. One day can’t show if you’re low in something.</p>
        {date <= addDays(todayInNz(), 60) && <p><Link href={`/days/${date}`}>Correct this day</Link></p>}
      </section>
      <section className="nutrition">
        <dl className="nutrients">
          {known.map((row) => <div key={row.key}><dt>{row.label}</dt><dd className="nutrient-amount">{showAmount(row.total, row.unit)}</dd><dd className="nutrient-note">{showPercent(row.percent)} of {row.most ? 'the most to have in a day' : 'your daily target'}.{showContributors(row.from) && ` ${showContributors(row.from)}.`}</dd></div>)}
          {day.others.filter(({ enough }) => enough).map((row) => <div key={row.key}><dt>{row.label}</dt><dd className="nutrient-amount">{showAmount(row.amount!, row.unit)}</dd></div>)}
        </dl>
        {lacking.length > 0 && <p><strong>Not enough data:</strong> {lacking.join(', ')}.</p>}
      </section>
      <Tabs current="/nutrition" />
    </main>
  );
}
