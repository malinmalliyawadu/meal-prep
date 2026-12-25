/** Same plant under another name. */
const SAME: Record<string, string> = { raisin: 'grape', sultana: 'grape', currant: 'grape', prune: 'plum', gherkin: 'cucumber', 'passion fruit': 'passionfruit', pawpaw: 'papaya', 'sweet corn': 'corn', maize: 'corn', 'snow pea': 'pea', 'snow pea shoot': 'pea', 'puy lentil': 'lentil', sauerkraut: 'cabbage', natto: 'soy bean', bulgur: 'wheat', spelt: 'wheat', 'baked bean': 'white bean' };
/** Several plants in one food, so there is no telling which. */
const MIXED = /\b(?:mix|mixed|salad|pie filling|peel|vegetable|sauce)\b/;
const tidy = (words: string) => {
  const plain = words.trim().replace(/([^sui])s$/, '$1');
  return !plain || MIXED.test(plain) ? null : SAME[plain] ?? plain;
};
const bean = (kind: string) => tidy(/\b(?:beans?|chickpeas?)\b/.test(kind) ? kind : `${kind} bean`);

const NOT_A_PLANT = /^(?:juice|yoghurt|milk|cream|coconut (?:cream|milk)|jam|sauce|syrup|topping|flour|starch|oil)\b/i;
const WHOLE_GRAIN = /\b(?:whole ?grain|wholemeal|brown|wild|kibbled|bran|germ|wheat, sprouted)\b/i;
/** Sold whole, so the name does not need to say it. */
const ALWAYS_WHOLE = /^(?:oats?|oatmeal|porridge|quinoa|bulgur|rye|grain|bean)\b/i;

/**
 * The plant a FOODfiles food is, such as "onion". Counts fruit, vegetables, pulses, nuts, seeds and whole grains.
 * There is no official way to count. Herbs, spices, oils, juices and refined grains are left out.
 */
export function plantOf({ name, foodGroup }: { name: string; foodGroup: string }): string | null {
  if (NOT_A_PLANT.test(name) && !/whole/i.test(name)) return null;
  const [first = '', second = ''] = name.toLowerCase().replace(/\(.*?\)/g, '').split(',').map((part) => part.trim());
  if (/^(?:tofu|soy ?bean|tempeh)/.test(first) || (first === 'bean' && second === 'soy')) return 'soy bean';
  switch (foodGroup) {
    case 'Cereals': case 'Breakfast cereals': case 'Bakery': {
      if (!WHOLE_GRAIN.test(name) && !ALWAYS_WHOLE.test(name)) return null;
      if (first === 'bean') return bean(second);
      const grain = /\b(?:oat|barley|quinoa|rye|rice|buckwheat|millet|maize|spelt|bulgur|wheat)/.exec(name.toLowerCase())?.[0];
      return grain ? tidy(grain) : /oat|porridge/i.test(name) ? 'oat' : /wholemeal/i.test(name) ? 'wheat' : null;
    }
    case 'Nuts and seeds':
      if (first.startsWith('peanut')) return 'peanut';
      if (first !== 'nut' && first !== 'seed') return first.startsWith('coconut') ? 'coconut' : null;
      return tidy((second.split(' or ')[0] ?? '').replace(/\s+(?:nuts?|butter)$/, ''));
    case 'Fruit': case 'Vegetables and pulses':
      return first === 'bean' ? bean(second) : tidy(first);
    default: return null;
  }
}
