import type { FoodSource } from './nutrients';

/** How an ingredient is cooked. It changes how much of each vitamin and mineral is left. */
export const COOKING_METHODS = ['raw', 'simmered', 'boiled', 'steamed', 'fried', 'baked'] as const;
export type CookingMethod = (typeof COOKING_METHODS)[number];
export const COOKING_LABELS: Record<CookingMethod, string> = {
  raw: 'Not cooked', simmered: 'Simmered in the dish', boiled: 'Boiled and drained', steamed: 'Steamed', fried: 'Fried', baked: 'Baked or roasted',
};

/** A row in the source's list of cooking losses. */
export type LossKey = { classification: string; method: string };
export type Cooking = {
  method: CookingMethod;
  /** True when nobody chose the method, so it is our guess. */
  assumed: boolean;
  /** Empty when nothing is taken off. */
  loss: LossKey | null;
  from: string;
};

type Cooked = Exclude<CookingMethod, 'raw'>;
type Kind = { usual: CookingMethod; losses: Record<Cooked, [string, string]> };
const all = (classification: string, method: string, other: Partial<Record<Cooked, [string, string]>> = {}): Kind['losses'] => {
  const same: [string, string] = [classification, method];
  return { simmered: same, boiled: same, steamed: same, fried: same, baked: same, ...other };
};
const WITH_JUICES: [string, string] = ['BEEF,GROUND', 'BRWN,SIMMER,W DRIPPINGS'];
const GREENS_IN_DISH: [string, string] = ['VEGETABLE,GREENS', 'BOILED,WATER USED'];

/**
 * Which FOODfiles factors each kind of food uses, following the pairs in FOODfiles' own recipes (INGREDIENT.FT).
 * Where FOODfiles has no factor for a kind of food cooked that way, the nearest one it does have is used.
 */
