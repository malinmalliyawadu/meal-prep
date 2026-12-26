import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { AISLES, COLOUR_KEYS, RATINGS, RECIPE_STATUSES, UNITS } from '../domain/constants';
import { COOKING_METHODS } from '../domain/cooking';
import { MARKS, MEALS } from '../domain/meals';
import { WEIGHED_AS, WEIGHT_UNITS } from '../domain/food-weight';
import { FOOD_SOURCE_KEYS, NUTRIENT_KEYS, VALUE_KINDS } from '../domain/nutrients';
import { NUTRITION_KEYS } from '../domain/nutrition';
import { DOSE_FORM_KEYS, DOSE_UNITS, SUPPLEMENT_NUTRIENTS } from '../domain/supplements';
import { LIMIT_COVERS, LIMIT_KINDS, SEXES, TARGET_KINDS } from '../domain/targets';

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
  /** Optional lines count towards nutrition only when switched on. */
  optional: boolean('optional').notNull().default(false),
  includeOptional: boolean('include_optional').notNull().default(false),
  /** Percent that ends up on the plate. Less than 100 for a marinade you throw out. */
  shareEaten: amount('share_eaten').notNull().default(100),
  /** Decides how much of each vitamin and mineral is left. Empty means the usual way for that food. */
  cookingMethod: text('cooking_method', { enum: COOKING_METHODS }),
}, (t) => [
  uniqueIndex('recipe_ingredients_order').on(t.recipeId, t.position),
  index('recipe_ingredients_ingredient').on(t.ingredientId),
  check('recipe_ingredients_quantity_positive', sql`${t.quantity} > 0`),
  check('recipe_ingredients_cooking_valid', sql`${t.cookingMethod} in (${oneOf(COOKING_METHODS)})`),
  check('recipe_ingredients_share_valid', sql`${t.shareEaten} between 0 and 100`),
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

/** What to cook next, in order. Cooking a recipe moves it to the back. */
export const rotationSlots = pgTable('rotation_slots', {
  id: uuid('id').primaryKey().defaultRandom(),
  position: integer('position').notNull(),
  recipeId: uuid('recipe_id').notNull().references(() => recipes.id, { onDelete: 'restrict' }),
  portions: integer('portions').notNull().default(4),
}, (t) => [index('rotation_slots_position').on(t.position), check('rotation_slots_portions_positive', sql`${t.portions} > 0`)]);

/** Cooked food to eat. Portions left are worked out: made, plus your correction, minus the meals recorded from it. */
export const batches = pgTable('batches', {
  id: uuid('id').primaryKey().defaultRandom(),
  recipeId: uuid('recipe_id').notNull().references(() => recipes.id, { onDelete: 'restrict' }),
  /** Empty for leftovers. One cook is one batch, so this is unique. */
  cookLogId: uuid('cook_log_id').unique().references(() => cookLogs.id, { onDelete: 'restrict' }),
  portionsMade: integer('portions_made').notNull(),
  correction: integer('correction').notNull().default(0),
  createdAt: at('created_at').notNull().defaultNow(),
}, (t) => [index('batches_recipe').on(t.recipeId), check('batches_portions_positive', sql`${t.portionsMade} > 0`)]);

/** One row each for lunch and dinner, as things stood at the end of "settled_to". Later days are worked out from here. */
export const mealPlans = pgTable('meal_plans', {
  meal: text('meal', { enum: MEALS }).primaryKey(),
  currentBatchId: uuid('current_batch_id').references(() => batches.id, { onDelete: 'restrict' }),
  nextBatchId: uuid('next_batch_id').references(() => batches.id, { onDelete: 'restrict' }),
  settledTo: date('settled_to', { mode: 'string' }).notNull(),
}, (t) => [
  check('meal_plans_meal_valid', sql`${t.meal} in (${oneOf(MEALS)})`),
  check('meal_plans_different', sql`${t.currentBatchId} <> ${t.nextBatchId}`),
]);

/** What happened at a meal. A day with no row is either still to come or not known. */
export const mealRecords = pgTable('meal_records', {
  date: date('date', { mode: 'string' }).notNull(),
  meal: text('meal', { enum: MEALS }).notNull(),
  status: text('status', { enum: MARKS }).notNull(),
  batchId: uuid('batch_id').references(() => batches.id, { onDelete: 'restrict' }),
  /** Counted as eaten because the day passed, not because you said so. */
  assumed: boolean('assumed').notNull().default(false),
}, (t) => [
  primaryKey({ columns: [t.date, t.meal] }), index('meal_records_batch').on(t.batchId),
  check('meal_records_meal_valid', sql`${t.meal} in (${oneOf(MEALS)})`),
  check('meal_records_status_valid', sql`${t.status} in (${oneOf(MARKS)})`),
  check('meal_records_batch_given', sql`(${t.status} = 'skipped') = (${t.batchId} is null)`),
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

/** Where food values come from. Everything below here is copied from these files unaltered and only replaced by an import. */
export const foodSources = pgTable('food_sources', {
  key: text('key', { enum: FOOD_SOURCE_KEYS }).primaryKey(),
  release: text('release').notNull(),
  importedAt: at('imported_at').notNull().defaultNow(),
}, (t) => [check('food_sources_key_valid', sql`${t.key} in (${oneOf(FOOD_SOURCE_KEYS)})`)]);

/** Keeps its id when a newer release is imported, so ingredients stay matched to it. */
export const foods = pgTable('foods', {
  id: uuid('id').primaryKey().defaultRandom(),
  source: text('source', { enum: FOOD_SOURCE_KEYS }).notNull().references(() => foodSources.key, { onDelete: 'restrict' }),
  /** The source's own id, such as X260. */
  sourceFoodId: text('source_food_id').notNull(),
  /** The last release that included this food. */
  release: text('release').notNull(),
  name: text('name').notNull(),
  otherNames: text('other_names').notNull().default(''),
  foodGroup: text('food_group').notNull(),
  /** How much of the food as bought is eaten. Empty when the source does not say. */
  ediblePercent: numeric('edible_percent', { mode: 'number' }),
  /** Lower case names without accents. Only used to search. */
  searchText: text('search_text').notNull(),
  /** Set when the newest release leaves it out. */
  retiredAt: at('retired_at'),
}, (t) => [
  uniqueIndex('foods_source_id').on(t.source, t.sourceFoodId),
  check('foods_edible_valid', sql`${t.ediblePercent} between 0 and 100`),
]);

/** Per 100 g of edible portion. No row means the source has no value, which is not zero. */
export const foodNutrients = pgTable('food_nutrients', {
  foodId: uuid('food_id').notNull().references(() => foods.id, { onDelete: 'cascade' }),
  nutrient: text('nutrient', { enum: NUTRIENT_KEYS }).notNull(),
  amount: numeric('amount', { mode: 'number' }).notNull(),
  unit: text('unit').notNull(),
  kind: text('kind', { enum: VALUE_KINDS }).notNull(),
  /** The source's own codes for where the value came from. */
  sourceCode: text('source_code').notNull().default(''),
}, (t) => [
  primaryKey({ columns: [t.foodId, t.nutrient] }),
  check('food_nutrients_amount_valid', sql`${t.amount} >= 0`),
  check('food_nutrients_kind_valid', sql`${t.kind} in (${oneOf(VALUE_KINDS)})`),
]);

/** Weights of common measures, such as "1 clove" or "1 cup (250 mL) chopped". Of the edible portion. */
export const foodMeasures = pgTable('food_measures', {
  foodId: uuid('food_id').notNull().references(() => foods.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  label: text('label').notNull(),
  grams: numeric('grams', { mode: 'number' }),
  /** Grams per millilitre. */
  density: numeric('density', { mode: 'number' }),
}, (t) => [primaryKey({ columns: [t.foodId, t.position] })]);

/** The share of a nutrient left after cooking, by kind of food and cooking method. 1 means none is lost. */
export const retentionFactors = pgTable('retention_factors', {
  source: text('source', { enum: FOOD_SOURCE_KEYS }).notNull().references(() => foodSources.key, { onDelete: 'cascade' }),
  classification: text('classification').notNull(),
  method: text('method').notNull(),
  /** The source's component id, such as VITC. */
  component: text('component').notNull(),
  factor: numeric('factor', { mode: 'number' }).notNull(),
}, (t) => [primaryKey({ columns: [t.source, t.classification, t.method, t.component] }), check('retention_factors_valid', sql`${t.factor} >= 0`)]);

/** The database food you confirmed for an ingredient. No row means nobody has checked it yet. */
export const ingredientFoods = pgTable('ingredient_foods', {
  ingredientId: uuid('ingredient_id').notNull().references(() => ingredients.id, { onDelete: 'cascade' }),
  /** "2 cans of tomatoes" and "2 tomatoes" are one ingredient but two foods. */
  canned: boolean('canned').notNull().default(false),
  /** Empty means it is left out of nutrition, like water or baking paper. */
  foodId: uuid('food_id').references(() => foods.id, { onDelete: 'restrict' }),
  /** Fills in vitamin K, and weights such as "1 medium", that the first food lacks. */
  usdaFoodId: uuid('usda_food_id').references(() => foods.id, { onDelete: 'restrict' }),
  weighedAs: text('weighed_as', { enum: WEIGHED_AS }).notNull().default('ready'),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.ingredientId, t.canned] }),
  check('ingredient_foods_weighed_valid', sql`${t.weighedAs} in (${oneOf(WEIGHED_AS)})`),
]);

/** Your own weights. They are used before the ones in the food databases. */
export const ingredientWeights = pgTable('ingredient_weights', {
  ingredientId: uuid('ingredient_id').notNull().references(() => ingredients.id, { onDelete: 'cascade' }),
  /** Grams of one of this. "each" is a plain count. */
  unit: text('unit', { enum: WEIGHT_UNITS }).notNull(),
  grams: amount('grams').notNull(),
  guess: boolean('guess').notNull().default(false),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.ingredientId, t.unit] }),
  check('ingredient_weights_grams_positive', sql`${t.grams} > 0`),
  check('ingredient_weights_unit_valid', sql`${t.unit} in (${oneOf(WEIGHT_UNITS)})`),
]);

