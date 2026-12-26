import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { MAX_PORTIONS } from '../domain/constants';
import { MARKS, MEALS } from '../domain/meals';
import { addLeftovers, correctPortions, getMealPlan, listBatches, markMeal, setMealBatch, type Batch, type MealPlan, type MealView } from '../services/batches';
import type { Rotation } from '../services/rotation';
import { ADD, both, CHANGE, link, READ, reply } from './reply';

export const batchView = (batch: Batch | null) => batch && {
  batchId: batch.id, recipeId: batch.recipe.id, name: batch.recipe.name, leftovers: batch.leftovers, cookedOn: batch.cookedOn, portionsMade: batch.made, portionsLeft: batch.left,
};
const mealView = ({ status, batch }: MealView) => ({ status, batch: batchView(batch) });
const plannedView = (plan: MealPlan['lunch']) => ({ today: mealView(plan), current: batchView(plan.current), next: batchView(plan.next) });
export const orderView = ({ order }: Rotation) => order.map(({ recipe, ...slot }, i) => ({ place: i + 1, ...slot, recipeId: recipe.id, name: recipe.name }));
/** What the user sees on the home page. */
export const planView = (plan: MealPlan) => ({
  today: plan.today, lunch: plannedView(plan.lunch), dinner: plannedView(plan.dinner),
  comingDays: plan.coming.map(({ date, lunch, dinner }) => ({ date, lunch: { status: lunch.status, name: lunch.batch?.recipe.name ?? null }, dinner: { status: dinner.status, name: dinner.batch?.recipe.name ?? null } })),
  nextCook: { recipe: plan.nextRecipe && { recipeId: plan.nextRecipe.recipe.id, name: plan.nextRecipe.recipe.name, portions: plan.nextRecipe.portions }, ...(plan.cook ?? { cookOn: null }) },
});

const meal = z.enum(MEALS);
const batchId = z.string().describe('From list_batches');

export function addBatchTools(server: McpServer) {
  server.registerTool('list_batches', {
    title: 'List batches', annotations: READ,
    description: 'Lists cooked batches with portions left, and which of them lunch and dinner are using now and next. "leftovers" were added without a cook. Set includeFinished to see empty ones too.',
    inputSchema: z.strictObject({ includeFinished: z.boolean().default(false) }),
  }, ({ includeFinished }) => reply(async () => {
    const [plan, batches] = [await getMealPlan({ days: 1 }), await listBatches({ finished: includeFinished })];
    return { batches: batches.map(batchView), lunch: plannedView(plan.lunch), dinner: plannedView(plan.dinner), url: link('/batches') };
  }));

  server.registerTool('add_batch', {
    title: 'Add leftovers as a batch', annotations: ADD,
    description: 'Adds food that is already cooked, from a recipe and the portions left. It is not added to the cook log and does not move the rotation. For a fresh cook, use log_cook instead, which adds its own batch. Calling twice adds two batches, so check list_batches first. No meal uses it until you call set_meal_batch.',
    inputSchema: z.strictObject({ recipeId: z.string().describe('The recipe id'), portionsLeft: z.int().min(1).max(MAX_PORTIONS) }),
  }, (input) => reply(async () => ({ batch: batchView(await addLeftovers(input)), url: link('/batches') })));

  server.registerTool('set_meal_batch', {
    title: 'Set the batch for lunch or dinner', annotations: { ...CHANGE, idempotentHint: true },
    description: `Switches lunch or dinner to another batch from now on, or sets the batch it moves to when the current one runs out. Give either or both. null clears one. Lunch and dinner can use the same batch.
If today's meal is already marked, the switch starts tomorrow. To change one meal only, use mark_meal with swapped. Returns that meal's batches before and after.`,
    inputSchema: z.strictObject({ meal, currentBatchId: batchId.nullable().optional(), nextBatchId: batchId.nullable().optional() }),
  }, ({ meal: which, currentBatchId, nextBatchId }) => reply(async () => {
    const change = await setMealBatch({ meal: which, current: currentBatchId, next: nextBatchId });
    return { meal: which, ...both(change, ({ current, next }) => ({ current: batchView(current), next: batchView(next) })), url: link('/') };
  }));

  server.registerTool('mark_meal', {
    title: 'Mark a meal', annotations: { ...CHANGE, idempotentHint: true },
    description: `Says what happened at one lunch or dinner. Today unless a date is given. Use it to correct past days too.
- eaten: one portion of the planned batch, or of batchId.
- swapped: one portion of another batch, this meal only. Needs batchId.
- skipped: no portion used. Also works for a day to come.
- clear: takes the mark off.
Days that pass without a mark are "assumed" eaten as planned, so only call this when the user says so. Returns the meal before and after, with the portions left.`,
    inputSchema: z.strictObject({ meal, date: z.iso.date().optional().describe('Like 2026-12-28'), status: z.enum([...MARKS, 'clear']), batchId: batchId.optional() }),
  }, (input) => reply(async () => {
    const change = await markMeal(input);
    return { date: change.after.date, meal: change.after.meal, ...both(change, mealView), url: link(`/days/${change.after.date}`) };
  }));

  server.registerTool('correct_portions', {
    title: 'Correct the portions left', annotations: { ...CHANGE, idempotentHint: true },
    description: 'Sets how many portions of a batch are left now, when the count is wrong. 0 means it is finished. If a meal was recorded wrongly, use mark_meal instead, which puts the portion back itself. Returns the batch before and after.',
    inputSchema: z.strictObject({ batchId, portionsLeft: z.int().min(0).max(MAX_PORTIONS) }),
  }, (input) => reply(async () => ({ ...both(await correctPortions(input), batchView), url: link('/batches') })));
}
