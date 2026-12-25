import { NUTRIENTS, type FoodSource, type Nutrient, type ValueKind } from './nutrients';

export type PackedValue = { nutrient: Nutrient; amount: string; unit: string; kind: ValueKind; code: string };
export type PackedMeasure = { label: string; grams: string | null; density: string | null };
export type PackedFood = { id: string; name: string; otherNames: string; group: string; ediblePercent: string | null; values: PackedValue[]; measures: PackedMeasure[] };
export type PackedRetention = { classification: string; method: string; component: string; factor: string };
export type FoodPack = {
  format: 1;
  sources: { source: FoodSource; release: string; foods: PackedFood[]; retention: PackedRetention[] }[];
};

/** Food chapters, from the first letter of a FoodID. Data manual, table 2. */
const CHAPTERS: Record<string, string> = {
  A: 'Bakery', B: 'Alcoholic drinks', C: 'Drinks', D: 'Breakfast cereals', E: 'Cereals', F: 'Dairy', G: 'Eggs', H: 'Takeaways and ready meals',
  J: 'Fats and oils', K: 'Fish', L: 'Fruit', M: 'Meat', N: 'Meat products', P: 'Salt, stock, herbs and spices', Q: 'Nuts and seeds', R: 'Recipes', S: 'Sauces', T: 'Shellfish',
  U: 'Snack foods', V: 'Soups', W: 'Sugar and sweets', X: 'Vegetables and pulses',
};

const NUMBER = /^\d+(?:\.\d+)?$/;
function number(text: string, where: string): string {
  if (!NUMBER.test(text)) throw new Error(`${where}: "${text}" is not a number`);
  return text;
}
const optionalNumber = (text: string | undefined, where: string) => (text?.trim() ? number(text.trim(), where) : null);

/** Reads a FOODfiles text file: a copyright line, a header line, then rows split by "~". Checks the columns are the ones we expect. */
export function readFoodFile(text: string, file: string, columns: string[]): string[][] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const header = lines[1]?.split('~') ?? [];
  columns.forEach((name, i) => { if (header[i]?.trim() !== name) throw new Error(`${file}: expected column ${i + 1} to be "${name}", found "${header[i] ?? 'nothing'}"`); });
  return lines.slice(2).map((line) => line.split('~'));
}

/** Source codes combine letters: p presumed zero, l below detection, x no confidence. New rows use value type codes instead. */
export function valueKind({ amount, source, type, method }: { amount: string; source: string; type: string; method: string }): ValueKind {
  const zero = Number(amount) === 0;
  if (source.includes('x') || type === 'UD' || (type === 'X' && zero)) return 'uncertain';
  if (method === 'RX') return 'partial';
  if (type === 'TR') return 'trace';
  if (type.startsWith('BL') || type === 'BQ' || (zero && source.includes('l'))) return 'below_detection';
  if (type === 'LZ' || (zero && source.includes('p'))) return 'presumed_zero';
  return 'value';
}

export function parseFoodFiles(files: { data: string; name: string; measures: string; retention: string }) {
  const foods = new Map<string, PackedFood>();
  for (const [id, name, shortName, alternatives, , edible] of readFoodFile(files.name, 'NAME.FT', ['FoodID', 'Food Name', 'Short Food Name', 'AlternativeNames', 'Food Description', 'Edible portion (%)'])) {
    foods.set(id!, {
      id: id!, name: name!.trim(), otherNames: [shortName, alternatives].map((text) => text!.trim()).filter((text) => text && text !== name!.trim()).join('; '),
      group: CHAPTERS[id![0]!] ?? 'Other', ediblePercent: optionalNumber(edible, `NAME.FT ${id}`), values: [], measures: [],
    });
  }
  const food = (id: string, file: string) => {
    const found = foods.get(id);
    if (!found) throw new Error(`${file}: food ${id} is not in NAME.FT`);
    return found;
  };

  const wanted = new Map<string, Nutrient>(Object.entries(NUTRIENTS).map(([key, { nzfcd }]) => [nzfcd, key as Nutrient]));
  const columns = ['FoodID', 'Component Identifier', 'Value', 'Unit Code', 'Matrix Unit Code', 'Source Code', 'Value Type Code', 'Acquisition Type Code', 'Method Type Code'];
  for (const [id, component, amount, unit, per, source, type, , method] of readFoodFile(files.data, 'DATA.FT', columns)) {
    const nutrient = wanted.get(component!);
    if (!nutrient || per !== 'W') continue; // W is per 100 g of edible portion
    if (unit !== NUTRIENTS[nutrient].unit) throw new Error(`DATA.FT ${id} ${component}: expected ${NUTRIENTS[nutrient].unit}, found ${unit}`);
    if (!amount) continue; // blank means missing, so it gets no row
    const code = [source && `source ${source}`, type && `type ${type}`, method && `method ${method}`].filter(Boolean).join(', ');
    food(id!, 'DATA.FT').values.push({ nutrient, amount: number(amount, `DATA.FT ${id} ${component}`), unit, kind: valueKind({ amount, source: source!, type: type!, method: method! }), code });
  }
  for (const [id, , label, grams, density] of readFoodFile(files.measures, 'CSM.FT', ['FoodID', 'Food Name', 'CSM', 'Measure'])) {
    food(id!, 'CSM.FT').measures.push({ label: label!.trim(), grams: optionalNumber(grams, `CSM.FT ${id}`), density: optionalNumber(density, `CSM.FT ${id}`) });
  }
  const retention = readFoodFile(files.retention, 'NUTRIENT RETENTION FACTOR.FT', ['Nutrient Retention Factor Classification', 'Preparation Method', 'Component Identifier', 'Nutrient Retention Factor'])
    .map(([classification, method, component, factor]) => ({ classification: classification!, method: method!, component: component!, factor: number(factor!, `NRF ${classification} ${method} ${component}`) }));
  return { foods: [...foods.values()], retention };
}

