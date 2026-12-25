import { ArrowUpDown, Check, ChefHat } from 'lucide-react';
import type { Viewport } from 'next';
import Link from 'next/link';
import { cache, ViewTransition } from 'react';
import { Containers } from '@/components/containers';
import { Tabs } from '@/components/tabs';
import { WeekActions } from '@/components/week-actions';
import { COLOURS } from '@/domain/constants';
import { formatDate, formatWeek } from '@/domain/dates';
import { requireUser } from '@/lib/auth';
import { dishStyle } from '@/lib/dish-style';
import { getRotation, type RotationWeek } from '@/services/rotation';

const loadRotation = cache(() => getRotation());

export async function generateViewport(): Promise<Viewport> {
  await requireUser();
  const dish = (await loadRotation()).weeks[0]?.recipe;
  return dish ? { themeColor: COLOURS[dish.colour].bg } : {};
}

export default async function ThisWeekPage() {
  await requireUser();
  const rotation = await loadRotation();
  const [now, next] = rotation.weeks as [RotationWeek, RotationWeek];

  if (rotation.order.length === 0) {
    return (
      <main className="page message">
        <h1>No rotation yet</h1>
        <p>Pick the batches you like to cook, in order. They repeat week by week.</p>
        <Link className="button" href="/rotation">Set up the rotation</Link>
        <Tabs current="/" />
      </main>
    );
  }
  return (
    <main className="weeks">
      <Week week={now} title="This week" usualGoesTo="next week"
        startNow={rotation.startsOn ? rotation.order.map(({ slotId, recipe, portions }) => ({ slotId, recipeId: recipe.id, portions })) : undefined}
        startPlace={rotation.order.findIndex((slot) => slot.slotId === rotation.currentSlotId) + 1} startsOn={rotation.startsOn} />
      <Week week={next} title="Next week" usualGoesTo="the week after" repeated={next.recipe?.id === now.recipe?.id} />
      <Tabs current="/" />
    </main>
  );
}

type WeekProps = {
  week: RotationWeek; title: string; usualGoesTo: string; repeated?: boolean; startsOn?: string | null;
  startNow?: { slotId: string; recipeId: string; portions: number }[]; startPlace?: number;
};

function Week({ week, title, usualGoesTo, repeated, startsOn, startNow, startPlace }: WeekProps) {
  const { recipe, usual, status } = week;
  const first = title === 'This week';
  const panel = (
    <section className={first ? 'week week-now' : 'week week-next'} data-empty={!recipe || undefined} style={recipe ? dishStyle(recipe.colour) : undefined}>
      <header className="week-bar">
        <h2>{title}<span>{formatWeek(week.weekStart)}</span></h2>
        {first && <Link className="icon-button on-dish" href="/rotation" aria-label="Change the order"><ArrowUpDown aria-hidden /></Link>}
      </header>
      <div className="week-dish">
        {recipe ? <h1><Link href={`/recipes/${recipe.id}?portions=${week.portions}`}>{recipe.name}</Link></h1> : <h1>{status === 'skipped' ? 'Week off' : 'Not started'}</h1>}
        {week.cookedOn && <p className="week-note"><Check aria-hidden />Cooked on {formatDate(week.cookedOn)}</p>}
        {status === 'swapped' && <p className="week-note">Instead of {usual?.name}</p>}
        {status === 'skipped' && <p className="week-note">{usual?.name} moves to {usualGoesTo}.</p>}
        {startsOn && <p className="week-note">Your rotation starts on {formatDate(startsOn)}.</p>}
      </div>
      {first && recipe && <Containers count={week.portions} />}
      <div className="week-actions">
        {first && recipe && <Link className="button on-dish-solid" href={`/recipes/${recipe.id}?portions=${week.portions}`}><ChefHat aria-hidden />Open recipe</Link>}
        <WeekActions week={week.weekStart} status={status} startNow={startNow} startPlace={startPlace} />
      </div>
    </section>
  );
  // Keyed by dish, so one that changes weeks is seen to move there.
  return recipe && !repeated ? <ViewTransition key={recipe.id} name={`dish-${recipe.id}`} share="dish" default="none">{panel}</ViewTransition> : panel;
}
