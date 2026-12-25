import { matchKey, toNzName } from './ingredient-names';
import type { FoodSource } from './nutrients';

export type Candidate = { id: string; name: string; otherNames: string; foodGroup: string };
export const CONFIDENCES = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCES)[number];
export type Suggestion<T extends Candidate = Candidate> = { food: T; confidence: Confidence; score: number };

export const plainText = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** One spelling for words the databases and recipes write differently. */
const SAME: Record<string, string> = { dried: 'dry', leaf: 'leave', yogurt: 'yoghurt', uncooked: 'raw', chili: 'chilli' };
export const wordsOf = (text: string) => plainText(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(matchKey).map((word) => SAME[word] ?? word);

/**
 * How recipes say it, and how each database does. Wording only: it never carries a nutrient value. First match wins.
 * "about" marks a stand-in for something the database does not have, so it is never shown as a sure match.
 */
type Rewording = [pattern: RegExp, words: string, about?: 'about'];
const NZ: Rewording[] = [
  [/^(?:cooked|day[ -]old|leftover)\b.*\bbrown rice$|\bbrown rice\b.*\bcooked\b/, 'rice brown cooked'], [/^(?:cooked|day[ -]old|leftover)\b.*\brice$|\brice\b.*\bcooked\b/, 'rice white cooked unsalted'],
  [/\bbrown\b.*\brice$/, 'rice brown regular raw'], [/^(?:(?:long|medium|short)[ -]grain |white |jasmine |basmati |sushi |arborio |uncooked )*rice$/, 'rice white regular raw'],
  [/^(?:plain|standard|white)? ?flour$/, 'flour wheat white standard plain'], [/^(?:high grade|bread|strong) flour$/, 'flour wheat white high grade'], [/^self[ -]rais(?:ing|ed) flour$/, 'flour wheat self raising'], [/^wholemeal flour$/, 'flour wheat wholemeal'],
  [/^cornflour$/, 'flour corn'], [/^panko(?: breadcrumbs?| crumbs?)?$|^(?:dried )?breadcrumbs?$/, 'bread crumbs panko'],
  [/^(?:wholemeal|whole wheat|whole grain) (?:flour )?(?:tortillas?|wraps?)$/, 'wrap wholemeal purchased'], [/^corn tortillas?$/, 'wrap flat bread white purchased', 'about'], [/^(?:(?:soft|flour|white|large|small|mini) )*(?:tortillas?|wraps?)$/, 'wrap flat bread white purchased'],
  [/^(?:canned |tinned )?(?:crushed|chopped|diced|whole peeled|peeled|plum)(?: canned)? tomato(?:es)?$|^(?:canned|tinned) tomato(?:es)?$/, 'tomato juice plain canned undrained salt added'],
  [/^(?:tomato )?passata$|^tomato puree$/, 'tomato puree canned'], [/^(?:cherry|grape) tomato(?:es)?$/, 'tomato cherry raw'], [/^tomato(?:es)?$/, 'tomato red medium raw'], [/^tomato paste$/, 'tomato paste canned composite'],
  [/^ground coriander$|^coriander (?:seed|powder)s?$/, 'seed coriander'], [/^(?:fresh )?coriander(?: leaves| leaf)?$/, 'herb coriander fresh'],
  [/^(?:ground )?cumin(?: seeds?| powder)?$/, 'seed cumin'], [/^(?:sweet |hot |ground )*paprika$/, 'spice paprika'], [/^smoked paprika$/, 'spice paprika', 'about'], [/^(?:ground )?turmeric$/, 'spice turmeric'],
  [/^ground ginger$/, 'spice ginger'], [/^(?:fresh )?ginger(?: root)?$/, 'ginger raw peeled'], [/^ground cloves$/, 'spice clove'],
  [/^(?:ground |cracked |freshly ground |fresh )*(?:black )?pepper(?:corns?)?$/, 'spice pepper black'], [/^(?:ground )?white pepper$/, 'spice pepper white'], [/^cayenne(?: pepper)?$/, 'spice pepper cayenne'],
  [/^(?:red |dried |korean )*chilli flakes?$|^gochugaru$/, 'spice pepper red cayenne', 'about'], [/^(?:fresh |red |green |long |birds eye )*chill(?:i|ies|is)$|^jalapenos?$/, 'pepper red chilli raw'],
  [/^(?:iodised |table |fine |cooking )*salt$/, 'salt sea iodised'], [/^(?:flaky |fine )*(?:sea|flaky|kosher|rock) salt(?: flakes)?$/, 'salt sea non iodised'],
  [/^(?:extra[ -]virgin |light |virgin )*olive oil$/, 'oil olive'], [/^(?:canola|rapeseed) oil$/, 'oil canola'], [/^(?:vegetable |neutral |cooking )?oil$/, 'oil canola', 'about'], [/^(?:toasted |dark )?sesame oil$/, 'oil sesame'], [/^peanut oil$/, 'oil peanut'],
  [/^(?:low[ -]sodium|reduced[ -]salt|low[ -]salt) soy sauce$/, 'sauce soy reduced salt'], [/^(?:light |all[ -]purpose |regular )*soy sauce$/, 'sauce soy commercial'], [/^dark soy sauce$|^tamari$/, 'sauce soy commercial', 'about'],
  [/^(?:hot sauce|sriracha|tabasco)$/, 'sauce tabasco', 'about'], [/\bstock (?:powder|cubes?|pots?|concentrate)$|^bouillon/, 'stock oxo cube', 'about'], [/^(?:beef|chicken|lamb) stock(?: liquid)?$/, 'stock meat', 'about'],
  [/^(?:caster|superfine) sugar$/, 'sugar caster'], [/^(?:white |granulated )*sugar$/, 'sugar white'], [/^(?:dark |light |soft )*brown sugar$/, 'sugar brown'], [/^honey$/, 'honey multifloral'],
  [/^(?:brown |yellow |white |large |cooking )*onions?$/, 'onion brown fresh raw'], [/^red onions?$/, 'onion red raw'], [/^shallots?$/, 'onion brown fresh raw', 'about'],
  [/^garlic(?: cloves?)?$/, 'garlic cloves raw'], [/^garlic powder$/, 'powder garlic'], [/^onion powder$/, 'powder onion'], [/^(?:mild |hot |madras )?curry powder$/, 'powder curry'], [/^garam masala$/, 'powder curry', 'about'],
  [/^(?:salted )?butter$/, 'butter salted composite'], [/^(?:whole |standard |full[ -]fat |blue[ -]top )*milk$/, 'milk cow standard fluid'], [/^trim milk$/, 'milk cow trim fluid'],
  [/^(?:pouring |thickened )?cream$/, 'cream cow plain regular fat pasteurised'], [/^sour cream$/, 'cream sour regular'], [/^(?:plain |natural |unsweetened )*yoghurt$/, 'yoghurt plain cow 5 unsweetened'], [/^(?:plain |thick )*greek yoghurt$/, 'yoghurt plain greek unsweetened 6'],
  [/^(?:large |free[ -]range |size \d )*eggs?$/, 'egg chicken white yolk whole raw'], [/^egg yolks?$/, 'egg chicken yolk raw'], [/^egg whites?$/, 'egg chicken white raw'],
  [/^(?:tasty |sharp |grated |cheddar )*cheese$|^cheddar$/, 'cheese cheddar tasty'], [/^parmesan(?: cheese)?$|^parmigiano.*$/, 'cheese parmesan ungrated'], [/^feta(?: cheese)?$/, 'cheese feta cow traditional'], [/^mozzarella(?: cheese)?$/, 'cheese mozzarella'],
  [/^(?:lean |extra lean |premium )+beef mince$/, 'beef mince premium raw'], [/^beef mince$/, 'beef mince prime raw'],
  [/^(?:boneless |skinless )*chicken thighs?(?: fillets?)?$/, 'chicken thigh flesh lean separable fat raw'], [/^(?:boneless |skinless )*chicken breasts?(?: fillets?)?$/, 'chicken breast flesh lean raw'],
  [/^(?:streaky |middle |shoulder )*bacon(?: rashers?)?$/, 'pork bacon rasher raw'], [/^prawns?$/, 'prawn flesh raw'],
  [/^(?:spaghetti|pasta|penne|fettuccine|linguine|macaroni|rigatoni|orzo)$/, 'pasta white wheat regular dry'],
  [/^(?:egg noodles?|(?:lo mein|hokkien|chow mein) noodles?)$/, 'noodle wheat egg boiled', 'about'], [/^rice (?:stick )?noodles?$|^(?:rice )?vermicelli$/, 'noodle rice flour dry'], [/^udon(?: noodles?)?$/, 'noodle wheat udon raw'],
  [/^canned (?:brown |green |red )?lentils?$/, 'lentil canned rinsed drained'], [/^(?:brown|green) lentils?$/, 'lentil brown green dry raw'], [/^red (?:split )?lentils?$/, 'lentil red orange dry raw'], [/^lentils?$/, 'lentil brown green raw', 'about'],
  [/^black beans?$/, 'bean black'], [/^(?:red )?kidney beans?$/, 'bean red kidney'], [/^(?:cannellini|white) beans?$/, 'bean cannellini'], [/^chickpeas?$/, 'chickpea'], [/^green beans?$/, 'bean green runner fresh raw'], [/^edamame.*$/, 'bean soy edamame frozen unprepared'],
  [/^lemon juice$/, 'juice lemon'], [/^lime juice$/, 'juice lime'], [/^limes?$/, 'juice lime', 'about'], [/^lemons?$/, 'juice lemon raw', 'about'],
  [/^celery(?: stalks?| sticks?| ribs?)?$/, 'celery stem raw'], [/^carrots?$/, 'carrot fresh raw combined'], [/^(?:red )?capsicums?$/, 'capsicum raw red removed'], [/^(green|yellow|orange) capsicums?$/, 'capsicum raw $1 removed'], [/^aubergines?$/, 'eggplant raw'],
  [/^(?:frozen |green |garden )*peas$/, 'pea green frozen raw'], [/^snow peas?$|^mangetout$/, 'snow pea pod raw'], [/^sweetcorn$|^corn(?: kernels?)?$/, 'sweet corn kernel raw'],
  [/^(?:mung )?bean sprouts?$/, 'sprout mung bean raw'], [/^(?:button |brown |white |swiss brown )*mushrooms?$/, 'mushroom button raw'],
  [/^(?:baby )?(?:bok choy|pak choi)$/, 'cabbage bok choy raw'], [/^(?:napa|chinese|wong bok|wombok) ?(?:cabbage)?$/, 'cabbage chinese raw'], [/^red cabbage$/, 'cabbage red raw'], [/^(?:green |white )?cabbage$/, 'cabbage green drumhead raw'],
  [/^spinach$/, 'spinach raw english'], [/^baby spinach(?: leaves)?$/, 'spinach leave leafy raw fresh'], [/^(?:flat[ -]leaf |italian |fresh )*parsley$/, 'parsley leafy raw'], [/^(?:fresh )?basil(?: leaves)?$/, 'herb basil raw'], [/^(?:dried |fresh )?bay lea(?:f|ves)$/, 'herb bay'],
  [/^(?:apple )?cider vinegar$/, 'vinegar cider'], [/^(?:white )?vinegar$/, 'vinegar'], [/\bvinegar$/, 'vinegar', 'about'], [/^(?:dijon|wholegrain|yellow|american)?(?: ?mustard)?$/, 'mustard creamed', 'about'],
  [/^(?:dry )?white wine$/, 'wine white dry chardonnay'], [/^(?:dry )?red wine$/, 'wine red shiraz'], [/^(?:shaoxing|chinese cooking|chinese rice) wine$|^(?:dry )?sherry$/, 'wine white dry chardonnay', 'about'],
  [/\bmiso(?: paste)?$/, 'miso'],
  [/^peanut butter$/, 'peanut butter salt sugar composite'],
];
const USDA: Rewording[] = [
  [/\brice\b.*\bcooked\b|^(?:cooked|day[ -]old|leftover)\b.*\brice$/, 'rice white long grain regular cooked unenriched'], [/\bbrown\b.*\brice$/, 'rice brown long grain raw'], [/^(?:(?:long|medium|short)[ -]grain |white |jasmine |basmati |sushi |uncooked )*rice$/, 'rice white long grain regular raw unenriched'],
  [/^(?:plain|standard|white|high grade)? ?flour$/, 'wheat flour white all purpose unenriched'], [/^cornflour$/, 'cornstarch'],
  [/^(?:canned |tinned )?(?:crushed|chopped|diced|peeled|plum) tomato(?:es)?$|^(?:canned|tinned) tomato(?:es)?$/, 'tomato red ripe canned packed juice'], [/^(?:tomato )?passata$|^tomato puree$/, 'tomato product canned puree without salt'], [/^tomato paste$/, 'tomato product canned paste without salt'], [/^(?:cherry |grape )?tomato(?:es)?$/, 'tomato red ripe raw average'],
  [/^ground coriander$|^coriander (?:seed|powder)s?$/, 'spice coriander seed'], [/^(?:fresh )?coriander(?: leaves| leaf)?$/, 'coriander cilantro leave raw'], [/^(?:ground )?cumin(?: seeds?| powder)?$/, 'spice cumin'], [/^(?:sweet |smoked |hot )*paprika$/, 'spice paprika'],
  [/^ground ginger$/, 'spice ginger ground'], [/^(?:fresh )?ginger(?: root)?$/, 'ginger root raw'], [/^(?:ground |cracked |freshly ground )*(?:black )?pepper(?:corns?)?$/, 'spice pepper black'], [/^(?:chilli flakes?|(?:red |dried )*chilli flakes?|cayenne.*)$/, 'spice pepper red cayenne'],
  [/^chilli powder$/, 'spice chilli powder'], [/^(?:fresh |red |long )*chill(?:i|ies|is)$/, 'pepper hot chilli red raw'], [/^green chill(?:i|ies|is)$/, 'pepper hot chilli green raw'], [/^jalapenos?$/, 'pepper jalapeno raw'],
  [/^(?:iodised |table |fine |sea |flaky |kosher |rock )*salt(?: flakes)?$/, 'salt table'], [/^(?:extra[ -]virgin |light |virgin )*olive oil$/, 'oil olive salad cooking'], [/^(?:vegetable |neutral |cooking |canola |rapeseed )?oil$/, 'oil canola'], [/^(?:toasted )?sesame oil$/, 'oil sesame'],
  [/\bsoy sauce$/, 'soy sauce made soy wheat shoyu'], [/^tamari$/, 'soy sauce tamari'], [/^(?:white |caster |granulated )*sugar$/, 'sugar granulated'], [/^(?:dark |light |soft )*brown sugar$/, 'sugar brown'],
  [/^spring onions?$/, 'onion spring scallion raw'], [/^(?:brown |yellow |white |red |large |cooking )*onions?$/, 'onion raw'], [/^shallots?$/, 'shallot raw'], [/^garlic(?: cloves?)?$/, 'garlic raw'], [/^garlic powder$/, 'spice garlic powder'], [/^onion powder$/, 'spice onion powder'],
  [/^(?:salted )?butter$/, 'butter salted'], [/^(?:whole |standard |full[ -]fat )*milk$/, 'milk whole 3 25 milkfat'], [/^trim milk$/, 'milk nonfat fluid'], [/^cream$/, 'cream fluid heavy whipping'], [/^sour cream$/, 'cream sour cultured'], [/^(?:plain |natural )*yoghurt$/, 'yoghurt plain whole milk'], [/^(?:plain )?greek yoghurt$/, 'yoghurt greek plain whole milk'],
  [/^(?:large |free[ -]range )*eggs?$/, 'egg whole raw fresh'], [/^egg yolks?$/, 'egg yolk raw'], [/^(?:tasty |sharp |cheddar )*cheese$|^cheddar$/, 'cheese cheddar'], [/^parmesan(?: cheese)?$|^parmigiano.*$/, 'cheese parmesan hard'],
  [/\bbeef mince$/, 'beef ground 90 lean raw'], [/^pork mince$/, 'pork fresh ground raw'], [/^lamb mince$/, 'lamb ground raw'], [/^chicken mince$/, 'chicken ground raw'], [/^(?:boneless |skinless )*chicken thighs?(?: fillets?)?$/, 'chicken broiler thigh meat only raw'], [/^(?:boneless |skinless )*chicken breasts?(?: fillets?)?$/, 'chicken broiler breast skinless boneless meat only raw'],
  [/^prawns?$/, 'crustacean shrimp raw'], [/^(?:spaghetti|pasta|penne|fettuccine|linguine|macaroni|rigatoni)$/, 'pasta dry unenriched'], [/^(?:brown |green |red |split )*lentils?$/, 'lentil raw'],
  [/^black beans?$/, 'bean black mature seed'], [/^(?:red )?kidney beans?$/, 'bean kidney red mature seed'], [/^(?:cannellini|white) beans?$/, 'bean white mature seed'], [/^chickpeas?$/, 'chickpea mature seed'], [/^green beans?$/, 'bean snap green raw'], [/^edamame.*$/, 'edamame frozen unprepared'],
  [/^limes?(?: juice)?$/, 'lime juice raw'], [/^lemons?(?: juice)?$/, 'lemon juice raw'], [/^celery(?: stalks?| sticks?| ribs?)?$/, 'celery raw'], [/^(?:red )?capsicums?$/, 'pepper sweet red raw'], [/^(green|yellow) capsicums?$/, 'pepper sweet $1 raw'], [/^courgettes?$/, 'squash summer zucchini skin raw'], [/^aubergines?$/, 'eggplant raw'],
  [/^(?:frozen |green |garden )*peas$/, 'pea green frozen unprepared'], [/^snow peas?$/, 'pea edible podded raw'], [/^sweetcorn$|^corn(?: kernels?)?$/, 'corn sweet yellow raw'], [/^kumaras?$/, 'sweet potato raw unprepared'], [/^potato(?:es)?$/, 'potato flesh skin raw'],
  [/^(?:mung )?bean sprouts?$/, 'mung bean mature seed sprouted raw'], [/^(?:button |brown |white )*mushrooms?$/, 'mushroom white raw'], [/^(?:baby )?(?:bok choy|pak choi)$/, 'cabbage chinese pak choi raw'], [/^(?:napa|chinese|wong bok) cabbage$|^wombok$/, 'cabbage chinese pe tsai raw'],
  [/^(?:baby )?spinach(?: leaves)?$/, 'spinach raw'], [/^(?:flat[ -]leaf |fresh )*parsley$/, 'parsley fresh'], [/^(?:fresh )?basil(?: leaves)?$/, 'basil fresh'], [/^(?:apple )?cider vinegar$/, 'vinegar cider'], [/\bvinegar$/, 'vinegar distilled'], [/mustard$/, 'mustard prepared yellow'], [/^silverbeet$/, 'chard swiss raw'], [/^rocket$/, 'arugula raw'], [/^beetroot$/, 'beet raw'],
];

/** Says how something is cut, sold or graded. Leaving these out of the match changes nothing. */
const IGNORE = new Set(wordsOf('fresh freshly large small medium boneless skinless organic free range extra virgin fine finely good quality style of and with the a in or lean ripe baby whole ground dried raw added'));
/** A form the recipe did not ask for. "Raw" is what a recipe usually means. */
const FORMS = new Set(wordsOf(`cooked boiled fried baked roasted roast stewed simmered grilled steamed braised sauteed stir pan microwaved casseroled poached toasted prepared scrambled
  canned pickled dehydrated dry frozen smoked marinated crumbed battered imitation instant flavoured infused stuffed preserved creamed drained takeaway takeaways offal skin liver kidney heart tongue nugget peel
  shoot cress glutinous parboiled low reduced nonfat meatless enriched`));
/** Something made from the ingredient, when these come first and the recipe did not say them: "Sauce, mint" is not mint. */
const PRODUCTS = new Set(wordsOf('oil sauce flour juice powder spread dip syrup dressing drink biscuit bar lollies butter chocolate yoghurt gravy soup salad concentrate jam bread beverage'));
/** Words that only say what kind of thing it is. */
const KINDS = new Set(wordsOf('spice herb seed nut oil sauce flour powder juice sugar cheese pasta wine dressing vinegar pork product leaf leaves raw'));
/** Cured or made-up meats, when the recipe only says the cut. */
const CURED = new Set(wordsOf('bacon ham sausage corned salami'));
const READY_MADE = new Set(['Takeaways and ready meals', 'Recipes', 'Soups', 'Snack foods', 'Breakfast cereals', 'Fast Foods', 'Baby Foods', 'Restaurant Foods', 'Meals, Entrees, and Side Dishes', 'Snacks', 'American Indian/Alaska Native Foods']);

/** Drained before use. Canned tomatoes and coconut milk go in whole. */
const DRAINED = /\b(?:beans?|chickpeas?|lentils?|sweetcorn|corn|tuna|olives)\b/;
type Words = { name: string[]; inName: Set<string>; alsoCalled: Set<string>; first: string[]; second: string[] };
const seen = new WeakMap<Candidate, Words>();
function readFood(food: Candidate): Words {
  let words = seen.get(food);
  if (!words) {
    const [first = '', second = ''] = food.name.split(',');
    const name = wordsOf(food.name);
    words = { name, inName: new Set(name), alsoCalled: new Set(wordsOf(food.otherNames)), first: wordsOf(first), second: wordsOf(second) };
    seen.set(food, words);
  }
  return words;
}

/** Best foods for an ingredient, most likely first. These are suggestions: a person confirms them. */
export function suggestFoods<T extends Candidate>(ingredient: string, foods: Iterable<T>, { source = 'nzfcd', canned = false, limit = 5 }: { source?: FoodSource; canned?: boolean; limit?: number } = {}): Suggestion<T>[] {
  const said = plainText(toNzName(ingredient)).replace(/\(.*?\)/g, ' ').replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
  const rules = source === 'nzfcd' ? NZ : USDA;
  const rule = (canned && rules.find(([pattern]) => !pattern.test(said) && pattern.test(`canned ${said}`))) || rules.find(([pattern]) => pattern.test(said));
  const reworded = rule && rule[1].replace('$1', rule[0].exec(said)?.[1] ?? '');
  const wanted = new Set([...wordsOf(reworded ?? said), ...(canned ? ['canned'] : []), ...(canned && DRAINED.test(said) ? ['drained'] : [])]);
  if (canned) for (const word of ['raw', 'dry', 'fresh']) wanted.delete(word);
  const main = [...wanted].filter((word) => !IGNORE.has(word) && !FORMS.has(word));
  if (!main.length) return [];
  // "Beef mince" ends with what the thing is. Rewordings start with it, as the databases do.
  const naming = main.filter((word) => !KINDS.has(word));
  const head = (reworded ? naming[0] : naming.at(-1)) ?? main[0]!;
  // Oyster sauce is not oysters.
  const last = wordsOf(said).at(-1)!;
  const product = !rule && PRODUCTS.has(last) ? last : null;
  const forms = [...wanted].filter((word) => FORMS.has(word));

  const scored: Suggestion<T>[] = [];
  for (const food of foods) {
    const { name, inName, alsoCalled, first, second } = readFood(food);
    const found = (word: string) => (inName.has(word) ? 1 : alsoCalled.has(word) ? 0.7 : 0);
    if (!found(head) || (product && !inName.has(product))) continue;
    const weight = (word: string) => (word === head ? 2 : 1);
    const recall = main.reduce((sum, word) => sum + found(word) * weight(word), 0) / main.reduce((sum, word) => sum + weight(word), 0);
    if (recall < 0.5) continue;
    const starts = first.some((word) => wanted.has(word)) || (first.every((word) => KINDS.has(word) || word === 'bean') && second.some((word) => wanted.has(word)));
    const isProduct = first.some((word) => PRODUCTS.has(word) && !wanted.has(word)) || name.some((word) => CURED.has(word) && !wanted.has(word));
    const dryIsNormal = inName.has('raw') || /^(?:spice|herb|seed|noodle|nut|nuts|pasta)\b/i.test(food.name);
    const otherForms = [...inName].filter((word) => FORMS.has(word) && !wanted.has(word) && !(word === 'dry' && dryIsNormal)).length;
    // "Fresh thyme" is not the dried herb.
    const missingForms = forms.filter((word) => !inName.has(word)).length + (/\bfresh\b/.test(said) && inName.has('dry') && !inName.has('raw') ? 1 : 0);
    const asked = [...wanted].filter((word) => (FORMS.has(word) || IGNORE.has(word)) && inName.has(word)).length;
    const score = recall + (starts ? 0.25 : 0) + asked * 0.06 + (inName.has('raw') && !missingForms ? 0.06 : 0) + (inName.has('composite') || inName.has('combined') ? 0.03 : 0)
      - Math.min(otherForms, 4) * 0.13 - missingForms * 0.2 - (isProduct ? 0.6 : 0) - (/[®™]/.test(food.name) ? 0.1 : 0) - (READY_MADE.has(food.foodGroup) ? 0.5 : 0) - name.filter((word) => !wanted.has(word)).length * 0.008;
    if (score < 0.45) continue;
    const confidence = recall < 0.8 || !starts || isProduct ? 'low' : otherForms || missingForms || recall < 0.99 || rule?.[2] ? 'medium' : 'high';
    scored.push({ food, score, confidence });
  }
  scored.sort((a, b) => b.score - a.score || a.food.name.length - b.food.name.length || a.food.name.localeCompare(b.food.name));
  const [best] = scored;
  // One plain word, such as "cheese", with several equal answers is a choice only a person can make.
  if (best?.confidence === 'high' && !reworded && scored.slice(1).filter((other) => best.score - other.score < 0.05).length >= 2) best.confidence = 'medium';
  return scored.slice(0, limit);
}

/** Water has next to nothing in it, so it is left out of the sums and of how much is matched. */
export const isWater = (ingredient: string) => /^(?:(?:cold|warm|hot|boiling|tap|iced?|lukewarm|filtered) )*(?:water|ice|ice cubes?)$/.test(plainText(ingredient).trim());
export const saysOptional = (...texts: (string | null | undefined)[]) => texts.some((text) => /\boptional\b/i.test(text ?? ''));
