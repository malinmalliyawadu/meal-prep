import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { COOKING_LABELS, cookingOf } from '@/domain/cooking';
import { formatAmount } from '@/domain/units';
import { requireUser } from '@/lib/auth';
import { dishStyle } from '@/lib/dish-style';
import { matchHref, showGrams } from '@/lib/match-text';
import { ServiceError } from '@/services/errors';
import { getFoodData } from '@/services/foods';
import { getRecipeAmounts, type RecipeAmounts } from '@/services/ingredient-foods';
import { LineSettings } from './line-settings';

export const metadata: Metadata = { title: 'Foods and weights' };

type Line = RecipeAmounts['lines'][number];
/** Empty when cooking makes no difference, such as for oil or food that is already cooked. */
const usualCooking = ({ match: { food }, note, originalText }: Line) => (food && cookingOf(food, 'simmered').loss ? cookingOf(food, null, `${note} ${originalText ?? ''}`).method : null);
function status(line: Line): string {
  if (line.match.status === 'left_out') return 'Left out of nutrition';
  if (line.match.status === 'none') return 'Not counted. Choose a food.';
  if (line.optional && !line.includeOptional) return 'Optional, not counted';
  if (!line.weight || line.weight.grams === null) return line.weight?.reason === 'no_amount' ? 'Not counted. The recipe gives no amount.' : `Not counted. ${line.weight?.from}.`;
  if (line.match.status === 'suggested') return 'Not counted until you confirm the food';
  return line.shareEaten < 100 ? `${line.shareEaten}% eaten, ${showGrams(line.eatenGrams!)}` : '';
}

export default async function AmountsPage({ params }: PageProps<'/recipes/[id]/amounts'>) {
  await requireUser();
  const [recipe, sources] = await Promise.all([
    getRecipeAmounts((await params).id).catch((error: unknown) => {
      if (error instanceof ServiceError && error.code === 'not_found') notFound();
      throw error;
    }),
    getFoodData(),
  ]);
  const matters = recipe.lines.filter((line) => line.match.status !== 'left_out' && !(line.optional && !line.includeOptional));
  return (
    <main className="page" style={dishStyle(recipe.colour)}>
      <header className="masthead">
        <h1 className="food-name">{recipe.name}</h1>
        <Link className="icon-button" href={`/recipes/${recipe.id}`} aria-label="Back to the recipe"><ArrowLeft aria-hidden /></Link>
      </header>
      {sources.length === 0 ? (
        <div className="empty"><h2>No food data yet</h2><p>Upload it in Settings first.</p><Link className="button" href="/settings">Open settings</Link></div>
      ) : (
        <>
          <p>{matters.filter((line) => line.counted).length} of {matters.length} ingredients are ready for nutrition. Weights are for all {recipe.servings} portions.</p>
          <ul className="foods amounts">
            {recipe.lines.map((line) => {
              const note = status(line);
              return (
                <li key={line.id}>
                  <div className="amount-row">
                    <Link href={matchHref(line.ingredientId, line.canned, recipe.id)}>{[formatAmount(line), line.name].filter(Boolean).join(' ')}</Link>
                    {line.weight && line.weight.grams !== null && <strong>{line.weight.guess && 'About '}{showGrams(line.weight.grams)}</strong>}
                  </div>
                  {line.match.food && <small>{line.match.food.name}</small>}
                  {line.weight && line.weight.grams !== null && <small>{line.weight.guess && line.weight.from !== 'Your guess' && 'Guess. '}{line.weight.from}</small>}
                  {line.cooking?.loss && <small>{line.cooking.assumed ? 'Assumed' : 'Set to'} {COOKING_LABELS[line.cooking.method].toLowerCase()}. Cooking losses from FOODfiles</small>}
                  {note && <small className="amount-note">{note}</small>}
                  {line.warning && <small className="error">{line.warning}</small>}
                  {line.match.status !== 'left_out' && <LineSettings recipeId={recipe.id} line={{ id: line.id, name: line.name, optional: line.optional, includeOptional: line.includeOptional, shareEaten: line.shareEaten, cookingMethod: line.cookingMethod, usual: usualCooking(line) }} />}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </main>
  );
}
