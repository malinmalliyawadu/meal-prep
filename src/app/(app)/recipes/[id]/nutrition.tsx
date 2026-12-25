import Link from 'next/link';
import { bestCoverage, type NutrientTotal } from '@/domain/nutrition';
import { showAmount, showContributors, showCoverage, showMealShare, showNumber } from '@/lib/nutrition-text';
import type { RecipeNutrition } from '@/services/nutrition';
import type { MyTargets } from '@/services/targets';

function Rows({ nutrients, usual, mine }: { nutrients: NutrientTotal[]; usual: number; mine: MyTargets | null }) {
  return (
    <dl className="nutrients">
      {nutrients.map((nutrient) => {
        const target = mine?.targets.find((row) => row.nutrient === nutrient.key);
        const notes = nutrient.enough
          ? [target && showMealShare(nutrient.amount!, target, mine!.mealShare), showContributors(nutrient), nutrient.coverage < usual - 0.005 && `Based on ${showCoverage(nutrient.coverage)} of the ingredients`, nutrient.mayBeHigher && 'May be higher, as the source is missing part of it']
          : [nutrient.unmeasured ? `${nutrient.unmeasured} isn’t counted, and it matters most here` : `Based on ${showCoverage(nutrient.coverage)} of the ingredients`];
        return (
          <div key={nutrient.key}>
            <dt>{nutrient.label}</dt>
            <dd className={nutrient.enough ? 'nutrient-amount' : 'nutrient-amount muted'}>{nutrient.enough ? showAmount(nutrient.amount!, nutrient.unit) : 'Not enough data'}</dd>
            {notes.filter(Boolean).map((note) => <dd className="nutrient-note" key={String(note)}>{note}.</dd>)}
          </div>
        );
      })}
    </dl>
  );
}

const list = (names: string[]) => names.map((name) => name.toLowerCase()).join(', ');

export function Nutrition({ nutrition, yourProtein, mine }: { nutrition: RecipeNutrition; yourProtein: number | null; mine: MyTargets | null }) {
  const { ingredients, nutrients, notCounted, leftOut, guessedWeights, assumedCooking } = nutrition;
  const amounts = `/recipes/${nutrition.recipeId}/amounts` as const;
  const group = (name: NutrientTotal['group']) => nutrients.filter((nutrient) => nutrient.group === name);
  const usual = bestCoverage(nutrients);
  const protein = nutrients.find(({ key }) => key === 'protein')!;
  return (
    <section className="nutrition" id="nutrition">
      <h2>Nutrition per portion</h2>
      {ingredients.counted === 0 ? (
        <p>Confirm the food for each ingredient to see this. <Link className="text-link" href={amounts}>Confirm foods</Link></p>
      ) : (
        <>
          <p>An estimate, based on {showCoverage(usual)} of the ingredients unless a line says otherwise.</p>
          {mine
            ? <p>One meal’s share is {showNumber(mine.mealShare)}% of your daily target. One meal can’t show whether you get enough overall. <Link href="/diet">Change the share</Link></p>
            : <p><Link href="/settings">Add your age and sex</Link> to compare this with daily targets.</p>}
          <Rows mine={mine} usual={usual} nutrients={group('main')} />
          {protein.enough && yourProtein !== null && <p>You entered {showAmount(yourProtein, 'g')} of protein. This works out at {showAmount(protein.amount!, 'g')}.</p>}
          <details><summary>Minerals</summary><Rows mine={mine} usual={usual} nutrients={group('minerals')} /></details>
          <details><summary>Vitamins</summary><Rows mine={mine} usual={usual} nutrients={group('vitamins')} /></details>
          <details>
            <summary>How this was worked out</summary>
            {notCounted.length > 0 && <p>Not counted: {list(notCounted)}.</p>}
            {leftOut.length > 0 && <p>Left out by you: {list(leftOut)}.</p>}
            {guessedWeights.length > 0 && <p>Guessed weight: {list(guessedWeights)}.</p>}
            {assumedCooking.length > 0 && <p>Assumed cooking method: {list(assumedCooking)}.</p>}
            <p>Values are from the New Zealand Food Composition Database, with USDA figures for vitamin K where it has none. Vitamins and minerals lost in cooking are taken off where FOODfiles publishes a loss.</p>
            <Link className="text-link" href={amounts}>Check foods and weights</Link>
          </details>
        </>
      )}
    </section>
  );
}
