/** What a page or some pasted text says, before ingredients are matched to yours. */
export type RecipeText = { name: string; servings: number | null; proteinPerPortion: number | null; ingredients: string[]; steps: string[] };
type Node = Record<string, unknown>;

/** Finds schema.org Recipe data. "paywalled" means the publisher says the page is not free to read. */
export function readRecipePage(html: string): RecipeText | 'paywalled' | null {
  const nodes = [...jsonBlocks(html)].flatMap((block) => [...walk(block)]);
  if (nodes.some((node) => /^(false|(https?:\/\/schema\.org\/)?False)$/i.test(String(node.isAccessibleForFree ?? '')))) return 'paywalled';
  const found = nodes.filter((node) => list(node['@type']).some((type) => /(^|\/)Recipe$/.test(String(type)))).map(toRecipe);
  return found.find((recipe) => recipe.ingredients.length && recipe.steps.length) ?? found.find((recipe) => recipe.ingredients.length || recipe.steps.length) ?? null;
}

function toRecipe(node: Node): RecipeText {
  const nutrition = (list(node.nutrition)[0] ?? {}) as Node;
  const perHundredGrams = /^\s*100\s*(g|ml)/i.test(String(nutrition.servingSize ?? ''));
  return {
    name: plainText(list(node.name)[0]),
    servings: readServings(node.recipeYield ?? node.yield),
    proteinPerPortion: perHundredGrams ? null : readProtein(nutrition.proteinContent),
    ingredients: list(node.recipeIngredient ?? node.ingredients).flatMap((line) => lines(line)),
    steps: readSteps(node.recipeInstructions),
  };
}

function* jsonBlocks(html: string): Generator<unknown> {
  const open = /<script\b([^>]{0,1000})>/gi;
  for (let tag = open.exec(html); tag; tag = open.exec(html)) {
    const close = /<\/script/gi;
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    if (!end) return;
    open.lastIndex = close.lastIndex;
    if (!/ld\+json/i.test(tag[1]!)) continue;
    const text = html.slice(tag.index + tag[0].length, end.index).replace(/^\s*(?:<!--|\/\*.*?\*\/|<!\[CDATA\[)|(?:-->|\]\]>)\s*$/g, '');
    // Some sites leave raw line breaks inside strings, which JSON does not allow.
    for (const attempt of [text, text.replace(/[\u0000-\u001f]+/g, ' ')]) {
      try { yield JSON.parse(attempt); break; } catch { /* not readable, so try the next form or block */ }
    }
  }
}

function* walk(value: unknown, depth = 0): Generator<Node> {
  if (depth > 12 || typeof value !== 'object' || value === null) return;
  if (!Array.isArray(value)) yield value as Node;
  for (const child of Object.values(value)) yield* walk(child, depth + 1);
}

