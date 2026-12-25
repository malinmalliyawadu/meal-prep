import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, numeric, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { AISLES, COLOUR_KEYS, RATINGS, RECIPE_STATUSES, UNITS } from '../domain/constants';

const at = (name: string) => timestamp(name, { withTimezone: true });
const amount = (name: string) => numeric(name, { precision: 12, scale: 4, mode: 'number' });
const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

export const recipes = pgTable('recipes', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  sourceUrl: text('source_url'),
  /** Portions the ingredient quantities below make. */
  servings: integer('servings').notNull(),
  proteinPerPortion: amount('protein_per_portion'),
  tweaks: text('tweaks').notNull().default(''),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  colour: text('colour', { enum: COLOUR_KEYS }).notNull(),
  status: text('status', { enum: RECIPE_STATUSES }).notNull().default('active'),
  archivedAt: at('archived_at'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [
  check('recipes_servings_positive', sql`${t.servings} > 0`),
  check('recipes_protein_positive', sql`${t.proteinPerPortion} >= 0`),
  check('recipes_status_valid', sql`${t.status} in (${oneOf(RECIPE_STATUSES)})`),
]);

export const recipeSteps = pgTable('recipe_steps', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipeId: uuid('recipe_id').notNull().references(() => recipes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  text: text('text').notNull(),
}, (t) => [uniqueIndex('recipe_steps_order').on(t.recipeId, t.position)]);

/** One row per thing you buy. Its aisle and staple flag apply to every recipe. */
export const ingredients = pgTable('ingredients', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** Lower case and singular, so "Onions" and "onion" are the same thing. */
  matchKey: text('match_key').notNull().unique(),
  aliases: text('aliases').array().notNull().default(sql`'{}'::text[]`),
  aisle: text('aisle', { enum: AISLES }).notNull().default('other'),
  pantryStaple: boolean('pantry_staple').notNull().default(false),
}, (t) => [check('ingredients_aisle_valid', sql`${t.aisle} in (${oneOf(AISLES)})`)]);

export const recipeIngredients = pgTable('recipe_ingredients', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipeId: uuid('recipe_id').notNull().references(() => recipes.id, { onDelete: 'cascade' }),
  ingredientId: uuid('ingredient_id').notNull().references(() => ingredients.id, { onDelete: 'restrict' }),
  position: integer('position').notNull(),
  /** Empty means "to taste". */
  quantity: amount('quantity'),
  unit: text('unit', { enum: UNITS }),
  note: text('note').notNull().default(''),
  originalText: text('original_text'),
}, (t) => [
  uniqueIndex('recipe_ingredients_order').on(t.recipeId, t.position),
  index('recipe_ingredients_ingredient').on(t.ingredientId),
  check('recipe_ingredients_quantity_positive', sql`${t.quantity} > 0`),
  check('recipe_ingredients_unit_valid', sql`${t.unit} in (${oneOf(UNITS)})`),
]);

export const cookLogs = pgTable('cook_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipeId: uuid('recipe_id').notNull().references(() => recipes.id, { onDelete: 'restrict' }),
  /** Empty only when the exact day is not known; dateNote then says what is. */
  cookedOn: date('cooked_on', { mode: 'string' }),
  dateNote: text('date_note').notNull().default(''),
  rating: text('rating', { enum: RATINGS }),
  notes: text('notes').notNull().default(''),
  portions: integer('portions'),
  archivedAt: at('archived_at'),
  createdAt: at('created_at').notNull().defaultNow(),
}, (t) => [
  index('cook_logs_recipe').on(t.recipeId, t.cookedOn),
  check('cook_logs_rating_valid', sql`${t.rating} in (${oneOf(RATINGS)})`),
  check('cook_logs_portions_positive', sql`${t.portions} > 0`),
  check('cook_logs_dated', sql`${t.cookedOn} is not null or ${t.dateNote} <> ''`),
]);

export const rotationSlots = pgTable('rotation_slots', {
  id: uuid('id').primaryKey().defaultRandom(),
  position: integer('position').notNull(),
  recipeId: uuid('recipe_id').notNull().references(() => recipes.id, { onDelete: 'restrict' }),
  portions: integer('portions').notNull().default(4),
}, (t) => [index('rotation_slots_position').on(t.position), check('rotation_slots_portions_positive', sql`${t.portions} > 0`)]);

/** Single row: which slot falls on which week. Every other week is counted from here. */
export const rotationState = pgTable('rotation_state', {
  id: integer('id').primaryKey().default(1),
  anchorWeek: date('anchor_week', { mode: 'string' }).notNull(),
  anchorSlotId: uuid('anchor_slot_id').notNull().references(() => rotationSlots.id, { onDelete: 'restrict' }),
}, (t) => [
  check('rotation_state_single_row', sql`${t.id} = 1`),
  check('rotation_state_monday', sql`extract(isodow from ${t.anchorWeek}) = 1`),
]);

export const rotationOverrides = pgTable('rotation_overrides', {
  weekStart: date('week_start', { mode: 'string' }).primaryKey(),
  kind: text('kind', { enum: ['skip', 'swap'] }).notNull(),
  recipeId: uuid('recipe_id').references(() => recipes.id, { onDelete: 'restrict' }),
}, (t) => [
  check('rotation_overrides_monday', sql`extract(isodow from ${t.weekStart}) = 1`),
  check('rotation_overrides_shape', sql`(${t.kind} = 'skip' and ${t.recipeId} is null) or (${t.kind} = 'swap' and ${t.recipeId} is not null)`),
]);

export const shoppingLists = pgTable('shopping_lists', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  archivedAt: at('archived_at'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

export const shoppingListBatches = pgTable('shopping_list_batches', {
  id: uuid('id').primaryKey().defaultRandom(),
  listId: uuid('list_id').notNull().references(() => shoppingLists.id, { onDelete: 'cascade' }),
  recipeId: uuid('recipe_id').notNull().references(() => recipes.id, { onDelete: 'restrict' }),
  portions: integer('portions').notNull(),
}, (t) => [index('shopping_list_batches_list').on(t.listId), check('shopping_list_batches_portions_positive', sql`${t.portions} > 0`)]);

/** A copy taken when the list is made, so editing a recipe never changes a list mid-shop. */
export const shoppingListItems = pgTable('shopping_list_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  listId: uuid('list_id').notNull().references(() => shoppingLists.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  name: text('name').notNull(),
  quantity: amount('quantity'),
  unit: text('unit', { enum: UNITS }),
  aisle: text('aisle', { enum: AISLES }).notNull().default('other'),
  checkAtHome: boolean('check_at_home').notNull().default(false),
  tickedAt: at('ticked_at'),
  addedByHand: boolean('added_by_hand').notNull().default(false),
  archivedAt: at('archived_at'),
}, (t) => [index('shopping_list_items_list').on(t.listId, t.position)]);
