import { describe, expect, it } from 'vitest';
import { parseFoodFiles, parseUsda, readCsv, valueKind } from '../src/domain/food-files';

// Made-up foods in the real file layout. The real data may not be copied into this repository.
const file = (...rows: string[]) => ['© Copyright', ...rows].join('\r\n') + '\r\n';
const DATA = 'FoodID~Component Identifier~Value~Unit Code~Matrix Unit Code~Source Code~Value Type Code~Acquisition Type Code~Method Type Code~Method Indicator Code';
const NAME = 'FoodID~Food Name~Short Food Name~AlternativeNames~Food Description~Edible portion (%)~Generic Name~Kind~Part~State~Grade~Maturity~Scientific Name~Sampling Details~Component Message';
const CSM = 'FoodID~Food Name~CSM~Measure~Density (g/cm3)';
const NRF = 'Nutrient Retention Factor Classification~Preparation Method~Component Identifier~Nutrient Retention Factor';
const files = (data: string[]) => ({
  data: file(DATA, ...data), name: file(NAME, 'X9001~Test root, raw~Test root~Pretend root~~87~~~~~~~~~'),
  measures: file(CSM, 'X9001~Test root, raw~1 root~120~', 'X9001~Test root, raw~1 cup (250 mL)~~0.5'), retention: file(NRF, 'VEGETABLE,ROOTS~BAKED~VITC~0.8'),
});

describe('FOODfiles', () => {
  it('copies values as they are and leaves missing ones out', () => {
    const { foods, retention } = parseFoodFiles(files(['X9001~FE~1.250~mg~W~z~~~~', 'X9001~ID~~µg~W~~~~~', 'X9001~F20D5N3~3~g~F~~~~~', 'X9001~ZZZ~1~g~W~~~~~']));
    expect(foods).toEqual([{
      id: 'X9001', name: 'Test root, raw', otherNames: 'Test root; Pretend root', group: 'Vegetables and pulses', ediblePercent: '87',
      values: [{ nutrient: 'iron', amount: '1.250', unit: 'mg', kind: 'value', code: 'source z' }],
      measures: [{ label: '1 root', grams: '120', density: null }, { label: '1 cup (250 mL)', grams: null, density: '0.5' }],
    }]);
    expect(retention).toEqual([{ classification: 'VEGETABLE,ROOTS', method: 'BAKED', component: 'VITC', factor: '0.8' }]);
  });
  it.each([['a changed unit', 'X9001~FE~1~µg~W~~~~~'], ['text instead of a number', 'X9001~FE~<1~mg~W~~~~~'], ['a food with no name', 'X9002~FE~1~mg~W~~~~~']])('stops at %s', (_, row) => {
    expect(() => parseFoodFiles(files([row]))).toThrow();
  });
  it('stops if the columns have moved', () => {
    expect(() => parseFoodFiles({ ...files([]), data: file(DATA.replace('Value~Unit Code', 'Unit Code~Value')) })).toThrow('expected column 3');
  });
  it.each([
    ['0', 'cp', '', '', 'presumed_zero'], ['0', '', 'LZ', 'U', 'presumed_zero'], ['0', 'z', '', '', 'value'], ['0', '', 'BE', 'A', 'value'],
    ['0', 'clz', '', '', 'below_detection'], ['0', '', 'BL', 'A', 'below_detection'], ['0', '', 'BLX', 'A', 'below_detection'], ['0', '', 'BQ', 'A', 'below_detection'],
    ['0', '', 'TR', '', 'trace'], ['4', '', 'BE', 'RX', 'partial'], ['4', '', 'BE', 'RN', 'value'],
    ['4', 'xz', '', '', 'uncertain'], ['0', '', 'UD', '', 'uncertain'], ['0', '', 'X', '', 'uncertain'], ['4', '', 'X', '', 'value'], ['4', 'cp', '', '', 'value'],
  ])('reads %s with source "%s", type "%s", method "%s" as %s', (amount, source, type, method, kind) => {
    expect(valueKind({ amount, source, type, method })).toBe(kind);
  });
});

describe('USDA', () => {
  const usda = {
    nutrients: '"id","name","unit_name"\n"1185","Vitamin K (phylloquinone)","UG"\n', categories: '"id","description"\n"11","Test plants"\n', units: '"id","name"\n"1000","cup"\n"9999","undetermined"\n',
    derivations: '"id","code"\n"1","A"\n"68","Z"\n', food: '"fdc_id","description","food_category_id"\n"1","Leaf, ""test""","11"\n"2","Meat, test","11"\n"3","No vitamin K, test","11"\n',
    foodNutrients: '"id","fdc_id","nutrient_id","amount","derivation_id"\n"1","1","1185","12.5","1"\n"2","2","1185","0","68"\n"3","3","1003","9","1"\n"4","3","1185","","1"\n',
    portions: '"id","fdc_id","amount","measure_unit_id","portion_description","modifier","gram_weight"\n"1","1","1","1000","","chopped","30"\n"2","1","1","9999","","leaf","4"\n',
  };
  it('takes vitamin K only, and leaves out foods without it', () => {
    expect(parseUsda(usda).foods.map((food) => [food.id, food.name, food.values, food.measures])).toEqual([
      ['1', 'Leaf, "test"', [{ nutrient: 'vitamin_k', amount: '12.5', unit: 'µg', kind: 'value', code: 'derivation A' }], [{ label: '1 cup chopped', grams: '30', density: null }, { label: '1 leaf', grams: '4', density: null }]],
      ['2', 'Meat, test', [{ nutrient: 'vitamin_k', amount: '0', unit: 'µg', kind: 'presumed_zero', code: 'derivation Z' }], []],
    ]);
  });
  it('stops if the nutrient id means something else', () => {
    expect(() => parseUsda({ ...usda, nutrients: '"id","name","unit_name"\n"1185","Iron","MG"\n' })).toThrow('not vitamin K');
  });
  it('reads empty and quoted CSV values', () => {
    expect([...readCsv('"a","b","c"\r\n"1","","x, ""y"""\r\n2,,\r\n')]).toEqual([{ a: '1', b: '', c: 'x, "y"' }, { a: '2', b: '', c: '' }]);
  });
});
