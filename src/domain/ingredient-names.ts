/** Overseas names and the NZ name we save instead. Keys are match keys: lower case, singular. */
const NZ_NAMES: Record<string, string> = {
  cilantro: 'Coriander', 'fresh cilantro': 'Fresh coriander', scallion: 'Spring onion', 'green onion': 'Spring onion',
  'bell pepper': 'Capsicum', 'red bell pepper': 'Red capsicum', 'green bell pepper': 'Green capsicum', 'yellow bell pepper': 'Yellow capsicum',
  zucchini: 'Courgette', eggplant: 'Aubergine', beet: 'Beetroot', arugula: 'Rocket', 'snow pea': 'Snow peas',
  'ground beef': 'Beef mince', 'ground chicken': 'Chicken mince', 'ground turkey': 'Turkey mince', 'ground pork': 'Pork mince', 'ground lamb': 'Lamb mince',
  shrimp: 'Prawns', cornstarch: 'Cornflour', 'corn starch': 'Cornflour', 'all-purpose flour': 'Plain flour', 'all purpose flour': 'Plain flour',
  'confectioners sugar': 'Icing sugar', 'powdered sugar': 'Icing sugar', 'superfine sugar': 'Caster sugar', molasses: 'Treacle',
  'garbanzo bean': 'Chickpeas', 'heavy cream': 'Cream', 'heavy whipping cream': 'Cream', 'skim milk': 'Trim milk', ketchup: 'Tomato sauce',
  'chicken broth': 'Chicken stock', 'beef broth': 'Beef stock', 'vegetable broth': 'Vegetable stock', 'romaine lettuce': 'Cos lettuce',
  'chili powder': 'Chilli powder', 'chili flake': 'Chilli flakes', 'red pepper flake': 'Chilli flakes', 'plain yogurt': 'Plain yoghurt', 'greek yogurt': 'Greek yoghurt',
};

/** Same key for "Onions", " onion " and "ONION". Only used for matching, never shown. */
export function matchKey(name: string): string {
  const clean = name.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
  if (/oes$/.test(clean)) return clean.slice(0, -2);
  if (/[^aeiou]ies$/.test(clean)) return `${clean.slice(0, -3)}y`;
  return /[^s]s$/.test(clean) ? clean.slice(0, -1) : clean;
}

export function toNzName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim();
  const nz = NZ_NAMES[matchKey(clean)];
  return nz ?? clean.charAt(0).toUpperCase() + clean.slice(1);
}
