import { matchKey, toNzName } from './ingredient-names';
import type { InputUnit } from './units';

export type ParsedLine = { name: string; quantity: number | null; unit: InputUnit | null; note: string; originalText: string };

const VULGAR: Record<string, string> = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
};
/** Words for each unit. A factor turns an overseas unit into one we accept. */
const UNIT_WORDS: [RegExp, InputUnit, number?][] = [
  [/^(?:fl\.? ?oz|fluid ounces?)\b\.?/i, 'ml', 29.57], [/^(?:quarts?|qts?)\b\.?/i, 'ml', 946], [/^(?:pints?|pts?)\b\.?/i, 'ml', 473],
  [/^(?:tablespoons?|tbsps?|tbs?|tblsp)\b\.?/i, 'tbsp'], [/^(?:teaspoons?|tsps?)\b\.?/i, 'tsp'], [/^cups?\b/i, 'cup'],
  [/^(?:kilograms?|kgs?|kilos?)\b/i, 'kg'], [/^(?:grams?|gms?|g)\b/i, 'g'], [/^(?:millilit(?:re|er)s?|mls?)\b/i, 'ml'], [/^(?:lit(?:re|er)s?|l)\b/i, 'l'],
  [/^(?:pounds?|lbs?)\b\.?/i, 'lb'], [/^(?:ounces?|oz)\b\.?/i, 'oz'],
  [/^cloves?\b/i, 'clove'], [/^(?:cans?|tins?)\b/i, 'can'], [/^bunch(?:es)?\b/i, 'bunch'], [/^slices?\b/i, 'slice'], [/^sprigs?\b/i, 'sprig'],
  [/^(?:pinch(?:es)?|dash(?:es)?)\b/i, 'pinch'], [/^handfuls?\b/i, 'handful'], [/^(?:packets?|packages?|packs?|pkts?|pkgs?)\b\.?/i, 'packet'],
];
const NUMBER = String.raw`(?:\d+ +\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)`;
const AMOUNT = new RegExp(String.raw`^(${NUMBER})(?: *(?:-|–|—|to|or) *(${NUMBER}))?(?![\d/])`, 'i');
const MEASURE = String.raw`\d+(?:[./ ]\d+)*[ -]?(?:g|kg|ml|l|oz|ounces?|lbs?|pounds?|grams?|cups?|fl\.? ?oz|quarts?)\b\.?`;
/** Words that say how it is prepared or how big it is, not what it is. */
const DESCRIBES = /^(?:(?:finely|roughly|coarsely|thinly|freshly|lightly)\s+)?(?:small|medium(?:[ -]sized)?|large|extra[ -]large|heaped|heaping|packed|boneless|skinless|skin-on|bone-in|chopped|diced|minced|sliced|crushed|grated|shredded|cubed|sticks? (?:of )?(?=celery)|stalks? (?:of )?|ribs? (?:of )?(?=celery)|cold|warm|hot|boiling|lukewarm)\b,?\s*/i;

function toNumber(text: string): number {
  return text.trim().split(/ +/).reduce((sum, part) => {
    const [top, bottom] = part.split('/').map(Number);
    return sum + (bottom === undefined ? top! : bottom ? top! / bottom : 0);
  }, 0);
}