export const COOKING_KINDS = {
  red_meat: { usual: 'simmered', losses: all('BEEF', 'ROAST,SIMMERED,W/O DRIPPINGS', { simmered: WITH_JUICES, fried: ['BEEF', 'FRIED'] }) },
  mince: { usual: 'simmered', losses: all('BEEF,GROUND', 'BRWN,SIMMER,W/O DRIPPING', { simmered: WITH_JUICES, fried: ['BEEF', 'FRIED'] }) },
  chicken: { usual: 'simmered', losses: all('CHICKEN', 'ROASTED', { simmered: ['CHICKEN', 'BROWN,SIMMER,W DRIPPINGS'], boiled: ['CHICKEN', 'SIMMERED,W/O DRIPPINGS'], steamed: ['CHICKEN', 'SIMMERED,W/O DRIPPINGS'] }) },
  pork: { usual: 'simmered', losses: all('PORK,FRESH', 'FRESH,BROILED', { simmered: WITH_JUICES }) },
  bacon: { usual: 'fried', losses: all('PORK,CURED, SLICE', 'SIMMERED,W/O DRIP', { fried: ['BACON', 'FRIED'], baked: ['BACON', 'BROILED'] }) },
  sausage: { usual: 'fried', losses: all('SAUSAGE,RAW', 'CKD,W/O DRIP', { baked: ['SAUSAGE,RAW', 'BROILED'] }) },
  liver: { usual: 'fried', losses: all('LIVER', 'FRIED') },
  lean_fish: { usual: 'baked', losses: all('FINFISH, <5%FAT', 'SIMMERED,W/O DRIPPING', { fried: ['FINFISH, <5%FAT', 'FRIED,W/OCOATING'], baked: ['FINFISH, <5%FAT', 'BAKED,W/O DRIPPINGS'] }) },
  oily_fish: { usual: 'baked', losses: all('FINFISH, >5%FAT', 'SIMMERED,W/O DRIP', { fried: ['FINFISH, >5%FAT', 'FRIED,W/OCOATING'], baked: ['FINFISH, >5%FAT', 'BAKED,W DRIPPINGS'] }) },
  shellfish: { usual: 'simmered', losses: all('SHELLFISH, W/OSHELL', 'SIMMERED,W/O DRIP') },
  eggs: { usual: 'boiled', losses: all('EGGS', 'POACHED', { boiled: ['EGGS', 'HARD COOKED'], fried: ['EGGS', 'FRIED,SCRAMBLED'], baked: ['EGGS', 'BAKED'] }) },
  cheese: { usual: 'raw', losses: all('CHEESE', 'COOKED W/LIQUID', { baked: ['CHEESE', 'BROILED'] }) },
  milk: { usual: 'raw', losses: all('MILK', 'HEATED APPROX 10MIN', { baked: ['MILK', 'HEATED APPROX 30MIN'] }) },
  pasta: { usual: 'boiled', losses: all('PASTA', 'BOILED,NOT DRAINED', { boiled: ['PASTA', 'BOILED,DRAINED'], baked: ['PASTA', 'BAKED'] }) },
  couscous: { usual: 'simmered', losses: all('PASTA', 'BOILED,NOT DRAINED', { boiled: ['PASTA', 'BOILED,DRAINED'] }) },
  rice: { usual: 'simmered', losses: all('RICE', 'WHITE/BROWN,COOKED,WATER USED') },
  grain: { usual: 'simmered', losses: all('CEREAL', 'REG/QUICK,COOKED') },
  flour: { usual: 'simmered', losses: all('FLOUR/MEAL', 'STEAMED', { fried: ['FLOUR/MEAL', 'SAUTEED'], baked: ['FLOUR/MEAL', 'BAKED'] }) },
  bread: { usual: 'raw', losses: all('FLOUR/MEAL', 'TOASTED') },
  dried_pulse: { usual: 'simmered', losses: all('LEGUMES, CKD 15/20MIN', 'CKD 15/20MIN,BLD,WATER USED', { boiled: ['LEGUMES, CKD 15/20MIN', 'CKD 15/20MIN,BOILED,DRAINED'], fried: ['LEGUMES, CKD 15/20MIN', 'CKD 15/20MIN,BLD,DRND,FRIED'] }) },
  canned_pulse: { usual: 'simmered', losses: all('LEGUMES', 'REHEATED') },
  tomato: { usual: 'simmered', losses: all('TOMATOES', 'BOILED/BAKED') },
  potato: { usual: 'baked', losses: all('POTATOES', 'BOILED(PARED)DRAIN', { simmered: ['VEGETABLE,ROOTS', 'BOILED,WATER USED'], fried: ['POTATOES', 'FRIED'], baked: ['POTATOES', 'BAKED IN SKIN'] }) },
  kumara: { usual: 'baked', losses: all('SWEETPOTATOES', 'BOILED (PARED)DRAINED', { simmered: ['VEGETABLE,ROOTS', 'BOILED,WATER USED'], fried: ['VEGETABLE,ROOTS', 'SAUTEED'], baked: ['SWEETPOTATOES', 'CKD FROM FRN,BAKED'] }) },
  root_veg: { usual: 'simmered', losses: all('VEGETABLE,ROOTS', 'BOILED,WATER USED', { boiled: ['VEGETABLE,ROOTS', 'BLD,DRAIND,WTR COVER'], steamed: ['VEGETABLE,ROOTS', 'STEAMED'], fried: ['VEGETABLE,ROOTS', 'STIR FRY'], baked: ['VEGETABLE,ROOTS', 'BAKED'] }) },
  greens: { usual: 'simmered', losses: all(...GREENS_IN_DISH, { boiled: ['VEGETABLE,GREENS', 'BOILD,LITTLE WATER DRAIN'], fried: ['VEGETABLE,GREENS', 'STIR FRY'], baked: ['VEGETABLE,GREENS', 'BAKED'] }) },
  other_veg: { usual: 'simmered', losses: all('VEGETABLE,OTHER', 'BLD,WATER USED', { boiled: ['VEGETABLE,OTHER', 'BLD,WATER COVER,DRAINED'], steamed: ['VEGETABLE,OTHER', 'STEAMED'], fried: ['VEGETABLE,OTHER', 'STIR FRY'], baked: ['VEGETABLE,OTHER', 'BAKED'] }) },
  salad: { usual: 'raw', losses: all(...GREENS_IN_DISH, { fried: ['VEGETABLE,GREENS', 'STIR FRY'], baked: ['VEGETABLE,GREENS', 'BAKED'] }) },
  citrus: { usual: 'raw', losses: all('FRUITS', 'CITRUS,CKD') },
  fruit: { usual: 'raw', losses: all('FRUITS,FRESH(NOT CITRUS)', 'STEWED', { baked: ['FRUITS,FRESH(NOT CITRUS)', 'BAKED'] }) },
  dried_fruit: { usual: 'raw', losses: all('FRUITS (DRIED)', 'STEWED', { baked: ['FRUITS (DRIED)', 'BAKED'] }) },
  nuts: { usual: 'raw', losses: all('NUTS', 'ROASTED') },
} as const satisfies Record<string, Kind>;
export type CookingKind = keyof typeof COOKING_KINDS;

type CookedFood = { source: FoodSource; name: string; foodGroup: string };
const ALREADY_COOKED = /\b(?:cooked|boiled|roasted|roast|baked|fried|steamed|simmered|grilled|stewed|braised|microwaved|toasted|smoked|poached|scrambled|ready to eat)\b/i;
const NOT_COOKED = /\b(?:raw|uncooked|unroasted)\b/i;
/** Oily fish by name. Everything else counts as under 5% fat. */
const OILY = /salmon|mackerel|eel|sardine|herring|trout|kahawai|warehou|trevally/i;

