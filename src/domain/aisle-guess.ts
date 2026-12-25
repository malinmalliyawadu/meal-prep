import type { Aisle } from './constants';

/** First match wins, so "chicken stock" is found before "chicken". A guess to check, never a fact. */
const GUESSES: [Aisle, RegExp][] = [
  ['frozen', /\bfrozen\b/],
  ['fruit_veg', /\b(lemon|lime|orange) (juice|zest)\b|\bfresh (coriander|parsley|basil|mint|thyme|rosemary|oregano|ginger|dill|sage|chives?|chill)/],
  ['international', /soy sauce|oyster sauce|fish sauce|hoisin|shaoxing|cooking wine|mirin|sesame oil|sriracha|gochujang|\bmiso\b|egg noodle|lo mein|hokkien|udon|rice noodle|ramen|coconut (milk|cream)|curry paste|chipotle|taco|kimchi|sambal|tahini|tamarind/],
  ['herbs_spices', /\bsalt\b|\b(black|white|ground|cayenne) pepper\b|peppercorn|\bdried (mixed )?(herbs?|oregano|thyme|basil|parsley|rosemary|sage|dill|mint)|paprika|cumin|turmeric|cinnamon|masala|curry powder|chilli (powder|flake)|oregano|bay lea|nutmeg|cardamom|star anise|five[ -]spice|\bspices?\b|seasoning|(garlic|onion) powder|(ground|seed).*coriander|coriander seed|ground (ginger|clove)|whole cloves|fennel seed|mustard (powder|seed)/],
  ['pantry', /stock|broth|\bpaste\b|\bsauce\b|vinegar|\boil\b|mayonnaise|mustard|\b(canned|tinned)\b|lentil|chickpea|\b(black|kidney|cannellini|pinto|baked) beans?\b|\brice\b|pasta|spaghetti|macaroni|noodle|couscous|quinoa|\boats?\b|flour|cornflour|sugar|honey|syrup|baking (soda|powder)|yeast|breadcrumb|peanut|almond|cashew|walnut|\bnuts?\b|sesame seed|raisin|sultana|cocoa|chocolate|vanilla|\bjam\b|gelatine|olives|capers/],
  ['meat_fish', /chicken|beef|pork|lamb|\bmince\b|bacon|\bham\b|sausage|turkey|\bfish\b|salmon|prawn|tuna|chorizo|steak|duck|venison|mussel|squid/],
  ['chilled', /butter\b|\bmilk\b|\bcream\b|yogh?urt|cheese|\beggs?\b|feta|parmesan|mozzarella|cheddar|halloumi|tofu|hummus/],
  ['bakery', /bread|\bpita|\bbuns?\b|\brolls?\b|tortilla|\bwraps?\b|naan|bagel/],
  ['drinks', /\bwine\b|\bbeer\b|\bjuice\b/],
  ['fruit_veg', /onion|garlic|ginger|carrot|celery|potato|kumara|tomato|capsicum|courgette|aubergine|broccoli|cauliflower|cabbage|bok choy|spinach|silverbeet|kale|lettuce|rocket|cucumber|mushroom|pumpkin|leek|beetroot|\bcorn\b|\bpeas?\b|\bbeans?\b|bean sprout|sprouts|avocado|chilli|jalape|lemon|lime|orange|apple|banana|berr|mango|pineapple|coriander|parsley|basil|\bmint\b|thyme|rosemary|\bdill\b|chives|radish|asparagus|shallot|lemongrass/],
];
const STAPLES = /\boil\b|\bsugar\b|flour|vinegar|soy sauce|honey|baking (soda|powder)/;

export function guessAisle(name: string): { aisle: Aisle; pantryStaple: boolean } {
  const text = name.toLowerCase().split(',')[0]!;
  const aisle = GUESSES.find(([, words]) => words.test(text))?.[0] ?? 'other';
  return { aisle, pantryStaple: aisle === 'herbs_spices' || (aisle !== 'frozen' && STAPLES.test(text)) };
}
