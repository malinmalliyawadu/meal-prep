/**
 * Everyday foods that could fill a gap. This list only says what is worth suggesting and how much of it.
 * The nutrients always come from the food itself in FOODfiles, by the id given here.
 */
export type FoodIdea =
  /** Goes into each portion of a recipe whose name or ingredients match "suits". */
  | { kind: 'add'; food: string; name: string; grams: number; suits: RegExp; has: RegExp }
  /** Replaces part of a food already in a recipe, weight for weight. "from" matches its FOODfiles name. */
  | { kind: 'swap'; food: string; name: string; from: RegExp; what: string; share: number }
  /** Eaten outside meal prep. */
  | { kind: 'eat'; food: string; name: string; grams: number };

/** How often an "eat" idea is assumed to be eaten. */
export const TIMES_A_WEEK = 3;

const STIR_FRY = /\b(?:soy sauce|noodles?|lo mein|chow mein|fried rice|stir[ -]fry|teriyaki)\b/i;
const TOMATO = /\b(?:tomato(?:es)?|bolognese|ragu|chilli con carne|passata)\b/i;
const MEXICAN = /\b(?:chipotle|tinga|taco|burrito|enchilada|black beans?|chilli con carne)\b/i;
const RICE_BOWL = /\b(?:halal cart|bowls?|tinga|shawarma|kebab|chicken and rice)\b/i;
const any = (...patterns: RegExp[]) => new RegExp(patterns.map((pattern) => pattern.source).join('|'), 'i');

