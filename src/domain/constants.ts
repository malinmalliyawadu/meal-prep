/** In the order you walk a typical NZ supermarket. */
export const AISLES = [
  'fruit_veg', 'bakery', 'meat_fish', 'chilled', 'pantry', 'herbs_spices', 'international', 'frozen', 'drinks', 'other',
] as const;
export type Aisle = (typeof AISLES)[number];
export const AISLE_LABELS: Record<Aisle, string> = {
  fruit_veg: 'Fruit and veg', bakery: 'Bakery', meat_fish: 'Meat and fish', chilled: 'Dairy, eggs and chilled',
  pantry: 'Pantry', herbs_spices: 'Herbs and spices', international: 'International', frozen: 'Frozen',
  drinks: 'Drinks', other: 'Other',
};

/** Units as stored. No unit means a plain count: "2 onions". */
export const UNITS = ['g', 'ml', 'tsp', 'tbsp', 'clove', 'can', 'bunch', 'slice', 'sprig', 'pinch', 'handful', 'packet'] as const;
export type Unit = (typeof UNITS)[number];

export const RATINGS = ['love', 'good', 'ok', 'not_again'] as const;
export type Rating = (typeof RATINGS)[number];
export const RECIPE_STATUSES = ['draft', 'active'] as const;

export const DEFAULT_PORTIONS = 4;
/** Prepped meals eaten a day, until you set your own. */
export const DEFAULT_MEALS_PER_DAY = 2;
export const MAX_PORTIONS = 20;
export const PROTEIN_TARGET = { min: 35, max: 45 } as const;

/** Each dish owns one of these. Text contrast is checked in tests/domain.test.ts. */
export const COLOURS = {
  turmeric: { label: 'Turmeric', bg: '#F5B800', ink: '#2A1C00' },
  tomato: { label: 'Tomato', bg: '#C92F17', ink: '#FFF3EC' },
  spring_onion: { label: 'Spring onion', bg: '#23743A', ink: '#EFFFE4' },
  chilli: { label: 'Chilli', bg: '#8A1230', ink: '#FFE1DC' },
  soy: { label: 'Soy', bg: '#4C2314', ink: '#FFDFBC' },
  capsicum: { label: 'Capsicum', bg: '#F27A1A', ink: '#2B0F00' },
  lime: { label: 'Lime', bg: '#B9D03B', ink: '#1C2600' },
  prawn: { label: 'Prawn', bg: '#FA9C8C', ink: '#3B0B08' },
  aubergine: { label: 'Aubergine', bg: '#4C2670', ink: '#F4E5FF' },
  enamel: { label: 'Enamel blue', bg: '#254AA5', ink: '#E9EFFF' },
} as const;
export type Colour = keyof typeof COLOURS;
export const COLOUR_KEYS = Object.keys(COLOURS) as [Colour, ...Colour[]];
