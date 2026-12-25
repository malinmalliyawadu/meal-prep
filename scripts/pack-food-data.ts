import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { parseFoodFiles, parseUsda, type FoodPack } from '../src/domain/food-files';
import { FOOD_SOURCES } from '../src/domain/nutrients';

// Packs the downloaded files into one small file to upload in Settings. The values are copied as they are.
const [foodFilesDir, usdaDir] = process.argv.slice(2);
if (!foodFilesDir || !usdaDir) throw new Error('Use: npm run food:pack -- <unpacked FOODfiles folder> <unpacked USDA SR Legacy CSV folder>');

function reader(dir: string) {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' });
  return (name: string) => {
    const found = files.find((file) => basename(file) === name);
    if (!found) throw new Error(`${name} is not in ${dir}`);
    return readFileSync(join(dir, found), 'utf8');
  };
}
const nz = reader(foodFilesDir);
const usda = reader(usdaDir);

const pack: FoodPack = {
  format: 1,
  sources: [
    { source: 'nzfcd', release: FOOD_SOURCES.nzfcd.release, ...parseFoodFiles({ data: nz('Unabridged DATA.FT'), name: nz('NAME.FT'), measures: nz('CSM.FT'), retention: nz('NUTRIENT RETENTION FACTOR.FT') }) },
    { source: 'usda_sr', release: FOOD_SOURCES.usda_sr.release, ...parseUsda({
      food: usda('food.csv'), categories: usda('food_category.csv'), nutrients: usda('nutrient.csv'), foodNutrients: usda('food_nutrient.csv'),
      derivations: usda('food_nutrient_derivation.csv'), portions: usda('food_portion.csv'), units: usda('measure_unit.csv'),
    }) },
  ],
};
const out = 'food-data/food-data.json.gz';
mkdirSync('food-data', { recursive: true });
writeFileSync(out, gzipSync(JSON.stringify(pack)));
for (const { source, foods, retention } of pack.sources) {
  console.log(`${source}: ${foods.length} foods, ${foods.reduce((sum, food) => sum + food.values.length, 0)} values, ${foods.reduce((sum, food) => sum + food.measures.length, 0)} measures, ${retention.length} retention factors`);
}
console.log(`Saved ${out}. Upload it in Settings, under Food data.`);