/**
 * Official daily targets for adults in Australia and New Zealand. Filled in by a migration, copied from the page in "source_url".
 * To change one, check that page and write a new migration.
 */
export const nutrientTargets = pgTable('nutrient_targets', {
  nutrient: text('nutrient', { enum: NUTRITION_KEYS }).notNull(),
  sex: text('sex', { enum: SEXES }).notNull(),
  ageFrom: integer('age_from').notNull(),
  /** Up to, not including, this age. Empty means no end. */
  ageTo: integer('age_to'),
  unit: text('unit').notNull(),
  /** Recommended or adequate intake a day. */
  amount: numeric('amount', { mode: 'number' }).notNull(),
  kind: text('kind', { enum: TARGET_KINDS }).notNull(),
  /** Enough for half of people. Empty when the source gives an adequate intake instead. */
  ear: numeric('ear', { mode: 'number' }),
  /** Empty when the source sets no limit. */
  limit: numeric('limit_amount', { mode: 'number' }),
  limitKind: text('limit_kind', { enum: LIMIT_KINDS }),
  /** What the limit counts. Some leave out what is naturally in food. */
  limitCovers: text('limit_covers', { enum: LIMIT_COVERS }),
  sourceUrl: text('source_url').notNull(),
  checkedOn: date('checked_on', { mode: 'string' }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.nutrient, t.sex, t.ageFrom] }),
  check('nutrient_targets_sex_valid', sql`${t.sex} in (${oneOf(SEXES)})`),
  check('nutrient_targets_kind_valid', sql`${t.kind} in (${oneOf(TARGET_KINDS)}) and (${t.kind} = 'rdi') = (${t.ear} is not null)`),
  check('nutrient_targets_ages_valid', sql`${t.ageTo} > ${t.ageFrom}`),
  check('nutrient_targets_amounts_valid', sql`${t.amount} > 0 and ${t.ear} > 0 and ${t.ear} <= ${t.amount}`),
  check('nutrient_targets_limit_valid', sql`${t.limit} > 0 and ${t.limitKind} in (${oneOf(LIMIT_KINDS)}) and ${t.limitCovers} in (${oneOf(LIMIT_COVERS)})`),
  check('nutrient_targets_limit_whole', sql`num_nonnulls(${t.limit}, ${t.limitKind}, ${t.limitCovers}) in (0, 3)`),
]);

