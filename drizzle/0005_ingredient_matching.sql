CREATE TABLE "ingredient_foods" (
	"ingredient_id" uuid NOT NULL,
	"canned" boolean DEFAULT false NOT NULL,
	"food_id" uuid,
	"usda_food_id" uuid,
	"weighed_as" text DEFAULT 'ready' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_foods_ingredient_id_canned_pk" PRIMARY KEY("ingredient_id","canned"),
	CONSTRAINT "ingredient_foods_weighed_valid" CHECK ("ingredient_foods"."weighed_as" in ('bought', 'ready'))
);
--> statement-breakpoint
CREATE TABLE "ingredient_weights" (
	"ingredient_id" uuid NOT NULL,
	"unit" text NOT NULL,
	"grams" numeric(12, 4) NOT NULL,
	"guess" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingredient_weights_ingredient_id_unit_pk" PRIMARY KEY("ingredient_id","unit"),
	CONSTRAINT "ingredient_weights_grams_positive" CHECK ("ingredient_weights"."grams" > 0),
	CONSTRAINT "ingredient_weights_unit_valid" CHECK ("ingredient_weights"."unit" in ('each', 'ml', 'tsp', 'tbsp', 'clove', 'can', 'bunch', 'slice', 'sprig', 'pinch', 'handful', 'packet'))
);
--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD COLUMN "optional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD COLUMN "include_optional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD COLUMN "share_eaten" numeric(12, 4) DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredient_foods" ADD CONSTRAINT "ingredient_foods_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_foods" ADD CONSTRAINT "ingredient_foods_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_foods" ADD CONSTRAINT "ingredient_foods_usda_food_id_foods_id_fk" FOREIGN KEY ("usda_food_id") REFERENCES "public"."foods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ingredient_weights" ADD CONSTRAINT "ingredient_weights_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_share_valid" CHECK ("recipe_ingredients"."share_eaten" between 0 and 100);--> statement-breakpoint
UPDATE "recipe_ingredients" SET "optional" = true WHERE "note" ~* '\moptional\M' OR "original_text" ~* '\moptional\M';