export const FOOD_IDEAS: FoodIdea[] = [
  { kind: 'add', food: 'X1238', name: 'frozen spinach', grams: 60, suits: any(TOMATO, STIR_FRY, RICE_BOWL), has: /spinach/i },
  { kind: 'add', food: 'X1240', name: 'frozen kale', grams: 50, suits: TOMATO, has: /kale/i },
  { kind: 'add', food: 'X1248', name: 'shelled edamame', grams: 60, suits: STIR_FRY, has: /edamame/i },
  { kind: 'add', food: 'X1151', name: 'firm tofu', grams: 80, suits: STIR_FRY, has: /tofu/i },
  { kind: 'add', food: 'G1016', name: 'egg', grams: 50, suits: STIR_FRY, has: /\beggs?\b(?! noodle)/i },
  { kind: 'add', food: 'X1219', name: 'frozen broccoli', grams: 80, suits: any(STIR_FRY, RICE_BOWL), has: /broccoli/i },
  { kind: 'add', food: 'X1048', name: 'red capsicum', grams: 70, suits: any(STIR_FRY, TOMATO, MEXICAN, RICE_BOWL), has: /capsicum/i },
  { kind: 'add', food: 'X1134', name: 'frozen peas', grams: 60, suits: any(TOMATO, STIR_FRY), has: /\bpeas\b/i },
  { kind: 'add', food: 'X1187', name: 'button mushrooms', grams: 60, suits: any(TOMATO, STIR_FRY), has: /mushroom/i },
  { kind: 'add', food: 'X10044', name: 'drained canned lentils', grams: 60, suits: TOMATO, has: /lentil/i },
  { kind: 'add', food: 'X10046', name: 'drained canned black beans', grams: 70, suits: any(MEXICAN, RICE_BOWL), has: /black bean/i },
  { kind: 'add', food: 'F10024', name: 'plain Greek yoghurt', grams: 60, suits: any(MEXICAN, RICE_BOWL), has: /yoghurt|yogurt/i },
  { kind: 'add', food: 'Q1029', name: 'pumpkin seeds', grams: 15, suits: any(MEXICAN, RICE_BOWL), has: /pumpkin seed/i },
  { kind: 'swap', food: 'E1079', name: 'brown rice', from: /^Rice, white.*\braw\b/i, what: 'white rice', share: 1 },
  { kind: 'swap', food: 'E1080', name: 'cooked brown rice', from: /^Rice, white.*\b(?:cooked|boiled)\b/i, what: 'cooked white rice', share: 1 },
  { kind: 'swap', food: 'E1065', name: 'wholemeal pasta', from: /^Pasta, white wheat flour.*\bdry\b/i, what: 'white pasta', share: 1 },
  { kind: 'swap', food: 'X10044', name: 'drained canned lentils', from: /^(?:Beef|Lamb|Pork), mince.*\braw\b/i, what: 'the mince', share: 0.5 },
  { kind: 'swap', food: 'P10005', name: 'iodised salt', from: /^Salt, .*non-iodised/i, what: 'salt without iodine', share: 1 },
  { kind: 'swap', food: 'J1033', name: 'canola oil', from: /^Oil, (?:olive|rice bran)/i, what: 'the oil', share: 1 },
  { kind: 'eat', food: 'K1024', name: 'canned salmon', grams: 100 },
  { kind: 'eat', food: 'K1032', name: 'canned sardines', grams: 100 },
  { kind: 'eat', food: 'T1026', name: 'cooked mussels', grams: 100 },
  { kind: 'eat', food: 'G1021', name: 'boiled egg', grams: 100 },
  { kind: 'eat', food: 'F1114', name: 'trim milk', grams: 250 },
  { kind: 'eat', food: 'F10024', name: 'plain Greek yoghurt', grams: 150 },
  { kind: 'eat', food: 'F1014', name: 'cheddar', grams: 30 },
  { kind: 'eat', food: 'Q1025', name: 'almonds', grams: 30 },
  { kind: 'eat', food: 'Q1024', name: 'walnuts', grams: 30 },
  { kind: 'eat', food: 'Q10005', name: 'Brazil nuts', grams: 10 },
  { kind: 'eat', food: 'Q1028', name: 'sunflower seeds', grams: 30 },
  { kind: 'eat', food: 'Q1026', name: 'chia seeds', grams: 15 },
  { kind: 'eat', food: 'Q1027', name: 'linseed', grams: 15 },
  { kind: 'eat', food: 'E1075', name: 'rolled oats', grams: 40 },
  { kind: 'eat', food: 'L1268', name: 'gold kiwifruit', grams: 100 },
  { kind: 'eat', food: 'L1182', name: 'orange', grams: 130 },
  { kind: 'eat', food: 'X1114', name: 'carrot', grams: 80 },
  { kind: 'eat', food: 'X1013', name: 'toasted nori', grams: 3 },
];
/**
 * Beans, spinach, nuts, seeds and grains hold calcium that the body absorbs poorly (about 10% from spinach), so they are not suggested for it.
 * https://www.eatforhealth.gov.au/nutrient-reference-values/nutrients/calcium
 */
export const POOR_CALCIUM = new Set(['X1238', 'X1248', 'X10044', 'X10046', 'Q1029', 'Q1025', 'Q1024', 'Q10005', 'Q1028', 'Q1026', 'Q1027', 'E1075', 'E1079', 'E1080', 'E1065']);
/** Smaller changes than this are not worth a suggestion. Percent of the target. */
export const WORTH_IT = 3;

export type Idea = { kind: FoodIdea['kind']; name: string; source: string; sourceFoodId: string; recipes: string[]; grams: number | null; share: number; what: string; amount: number; percent: number };

/** Up to three, with one that fits a recipe first where there is one. */
export function pickIdeas(ideas: Idea[]): Idea[] {
  const best = ideas.filter(({ percent }) => percent >= WORTH_IT).sort((a, b) => b.percent - a.percent);
  const picked: Idea[] = [];
  const take = (idea: Idea | undefined) => { if (idea && picked.length < 3 && !picked.some(({ sourceFoodId }) => sourceFoodId === idea.sourceFoodId)) picked.push(idea); };
  take(best.find(({ kind }) => kind !== 'eat'));
  take(best.find(({ kind }) => kind === 'eat'));
  for (const idea of best) take(idea);
  return picked;
}