/** Reads quoted CSV. A quote inside a value is written twice. */
export function* readCsv(text: string): Generator<Record<string, string>> {
  let header: string[] | null = null;
  let row: string[] = [];
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
  while (field.lastIndex < text.length) {
    const found = field.exec(text);
    if (!found) throw new Error('The CSV file is not in the expected format');
    row.push(found[1] !== undefined ? found[1].replaceAll('""', '"') : found[2]!);
    if (found[3] === ',') continue;
    if (!header) header = row;
    else if (row.length > 1) yield Object.fromEntries(header.map((name, i) => [name, row[i] ?? '']));
    row = [];
  }
}

/** Takes vitamin K only, which FOODfiles has for few foods. A food without a vitamin K value is left out. */
export function parseUsda(files: { food: string; categories: string; nutrients: string; foodNutrients: string; derivations: string; portions: string; units: string }) {
  const id = NUTRIENTS.vitamin_k.usda;
  const nutrient = [...readCsv(files.nutrients)].find((row) => row.id === id);
  if (nutrient?.unit_name !== 'UG' || !/phylloquinone/i.test(nutrient.name ?? '')) throw new Error(`nutrient.csv: nutrient ${id} is not vitamin K in micrograms`);
  const lookup = (text: string, column: string) => new Map([...readCsv(text)].map((row) => [row.id!, row[column]!]));
  const [categories, derivations, units] = [lookup(files.categories, 'description'), lookup(files.derivations, 'code'), lookup(files.units, 'name')];
  const names = new Map([...readCsv(files.food)].map((row) => [row.fdc_id!, row]));

  const foods = new Map<string, PackedFood>();
  for (const row of readCsv(files.foodNutrients)) {
    if (row.nutrient_id !== id || !row.amount) continue;
    const about = names.get(row.fdc_id!);
    if (!about) throw new Error(`food_nutrient.csv: food ${row.fdc_id} is not in food.csv`);
    const derivation = derivations.get(row.derivation_id!) ?? '';
    foods.set(row.fdc_id!, {
      id: row.fdc_id!, name: about.description!, otherNames: '', group: categories.get(about.food_category_id!) ?? 'Other', ediblePercent: null, measures: [],
      values: [{ nutrient: 'vitamin_k', amount: number(row.amount, `USDA ${row.fdc_id}`), unit: 'µg', kind: derivation === 'Z' && Number(row.amount) === 0 ? 'presumed_zero' : 'value', code: derivation && `derivation ${derivation}` }],
    });
  }
  for (const row of readCsv(files.portions)) {
    const unit = units.get(row.measure_unit_id!);
    const label = [row.amount, unit === 'undetermined' ? '' : unit, row.portion_description, row.modifier].filter(Boolean).join(' ');
    foods.get(row.fdc_id!)?.measures.push({ label, grams: optionalNumber(row.gram_weight, `USDA portion ${row.id}`), density: null });
  }
  return { foods: [...foods.values()], retention: [] };
}
