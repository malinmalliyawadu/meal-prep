import { formatAmount, scaleQuantity } from '@/domain/units';
import type { Recipe } from '@/services/recipes';

export function IngredientList({ recipe, portions }: { recipe: Pick<Recipe, 'ingredients' | 'servings'>; portions: number }) {
  return (
    <ul className="ingredients">
      {recipe.ingredients.map((line, i) => (
        <li key={i}>
          <span className="amount">{formatAmount({ quantity: scaleQuantity(line.quantity, recipe.servings, portions), unit: line.unit })}</span>
          <span>{line.name}{line.note && <small>{line.note}</small>}</span>
        </li>
      ))}
    </ul>
  );
}
