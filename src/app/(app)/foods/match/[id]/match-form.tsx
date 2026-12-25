'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { saveMatchAction } from '@/app/actions';
import type { Confidence } from '@/domain/food-match';
import { usuallyWeighedAs, type WeighedAs } from '@/domain/food-weight';
import { CONFIDENCE_LABELS } from '@/lib/match-text';
import type { Match } from '@/services/ingredient-foods';

type Food = { id: string; name: string; sourceFoodId: string; foodGroup: string; ediblePercent: number | null };
type Props = {
  ingredientId: string; canned: boolean; goTo: Parameters<typeof saveMatchAction>[1]; match: Match;
  found: { food: Food; confidence: Confidence | null }[]; usdaFoods: { id: string; name: string }[];
};
const LEAVE_OUT = 'leave-out';

export function MatchForm({ ingredientId, canned, goTo, match, found, usdaFoods }: Props) {
  const options = match.food && !found.some(({ food }) => food.id === match.food!.id) ? [{ food: match.food as Food, confidence: match.confidence }, ...found] : found;
  const usdaOptions = match.usdaFood && !usdaFoods.some((food) => food.id === match.usdaFood!.id) ? [match.usdaFood, ...usdaFoods] : usdaFoods;
  const [choice, setChoice] = useState(match.status === 'left_out' ? LEAVE_OUT : match.confidence === 'low' ? '' : match.food?.id ?? '');
  const [weighedAs, setWeighedAs] = useState<WeighedAs>(match.weighedAs);
  const [usdaId, setUsdaId] = useState(match.usdaFood?.id ?? '');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const chosen = options.find(({ food }) => food.id === choice)?.food;

  const choose = (food: Food) => { setChoice(food.id); setWeighedAs(food.id === match.food?.id ? match.weighedAs : usuallyWeighedAs(food)); };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!choice) return setError('Choose a food first.');
    start(async () => setError((await saveMatchAction({ ingredientId, canned, foodId: choice === LEAVE_OUT ? null : choice, usdaFoodId: usdaId || null, weighedAs }, goTo).catch((problem) => {
      if (problem?.digest?.startsWith('NEXT_')) throw problem; // Next uses this to redirect
      return { error: 'Couldn’t reach the server. Try again.' };
    }))?.error ?? ''));
  }

  return (
    <form onSubmit={submit}>
      <fieldset className="food-choices">
        <legend className="visually-hidden">Food</legend>
        {options.map(({ food, confidence }) => (
          <label key={food.id} className="food-choice">
            <input type="radio" name="food" checked={choice === food.id} onChange={() => choose(food)} />
            <span>{food.name}<small>{food.id === match.food?.id && match.status === 'confirmed' ? 'Your choice' : confidence ? CONFIDENCE_LABELS[confidence] : food.foodGroup}, {food.sourceFoodId}</small></span>
          </label>
        ))}
        <label className="food-choice">
          <input type="radio" name="food" checked={choice === LEAVE_OUT} onChange={() => setChoice(LEAVE_OUT)} />
          <span>Leave it out of nutrition<small>For water, baking paper and the like</small></span>
        </label>
      </fieldset>
      {chosen && chosen.ediblePercent !== null && chosen.ediblePercent < 100 && !canned && (
        <fieldset className="food-choices">
          <legend>When a recipe gives grams, that is</legend>
          <label className="food-choice"><input type="radio" name="weighed" checked={weighedAs === 'bought'} onChange={() => setWeighedAs('bought')} /><span>The weight you buy<small>{chosen.ediblePercent}% of it is counted. The rest is peel, core or bone.</small></span></label>
          <label className="food-choice"><input type="radio" name="weighed" checked={weighedAs === 'ready'} onChange={() => setWeighedAs('ready')} /><span>Only the part you eat<small>All of it is counted, like boneless chicken</small></span></label>
        </fieldset>
      )}
      {choice !== LEAVE_OUT && usdaOptions.length > 0 && (
        <label className="field">Vitamin K and extra weights, from the USDA
          <select value={usdaId} onChange={(event) => setUsdaId(event.target.value)}>
            <option value="">None</option>
            {usdaOptions.map((food) => <option key={food.id} value={food.id}>{food.name}</option>)}
          </select>
        </label>
      )}
      <p className="error" role="alert">{error}</p>
      <button className="button" disabled={pending}>{pending ? 'Saving' : 'Save food'}</button>
    </form>
  );
}