/** Reads a line like "150g (5oz) chicken breast, finely sliced". Anything it is unsure of stays in the note. */
export function parseIngredientLine(line: string): ParsedLine {
  const originalText = line.replace(/\s+/g, ' ').trim().slice(0, 500);
  const notes: string[] = [];
  let text = originalText
    .replace(/(\d)?([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, whole: string | undefined, sign: string) => `${whole ? `${whole} ` : ''}${VULGAR[sign]}`)
    .replace(/⁄/g, '/').replace(/^[-–—•▢*☐□·\s]+/, '').replace(/\*/g, '')
    .replace(/\(*\s*(?:see )?notes? \d+[^()]*\)+/gi, (match) => ')'.repeat(Math.max(0, count(match, ')') - count(match, '('))))
    .trim();

  const optional = /^optional[.:,]?\s+/i.exec(text);
  if (optional) { notes.push('optional'); text = text.slice(optional[0].length); }

  let quantity: number | null = null;
  let unit: InputUnit | null = null;
  const amount = AMOUNT.exec(text);
  if (amount) {
    // A range uses its larger amount, so you never run short.
    quantity = Math.max(toNumber(amount[1]!), amount[2] ? toNumber(amount[2]) : 0) || null;
    text = text.slice(amount[0].length).trim();
  } else text = text.replace(/^(?:a|an)\s+(?=\w)/i, () => { quantity = 1; return ''; });
  text = text.replace(/^[-–—]\s+/, '');

  // "2 x 400g cans" and "1 (14 oz) can": the size belongs in the note.
  const packed = new RegExp(String.raw`^(?:[x×] ?)?\(?(${MEASURE})\)?[ -]*(?=(?:cans?|tins?|packets?|packages?|packs?|pkts?)\b)`, 'i').exec(text);
  if (packed && quantity) { notes.push(packed[1]!); text = text.slice(packed[0].length); }

  for (const [words, name, factor = 1] of UNIT_WORDS) {
    const found = words.exec(text);
    if (!found) continue;
    const rest = text.slice(found[0].length).replace(/^\s*[-–—]\s+/, '').trim();
    if (!/[a-z]/i.test(rest)) break; // "4 whole cloves" is a spice, not a measure
    unit = name;
    quantity = quantity === null ? (['pinch', 'handful', 'bunch'].includes(name) ? 1 : null) : Math.round(quantity * factor * 100) / 100;
    text = rest.replace(/^of\s+/i, '');
    break;
  }
  // The same amount in other units: "150g (5oz)" or "300g / 10oz".
  if (unit) text = text.replace(new RegExp(String.raw`^(?:\(\s*(?:about |~)?${MEASURE}(?:\s*\/\s*${MEASURE})?\s*\)|\/\s*${MEASURE})\s*`, 'i'), '');

  text = text.replace(new RegExp(String.raw`^(?:plus|\+) +${NUMBER} *(?:tbsps?|tablespoons?|tsps?|teaspoons?|cups?)\b\.? *`, 'i'), (extra) => { notes.push(extra); return ''; });
  text = text.replace(/^\(([a-z ]+)\)\s*/i, (_, note: string) => { notes.push(note); return ''; });
  // "boneless (skinless chicken thighs (or breast))": the name is inside the brackets.
  const wrapped = /^([a-z, -]+?)\s*\(([^()]{3,}.*)\)$/i.exec(text);
  if (wrapped && !stripDescriptions(`${wrapped[1]!} `, []).trim()) text = `${wrapped[1]} ${wrapped[2]}`;
  text = stripDescriptions(text, notes);

  const cut = firstCut(text, quantity !== null);
  const rest = text.slice(cut);
  text = text.slice(0, cut).replace(/[\s,;.]+$/, '');
  if (rest) notes.push(rest);
  text = text.replace(/\s+(to taste|for (?:serving|garnish|frying|cooking)|optional|as needed)$/i, (_, note: string) => { notes.push(note); return ''; });

  if (!unit && quantity) {
    const garlic = /^garlic cloves?$/i.test(text);
    if (garlic) { unit = 'clove'; text = 'Garlic'; }
    else if (/^sticks? (?:of )?.*butter$/i.test(text)) { unit = 'g'; quantity *= 113; text = text.replace(/^sticks? (?:of )?/i, ''); }
  }
  const name = toNzName((text || originalText).slice(0, 200));
  return { name, quantity, unit, note: tidyNotes(notes), originalText };
}

const count = (text: string, sign: string) => text.split(sign).length - 1;

function stripDescriptions(text: string, notes: string[]): string {
  let rest = text;
  for (let found = DESCRIBES.exec(rest); found && found[0]; found = DESCRIBES.exec(rest)) {
    notes.push(found[0]);
    rest = rest.slice(found[0].length);
  }
  return rest;
}

/** Where the name ends. With no amount, a line of several things stays whole. */
function firstCut(text: string, hasAmount: boolean): number {
  const marks = [text.indexOf('('), text.search(/\s\/\s/), text.search(/\s[+–—]\s/), text.search(/ or other /i), text.search(/;/)];
  if (hasAmount || count(text, ',') === 1) marks.push(text.indexOf(','));
  return Math.min(text.length, ...marks.filter((at) => at > 0));
}

function tidyNotes(notes: string[]): string {
  return notes.map((note) => note.replace(/[()]/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;])/g, '$1').replace(/,(?:\s*,)+/g, ',').replace(/^[\s,;./]+|[\s,;]+$/g, ''))
    .filter(Boolean).join(', ').slice(0, 300);
}

export const isWater = (name: string) => /^(?:(?:cold|warm|hot|boiling|lukewarm|tap|iced?) )?water$/.test(matchKey(name));
