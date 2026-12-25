'use client';
import { useState, useTransition, type FormEvent } from 'react';
import { saveLineSettingsAction } from '@/app/actions';
import { COOKING_LABELS, COOKING_METHODS, type CookingMethod } from '@/domain/cooking';

type Line = { id: string; name: string; optional: boolean; includeOptional: boolean; shareEaten: number; cookingMethod: CookingMethod | null; usual: CookingMethod | null };

export function LineSettings({ recipeId, line }: { recipeId: string; line: Line }) {
  const [optional, setOptional] = useState(line.optional);
  const [include, setInclude] = useState(line.includeOptional);
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const share = String(form.get('share') ?? '').trim();
    const cookingMethod = COOKING_METHODS.find((method) => method === form.get('cooking')) ?? null;
    const cooking = line.usual ? { cookingMethod } : {};
    start(async () => {
      const result = await saveLineSettingsAction(recipeId, line.id, { optional, includeOptional: optional && include, shareEaten: share ? Number(share) : 100, ...cooking }).catch(() => ({ error: 'Couldn’t reach the server. Try again.' }));
      setMessage(result?.error ? result : { ok: 'Saved.' });
    });
  }
  return (
    <details>
      <summary aria-label={`Change how ${line.name} counts`}>Change what counts</summary>
      <form className="weight-form" onSubmit={submit}>
        {line.usual && <label className="field">How it is cooked
          <select name="cooking" defaultValue={line.cookingMethod ?? ''}>
            <option value="">Usual: {COOKING_LABELS[line.usual].toLowerCase()}</option>
            {COOKING_METHODS.map((method) => <option key={method} value={method}>{COOKING_LABELS[method]}</option>)}
          </select>
        </label>}
        <label className="field">Percent that gets eaten<input name="share" type="number" inputMode="decimal" min={0} max={100} step="any" defaultValue={line.shareEaten} /></label>
        <p className="muted">Use less than 100 for a marinade you pour away.</p>
        <label className="check"><input type="checkbox" checked={optional} onChange={(event) => setOptional(event.target.checked)} />Optional ingredient</label>
        {optional && <label className="check"><input type="checkbox" checked={include} onChange={(event) => setInclude(event.target.checked)} />I use it, so count it</label>}
        <button className="button quiet" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
        <p className={message.error ? 'error' : 'muted'} role="status">{message.error ?? message.ok}</p>
      </form>
    </details>
  );
}