const list = (value: unknown): unknown[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

function readSteps(value: unknown): string[] {
  return list(value).flatMap((step): string[] => {
    if (typeof step === 'string') return lines(step).map(withoutNumber).filter(Boolean);
    if (typeof step !== 'object' || step === null) return [];
    const node = step as Node;
    const parts = node.itemListElement ?? (Array.isArray(node.steps) ? node.steps : undefined);
    if (parts && /HowToSection/.test(String(node['@type']))) {
      const [first, ...rest] = readSteps(parts);
      const title = sentenceCase(plainText(node.name)).replace(/[:.]\s*$/, '');
      return first ? [title ? `${title}: ${first}` : first, ...rest] : [];
    }
    if (typeof node.text === 'string' && plainText(node.text)) return [lines(node.text).join(' ')];
    if (parts) { const joined = readSteps(parts); return /HowToStep/.test(String(node['@type'])) && joined.length ? [joined.join(' ')] : joined; }
    return plainText(node.name) ? [plainText(node.name)] : [];
  });
}

const sentenceCase = (text: string) => text.replace(/^[^a-z(]{4,}(?=\(|$)/, (loud) => loud.charAt(0) + loud.slice(1).toLowerCase());
const withoutNumber = (text: string) => text.replace(/^(?:step\s*)?\d{1,2}\s*[.):]\s+|^step\s*\d{1,2}\b[\s:.-]*/i, '').trim();

export function readServings(value: unknown): number | null {
  for (const item of list(value)) {
    const found = Number(/\d+/.exec(plainText(item))?.[0]);
    if (found >= 1 && found <= 100) return found;
  }
  return null;
}

function readProtein(value: unknown): number | null {
  const found = Number.parseFloat(plainText(list(value)[0]));
  return found >= 0 && found <= 300 ? found : null;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', deg: '°',
  frac12: '½', frac14: '¼', frac34: '¾', frasl: '⁄', times: '×', eacute: 'é', ntilde: 'ñ', egrave: 'è', ccedil: 'ç',
};
const decode = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, dec?: string, hex?: string, name?: string) => {
  if (name) return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? all;
  const code = dec ? Number(dec) : Number.parseInt(hex!, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});

/** Splits on line breaks and block tags, and drops all other markup. */
function lines(value: unknown): string[] {
  if (typeof value !== 'string' && typeof value !== 'number') return [];
  // Decoded twice, because many sites encode text that was already encoded.
  return decode(decode(String(value))).replace(/<(?:br|\/p|\/li|\/div)\b[^>]{0,500}>/gi, '\n').replace(/<\/?[a-z][^>]{0,500}>/gi, '')
    .split(/[\r\n]+/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
const plainText = (value: unknown) => lines(value).join(' ');

const INGREDIENTS_HEADING = /^(?:the )?ingredients?(?: list)?\s*:?$/i;
const METHOD_HEADING = /^(?:the )?(?:methods?|instructions?|directions?|preparation|steps|how to (?:make|cook)(?: it)?)\s*:?$/i;
const END_HEADING = /^(?:(?:recipe |cook’?'?s? )?notes?|nutrition(?:al)?(?: (?:facts|information|info|analysis))?|comments?|reviews?|tips|equipment|private notes|ratings?|you might also like)\b.{0,30}$/i;
const SERVINGS_LINE = /\b(?:serves|servings?|yields?|makes|portions?)\b\s*:?\s*(?:about\s+)?(\d{1,3})\b|\b(\d{1,3})\s*(?:-\s*\d+\s*)?(?:servings?|serves|portions?)\b/i;
const PAGE_FURNITURE = /^(?:(?:prep|cook|total|rest|active|chill|marinat\w*)(?:ing)?(?: time)?\s*:?\s*\d.*|\d+ ?(?:x|×)|(?:print|save|share|email|jump to recipe|pin|metric|us customary|cook mode.*|deselect all|select all|add to (?:your )?grocery list.*))$/i;
const STARTS_WITH_AMOUNT = /^[-•▢*☐□·\s]*(?:\d|[½⅓⅔¼¾⅛⅜⅝⅞]|(?:a |one |half )?(?:pinch|handful|bunch|dash)\b)/i;

/** Reads a recipe copied from a page or a book. The headings "Ingredients" and "Method" make it reliable. */
export function readPastedRecipe(pasted: string): RecipeText {
  const all = pasted.replace(/\u00a0/g, ' ').split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const recipe: RecipeText = { name: '', servings: null, proteinPerPortion: null, ingredients: [], steps: [] };
  const headed = all.some((line) => INGREDIENTS_HEADING.test(line)) || all.some((line) => METHOD_HEADING.test(line));
  let part: 'start' | 'ingredients' | 'steps' | 'end' = 'start';
  let waiting = '';
  for (const line of all) {
    const servings = SERVINGS_LINE.exec(line);
    const protein = /\bprotein\b\s*:?\s*(\d+(?:\.\d+)?)\s*g\b|\b(\d+(?:\.\d+)?)\s*g(?:rams)?\s+protein\b/i.exec(line);
    if (protein && line.length < 200) recipe.proteinPerPortion ??= readProtein(protein[1] ?? protein[2]);
    if (INGREDIENTS_HEADING.test(line)) { part = 'ingredients'; continue; }
    if (METHOD_HEADING.test(line)) { part = 'steps'; continue; }
    if (part !== 'start' && END_HEADING.test(line)) { part = 'end'; continue; }
    if (servings && line.length < 60) { recipe.servings ??= readServings(servings[1] ?? servings[2]); continue; }
    if (part === 'end' || PAGE_FURNITURE.test(line)) continue;
    if (part === 'start') {
      if (!recipe.name && !STARTS_WITH_AMOUNT.test(line)) { recipe.name = line.slice(0, 200); continue; }
      if (headed) continue; // the introduction
    }
    const isIngredient = part === 'ingredients' || (!headed && line.length < 120 && STARTS_WITH_AMOUNT.test(line) && !/^\d{1,2}[.)]\s/.test(line));
    if (!isIngredient) {
      const step = withoutNumber(line);
      if (step && !/^\d{1,2}$/.test(step)) recipe.steps.push(step);
    } else if (/^[\d\s./½⅓⅔¼¾⅛⅜⅝⅞-]+$/.test(line)) waiting = line; // the amount was copied onto its own line
    else if (/^[^\d]{2,60}:$/.test(line)) continue; // a heading such as "For the sauce:"
    else { recipe.ingredients.push(`${waiting} ${line}`.trim()); waiting = ''; }
  }
  return recipe;
}