/** Single row: what picks your targets, and how your meals are compared with them. */
export const nutritionProfile = pgTable('nutrition_profile', {
  id: integer('id').primaryKey().default(1),
  dateOfBirth: date('date_of_birth', { mode: 'string' }).notNull(),
  sex: text('sex', { enum: SEXES }).notNull(),
  /** Your own protein target in grams a day, used in place of the official one. */
  proteinTarget: amount('protein_target'),
  /** Percent of the day that one meal should cover. */
  mealShare: amount('meal_share').notNull().default(33),
  /** Your regular foods and supplements are most of what you eat. Until then, nothing is called likely low. */
  coversMost: boolean('covers_most').notNull().default(false),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [
  check('nutrition_profile_single_row', sql`${t.id} = 1`),
  check('nutrition_profile_sex_valid', sql`${t.sex} in (${oneOf(SEXES)})`),
  check('nutrition_profile_protein_positive', sql`${t.proteinTarget} > 0`),
  check('nutrition_profile_share_valid', sql`${t.mealShare} > 0 and ${t.mealShare} <= 100`),
]);

/** Food you eat most weeks besides your meal prep. */
export const regularFoods = pgTable('regular_foods', {
  id: uuid('id').primaryKey().defaultRandom(),
  foodId: uuid('food_id').notNull().references(() => foods.id, { onDelete: 'restrict' }),
  /** Fills in vitamin K, and lends its measures. */
  usdaFoodId: uuid('usda_food_id').references(() => foods.id, { onDelete: 'restrict' }),
  quantity: amount('quantity').notNull(),
  /** The database's name for the measure, such as "1 slice". Empty means grams. */
  measure: text('measure'),
  /** Grams in one measure, copied when you choose it. */
  measureGrams: numeric('measure_grams', { mode: 'number' }).notNull().default(1),
  /** Where that weight came from, such as "FOODfiles A1". */
  measureFrom: text('measure_from').notNull().default(''),
  guess: boolean('guess').notNull().default(false),
  timesPerWeek: amount('times_per_week').notNull(),
  archivedAt: at('archived_at'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [check('regular_foods_amounts_positive', sql`${t.quantity} > 0 and ${t.measureGrams} > 0 and ${t.timesPerWeek} > 0`)]);

export const supplements = pgTable('supplements', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  timesPerWeek: amount('times_per_week').notNull(),
  archivedAt: at('archived_at'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [check('supplements_times_positive', sql`${t.timesPerWeek} > 0`)]);

/** As written on the label, for what you take each time. */
export const supplementNutrients = pgTable('supplement_nutrients', {
  supplementId: uuid('supplement_id').notNull().references(() => supplements.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  nutrient: text('nutrient', { enum: SUPPLEMENT_NUTRIENTS }).notNull(),
  amount: numeric('amount', { mode: 'number' }).notNull(),
  unit: text('unit', { enum: DOSE_UNITS }).notNull(),
  /** Empty when it makes no difference, or the label does not say. */
  form: text('form', { enum: DOSE_FORM_KEYS }),
}, (t) => [
  primaryKey({ columns: [t.supplementId, t.position] }),
  check('supplement_nutrients_amount_positive', sql`${t.amount} > 0`),
  check('supplement_nutrients_nutrient_valid', sql`${t.nutrient} in (${oneOf(SUPPLEMENT_NUTRIENTS)})`),
  check('supplement_nutrients_unit_valid', sql`${t.unit} in (${oneOf(DOSE_UNITS)})`),
  check('supplement_nutrients_form_valid', sql`${t.form} in (${oneOf(DOSE_FORM_KEYS)})`),
]);
