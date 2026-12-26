import type { Metadata } from 'next';
import { Tabs } from '@/components/tabs';
import { requireUser } from '@/lib/auth';
import { searchRecipes } from '@/services/recipes';
import { getRotation } from '@/services/rotation';
import { listShoppingLists } from '@/services/shopping';
import { NewList } from './new-list';

export const metadata: Metadata = { title: 'New shopping list' };

export default async function NewListPage() {
  await requireUser();
  const [recipes, rotation, lists] = await Promise.all([searchRecipes({ status: 'active' }), getRotation(), listShoppingLists()]);
  const planned = rotation.order.slice(0, 2).map(({ recipe, portions }, i) => ({ id: recipe.id, portions, when: i === 0 ? 'Cook next' : 'Cook after that' }));
  const choices = recipes.map(({ id, name, colour, ingredientCount }) => ({ id, name, colour, ready: ingredientCount > 0, plan: planned.find((slot) => slot.id === id) ?? null }));
  // Recipes you can shop for come first, led by the batches you are about to cook.
  const rank = (choice: (typeof choices)[number]) => (choice.plan ? planned.indexOf(choice.plan) : planned.length);
  choices.sort((a, b) => Number(b.ready) - Number(a.ready) || rank(a) - rank(b));
  const suggested = planned.find((slot) => choices.some((choice) => choice.id === slot.id && choice.ready));
  return (
    <main className="page tabbed">
      <NewList choices={choices} suggested={suggested?.id ?? null} hasLists={lists.length > 0} />
      <Tabs current="/shopping" />
    </main>
  );
}
