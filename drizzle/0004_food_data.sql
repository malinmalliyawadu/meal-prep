CREATE TABLE "food_measures" (
	"food_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"label" text NOT NULL,
	"grams" numeric,
	"density" numeric,
	CONSTRAINT "food_measures_food_id_position_pk" PRIMARY KEY("food_id","position")
);
--> statement-breakpoint
CREATE TABLE "food_nutrients" (
	"food_id" uuid NOT NULL,
	"nutrient" text NOT NULL,
	"amount" numeric NOT NULL,
	"unit" text NOT NULL,
	"kind" text NOT NULL,
	"source_code" text DEFAULT '' NOT NULL,
	CONSTRAINT "food_nutrients_food_id_nutrient_pk" PRIMARY KEY("food_id","nutrient"),
	CONSTRAINT "food_nutrients_amount_valid" CHECK ("food_nutrients"."amount" >= 0),
	CONSTRAINT "food_nutrients_kind_valid" CHECK ("food_nutrients"."kind" in ('value', 'presumed_zero', 'below_detection', 'trace', 'partial', 'uncertain'))
);
--> statement-breakpoint
CREATE TABLE "food_sources" (
	"key" text PRIMARY KEY NOT NULL,
	"release" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_sources_key_valid" CHECK ("food_sources"."key" in ('nzfcd', 'usda_sr'))
);
--> statement-breakpoint
CREATE TABLE "foods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"source_food_id" text NOT NULL,
	"release" text NOT NULL,
	"name" text NOT NULL,
	"other_names" text DEFAULT '' NOT NULL,
	"food_group" text NOT NULL,
	"edible_percent" numeric,
	"search_text" text NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "foods_edible_valid" CHECK ("foods"."edible_percent" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "retention_factors" (
	"source" text NOT NULL,
	"classification" text NOT NULL,
	"method" text NOT NULL,
	"component" text NOT NULL,
	"factor" numeric NOT NULL,
	CONSTRAINT "retention_factors_source_classification_method_component_pk" PRIMARY KEY("source","classification","method","component"),
	CONSTRAINT "retention_factors_valid" CHECK ("retention_factors"."factor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "food_measures" ADD CONSTRAINT "food_measures_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_nutrients" ADD CONSTRAINT "food_nutrients_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_source_food_sources_key_fk" FOREIGN KEY ("source") REFERENCES "public"."food_sources"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retention_factors" ADD CONSTRAINT "retention_factors_source_food_sources_key_fk" FOREIGN KEY ("source") REFERENCES "public"."food_sources"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "foods_source_id" ON "foods" USING btree ("source","source_food_id");