'use client';
import { ArrowLeft, ArrowRight, Check, ListChecks, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { IngredientList } from '@/components/ingredient-list';
import { dishStyle } from '@/lib/dish-style';
import type { Recipe } from '@/services/recipes';
import { useWakeLock } from './use-wake-lock';

export function CookView({ recipe, portions }: { recipe: Recipe; portions: number }) {
  const [step, setStep] = useState(0);
  const sheet = useRef<HTMLDialogElement>(null);
  const text = useRef<HTMLParagraphElement>(null);
  const awake = useWakeLock();
  const last = recipe.steps.length - 1;
  const back = `/recipes/${recipe.id}?portions=${portions}` as const;

  const go = (next: number) => {
    setStep(Math.min(last, Math.max(0, next)));
    text.current?.parentElement?.scrollTo(0, 0);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (sheet.current?.open) return;
      if (event.key === 'ArrowRight') setStep((now) => Math.min(last, now + 1));
      if (event.key === 'ArrowLeft') setStep((now) => Math.max(0, now - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [last]);

  return (
    <main className="cook" style={dishStyle(recipe.colour)}>
      <header className="cook-top">
        <Link className="icon-button on-dish" href={back} aria-label="Stop cooking"><X aria-hidden /></Link>
        <h1>{recipe.name}</h1>
        <p className="cook-awake">{awake === 'on' ? 'Screen stays on' : awake === 'off' ? 'Screen may sleep' : ''}</p>
      </header>
      <ol className="cook-progress" aria-hidden>{recipe.steps.map((_, i) => <li key={i} data-done={i <= step || undefined} />)}</ol>
      <section className="cook-step" aria-live="polite">
        <h2>Step {step + 1} of {last + 1}</h2>
        <p key={step} ref={text}>{recipe.steps[step]}</p>
      </section>
      <nav className="cook-nav" aria-label="Steps">
        <button className="cook-back" onClick={() => go(step - 1)} disabled={step === 0} aria-label="Previous step"><ArrowLeft aria-hidden /></button>
        <button className="cook-ingredients" onClick={() => sheet.current?.showModal()}><ListChecks aria-hidden />Ingredients</button>
        {step < last ? <button className="cook-next" onClick={() => go(step + 1)}>Next<ArrowRight aria-hidden /></button>
          : <Link className="cook-next" href={`/recipes/${recipe.id}/log?portions=${portions}`}>Done<Check aria-hidden /></Link>}
      </nav>
      <dialog ref={sheet} className="sheet" aria-labelledby="sheet-title" onClick={(event) => event.target === event.currentTarget && sheet.current?.close()}>
        <div className="sheet-body">
          <header><h2 id="sheet-title">For {portions} {portions === 1 ? 'portion' : 'portions'}</h2>
            <button className="icon-button" onClick={() => sheet.current?.close()} aria-label="Close ingredients"><X aria-hidden /></button></header>
          {recipe.ingredients.length ? <IngredientList recipe={recipe} portions={portions} /> : <p>No ingredients saved for this recipe.</p>}
        </div>
      </dialog>
    </main>
  );
}
