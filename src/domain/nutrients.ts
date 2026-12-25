/**
 * The nutrients we track. "nzfcd" is the component id in New Zealand FOODfiles and "usda" the nutrient id in FoodData Central.
 * Each component is the form the Australia and New Zealand reference values use, such as niacin equivalents.
 */
export const NUTRIENTS = {
  energy: { label: 'Energy', unit: 'kJ', nzfcd: 'ENERC_FSANZ2' },
  protein: { label: 'Protein', unit: 'g', nzfcd: 'PROT' },
  carbohydrate: { label: 'Carbohydrate, available', unit: 'g', nzfcd: 'CHOAVL_FSANZ' },
  fibre: { label: 'Dietary fibre', unit: 'g', nzfcd: 'FIBTG' },
  sugars: { label: 'Sugars', unit: 'g', nzfcd: 'SUGAR' },
  fat: { label: 'Fat, total', unit: 'g', nzfcd: 'FAT' },
  saturated_fat: { label: 'Saturated fat', unit: 'g', nzfcd: 'FASAT' },
  ala: { label: 'Omega-3 ALA', unit: 'g', nzfcd: 'F18D3N3' },
  epa: { label: 'Omega-3 EPA', unit: 'g', nzfcd: 'F20D5N3' },
  dpa: { label: 'Omega-3 DPA', unit: 'g', nzfcd: 'F22D5N3' },
  dha: { label: 'Omega-3 DHA', unit: 'g', nzfcd: 'F22D6N3' },
  calcium: { label: 'Calcium', unit: 'mg', nzfcd: 'CA' },
  iron: { label: 'Iron', unit: 'mg', nzfcd: 'FE' },
  magnesium: { label: 'Magnesium', unit: 'mg', nzfcd: 'MG' },
  zinc: { label: 'Zinc', unit: 'mg', nzfcd: 'ZN' },
  potassium: { label: 'Potassium', unit: 'mg', nzfcd: 'K' },
  sodium: { label: 'Sodium', unit: 'mg', nzfcd: 'NA' },
  selenium: { label: 'Selenium', unit: 'µg', nzfcd: 'SE' },
  iodine: { label: 'Iodine', unit: 'µg', nzfcd: 'ID' },
  vitamin_a: { label: 'Vitamin A (retinol equivalents)', unit: 'µg', nzfcd: 'VITA' },
  /** Kept because the vitamin A upper level covers retinol only. */
  retinol: { label: 'Retinol', unit: 'µg', nzfcd: 'RETOL' },
  vitamin_c: { label: 'Vitamin C', unit: 'mg', nzfcd: 'VITC' },
  vitamin_d: { label: 'Vitamin D', unit: 'µg', nzfcd: 'VITD' },
  vitamin_e: { label: 'Vitamin E (alpha-tocopherol equivalents)', unit: 'mg', nzfcd: 'VITE' },
  vitamin_k: { label: 'Vitamin K', unit: 'µg', nzfcd: 'VITK', usda: '1185' },
  thiamin: { label: 'Vitamin B1 (thiamin)', unit: 'mg', nzfcd: 'THIA' },
  riboflavin: { label: 'Vitamin B2 (riboflavin)', unit: 'mg', nzfcd: 'RIBF' },
  niacin: { label: 'Vitamin B3 (niacin equivalents)', unit: 'mg', nzfcd: 'NIAEQ' },
  vitamin_b6: { label: 'Vitamin B6', unit: 'mg', nzfcd: 'VITB6A' },
  vitamin_b12: { label: 'Vitamin B12', unit: 'µg', nzfcd: 'VITB12' },
  folate: { label: 'Folate (dietary folate equivalents)', unit: 'µg', nzfcd: 'FOLDFE' },
  /** Kept because the folate upper level covers added folic acid only. */
  folic_acid: { label: 'Folic acid, added', unit: 'µg', nzfcd: 'FOLAC' },
} as const satisfies Record<string, { label: string; unit: 'kJ' | 'g' | 'mg' | 'µg'; nzfcd: string; usda?: string }>;
export type Nutrient = keyof typeof NUTRIENTS;
export const NUTRIENT_KEYS = Object.keys(NUTRIENTS) as [Nutrient, ...Nutrient[]];

/**
 * How far to trust a value. A nutrient with no row at all is missing, which is never the same as zero.
 * - partial: the source calculated it with an ingredient's value missing, so the true figure may be higher.
 * - uncertain: the source says it has no confidence in the value.
 */
export const VALUE_KINDS = ['value', 'presumed_zero', 'below_detection', 'trace', 'partial', 'uncertain'] as const;
export type ValueKind = (typeof VALUE_KINDS)[number];
export const VALUE_KIND_LABELS: Record<ValueKind, string> = {
  value: '', presumed_zero: 'Presumed zero by the source', below_detection: 'Too little to detect', trace: 'Trace',
  partial: 'May be higher: the source was missing part of it', uncertain: 'The source has low confidence in this',
};

export const FOOD_SOURCES = {
  nzfcd: {
    name: 'New Zealand Food Composition Database', release: 'FOODfiles 2024 v1',
    citation: 'New Zealand Food Composition Database 2024. New Zealand FOODfiles™ 2024. The New Zealand Institute for Plant & Food Research Limited and Ministry of Health. https://www.foodcomposition.co.nz/foodfiles',
    termsUrl: 'https://www.foodcomposition.co.nz/terms',
  },
  usda_sr: {
    name: 'USDA FoodData Central, SR Legacy', release: 'April 2018',
    citation: 'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central. https://fdc.nal.usda.gov',
    termsUrl: 'https://fdc.nal.usda.gov/api-guide/',
  },
} as const;
export type FoodSource = keyof typeof FOOD_SOURCES;
export const FOOD_SOURCE_KEYS = Object.keys(FOOD_SOURCES) as [FoodSource, ...FoodSource[]];
