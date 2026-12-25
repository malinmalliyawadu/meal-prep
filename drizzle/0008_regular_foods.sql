CREATE TABLE "regular_foods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"food_id" uuid NOT NULL,
	"usda_food_id" uuid,
	"quantity" numeric(12, 4) NOT NULL,
	"measure" text,
	"measure_grams" numeric DEFAULT 1 NOT NULL,
	"measure_from" text DEFAULT '' NOT NULL,
	"guess" boolean DEFAULT false NOT NULL,
	"times_per_week" numeric(12, 4) NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regular_foods_amounts_positive" CHECK ("regular_foods"."quantity" > 0 and "regular_foods"."measure_grams" > 0 and "regular_foods"."times_per_week" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplement_nutrients" (
	"supplement_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"nutrient" text NOT NULL,
	"amount" numeric NOT NULL,
	"unit" text NOT NULL,
	"form" text,
	CONSTRAINT "supplement_nutrients_supplement_id_position_pk" PRIMARY KEY("supplement_id","position"),
	CONSTRAINT "supplement_nutrients_amount_positive" CHECK ("supplement_nutrients"."amount" > 0),
	CONSTRAINT "supplement_nutrients_nutrient_valid" CHECK ("supplement_nutrients"."nutrient" in ('calcium', 'iron', 'magnesium', 'zinc', 'potassium', 'sodium', 'selenium', 'iodine', 'vitamin_a', 'vitamin_c', 'vitamin_d', 'vitamin_e', 'vitamin_k', 'thiamin', 'riboflavin', 'niacin', 'vitamin_b6', 'vitamin_b12', 'folate', 'ala', 'epa', 'dpa', 'dha', 'protein', 'fibre')),
	CONSTRAINT "supplement_nutrients_unit_valid" CHECK ("supplement_nutrients"."unit" in ('g', 'mg', 'µg', 'IU')),
	CONSTRAINT "supplement_nutrients_form_valid" CHECK ("supplement_nutrients"."form" in ('retinol', 'beta_carotene', 'folic_acid', 'other_folate', 'nicotinamide', 'nicotinic_acid', 'd_alpha', 'd_alpha_acetate', 'd_alpha_succinate', 'dl_alpha', 'dl_alpha_acetate'))
);
--> statement-breakpoint
CREATE TABLE "supplements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"times_per_week" numeric(12, 4) NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplements_times_positive" CHECK ("supplements"."times_per_week" > 0)
);
--> statement-breakpoint
ALTER TABLE "nutrition_profile" ADD COLUMN "meal_share" numeric(12, 4) DEFAULT 33 NOT NULL;--> statement-breakpoint
ALTER TABLE "nutrition_profile" ADD COLUMN "covers_most" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "regular_foods" ADD CONSTRAINT "regular_foods_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regular_foods" ADD CONSTRAINT "regular_foods_usda_food_id_foods_id_fk" FOREIGN KEY ("usda_food_id") REFERENCES "public"."foods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplement_nutrients" ADD CONSTRAINT "supplement_nutrients_supplement_id_supplements_id_fk" FOREIGN KEY ("supplement_id") REFERENCES "public"."supplements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nutrition_profile" ADD CONSTRAINT "nutrition_profile_share_valid" CHECK ("nutrition_profile"."meal_share" > 0 and "nutrition_profile"."meal_share" <= 100);