/** The kind of food, for cooking losses. Empty when FOODfiles has no losses for it, such as oils and spices. */
export function cookingKind({ name, foodGroup }: Pick<CookedFood, 'name' | 'foodGroup'>): CookingKind | null {
  const is = (pattern: RegExp) => pattern.test(name);
  switch (foodGroup) {
    case 'Meat': case 'Meat products':
      if (is(/\b(?:liver|kidney|offal|heart)\b/i)) return 'liver';
      if (is(/\bcanned\b/i)) return null;
      if (is(/\bham\b/i) && !is(/\braw\b/i)) return null; // sliced ham is sold cooked
      if (is(/\b(?:bacon|ham)\b/i)) return 'bacon';
      if (is(/^sausage/i)) return 'sausage';
      if (is(/\b(?:chicken|turkey|duck)\b/i)) return 'chicken';
      if (is(/\b(?:mince|patty)\b/i)) return 'mince';
      return is(/^pork/i) ? 'pork' : is(/^(?:beef|lamb|sheep|mutton|venison|goat|veal|ox|rabbit)/i) ? 'red_meat' : null;
    case 'Fish': return is(/canned/i) ? null : is(OILY) ? 'oily_fish' : 'lean_fish';
    case 'Shellfish': return is(/canned/i) ? null : 'shellfish';
    case 'Eggs': return is(/^egg/i) ? 'eggs' : null;
    case 'Dairy': return is(/^cheese/i) ? 'cheese' : is(/^(?:milk|cream)\b/i) ? 'milk' : null;
    case 'Bakery': return is(/^(?:bread|wrap|bagel|muffin split|crumpet|croissant)/i) ? 'bread' : null;
    case 'Cereals':
      if (is(/\bcanned\b/i)) return null;
      if (is(/^bean/i)) return 'dried_pulse';
      if (is(/^couscous/i)) return 'couscous';
      if (is(/^(?:pasta|noodle)/i)) return 'pasta';
      return is(/^rice/i) ? 'rice' : is(/^(?:flour|semolina|custard)/i) ? 'flour' : is(/^(?:barley|bulgur|oat|quinoa|wheat|rye|maize)/i) ? 'grain' : null;
    case 'Breakfast cereals': return is(/^oat/i) ? 'grain' : null;
    case 'Fruit':
      if (is(/^rhubarb/i)) return 'other_veg';
      if (is(/canned/i)) return null;
      return is(/^(?:juice, )?(?:lemon|lime|orange|mandarin|grapefruit)/i) ? 'citrus' : is(/\b(?:dried|raisin|sultana|currant)/i) ? 'dried_fruit' : is(/juice/i) ? null : 'fruit';
    case 'Nuts and seeds': return is(/^nut\b/i) ? 'nuts' : null;
    case 'Salt, stock, herbs and spices': return is(/^herb\b.*\b(?:raw|fresh)\b/i) ? 'salad' : null;
    case 'Vegetables and pulses':
      if (is(/\btomato/i)) return 'tomato';
      if (is(/^(?:potato|yam)/i)) return 'potato';
      if (is(/^kumara/i)) return 'kumara';
      if (is(/^(?:lentil|chickpea|black gram|tofu)|\b(?:seed vegetable|split)\b.*\b(?:dry|dried|raw|canned)\b|^bean.*\b(?:canned|dry|dried)\b/i) && !is(/^corn|frozen|sprout|with pod/i)) return is(/canned|brine/i) ? 'canned_pulse' : 'dried_pulse';
      if (is(/canned/i)) return null;
      if (is(/^(?:lettuce|cucumber|rocket|radish|salad|sprouts?|spring onion|parsley|chives|garden cress|mustard and cress|watercress|snow pea shoot)|baby leaf/i)) return 'salad';
      if (is(/^(?:spinach|silverbeet|kale|puwha|chicory|endive|cabbage, (?:red|savoy)|bok|pak)/i)) return 'greens';
      return is(/^(?:onion|garlic|ginger|horseradish)|root vegetable/i) ? 'root_veg' : 'other_veg';
    default: return null;
  }
}

const SERVED_RAW = /\b(?:to serve|for serving|garnish|to top|topping|uncooked|not cooked)\b/i;

/** How an ingredient is cooked and which loss applies. An empty choice means the usual way for that food. */
export function cookingOf(food: CookedFood, chosen: CookingMethod | null, words = ''): Cooking {
  if (ALREADY_COOKED.test(food.name) && !NOT_COOKED.test(food.name)) return { method: chosen ?? 'simmered', assumed: false, loss: null, from: 'Already cooked, so nothing more is taken off' };
  const key = food.source === 'nzfcd' ? cookingKind(food) : null;
  if (!key) return { method: chosen ?? 'raw', assumed: false, loss: null, from: 'No cooking loss is published for this food' };
  const kind: Kind = COOKING_KINDS[key];
  const method = chosen ?? (SERVED_RAW.test(words) ? 'raw' : kind.usual);
  if (method === 'raw') return { method, assumed: chosen === null, loss: null, from: 'Not cooked, so nothing is taken off' };
  const [classification, how] = kind.losses[method];
  return { method, assumed: chosen === null, loss: { classification, method: how }, from: `FOODfiles cooking loss "${classification}, ${how}"` };
}
