'use client';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition, type FormEvent } from 'react';
import { readRecipeAction } from '@/app/actions';
import { RecipeForm } from '@/components/recipe-form';
import type { ImportedRecipe } from '@/services/import';
import type { listIngredients, Recipe } from '@/services/recipes';

type Read = { found: ImportedRecipe; recipe: Recipe | null };

export function Importer({ into, known }: { into: Recipe | null; known: Awaited<ReturnType<typeof listIngredients>> }) {
  const [url, setUrl] = useState(into?.sourceUrl ?? '');
  const [text, setText] = useState('');
  const [read, setRead] = useState<Read | null>(null);
  const [problem, setProblem] = useState<{ from: 'url' | 'text'; message: string } | null>(null);
  const [pending, start] = useTransition();
  const [reading, setReading] = useState<'url' | 'text'>('url');

  function submit(event: FormEvent, from: 'url' | 'text') {
    event.preventDefault();
    setReading(from);
    setProblem(null);
    start(async () => {
      const result = await readRecipeAction(from === 'url' ? { url } : { text }, into?.id ?? null).catch(() => ({ error: 'Couldn’t reach the server. Try again.' }));
      if ('error' in result) {
        setProblem({ from, message: result.error });
        return;
      }
      // A link that failed is still where the pasted recipe came from.
      const sourceUrl = result.found.sourceUrl ?? (/^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : null);
      setRead({ ...result, found: { ...result.found, sourceUrl } });
      window.scrollTo(0, 0);
    });
  }

  if (read) return <RecipeForm recipe={read.recipe} known={known} imported={read.found} onBack={() => setRead(null)} />;
  return (
    <main className="page form">
      <header className="masthead">
        <h1>{into ? `Import ${into.name}` : 'Import a recipe'}</h1>
        <Link className="icon-button" href={into ? `/recipes/${into.id}` : '/recipes'} aria-label="Cancel"><X aria-hidden /></Link>
      </header>
      <form className="stack" onSubmit={(event) => submit(event, 'url')}>
        <label className="field">Recipe link
          <input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" placeholder="https://" required value={url} onChange={(event) => setUrl(event.target.value)} />
        </label>
        {problem?.from === 'url' && <p className="error" role="alert">{problem.message}</p>}
        <button className="button" disabled={pending}>{pending && reading === 'url' ? 'Reading the page' : 'Read recipe'}</button>
        <p className="muted">You check everything before it’s saved.</p>
      </form>
      <section>
        <h2>Or paste it</h2>
        <form className="stack" onSubmit={(event) => submit(event, 'text')}>
          <label className="field">Recipe text
            <textarea rows={9} required value={text} onChange={(event) => setText(event.target.value)} placeholder={'Name\nServes 4\n\nIngredients\n…\n\nMethod\n…'} />
          </label>
          <p className="muted">For sites that block import or need a subscription. Keep the headings “Ingredients” and “Method” if you can.</p>
          {problem?.from === 'text' && <p className="error" role="alert">{problem.message}</p>}
          <button className="button quiet" disabled={pending}>{pending && reading === 'text' ? 'Reading the text' : 'Read pasted recipe'}</button>
        </form>
      </section>
    </main>
  );
}
