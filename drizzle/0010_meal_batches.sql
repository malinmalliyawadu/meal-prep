CREATE TABLE "batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipe_id" uuid NOT NULL,
	"cook_log_id" uuid,
	"portions_made" integer NOT NULL,
	"correction" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "batches_cook_log_id_unique" UNIQUE("cook_log_id"),
	CONSTRAINT "batches_portions_positive" CHECK ("batches"."portions_made" > 0)
);
--> statement-breakpoint
CREATE TABLE "meal_plans" (
	"meal" text PRIMARY KEY NOT NULL,
	"current_batch_id" uuid,
	"next_batch_id" uuid,
	"settled_to" date NOT NULL,
	CONSTRAINT "meal_plans_meal_valid" CHECK ("meal_plans"."meal" in ('lunch', 'dinner')),
	CONSTRAINT "meal_plans_different" CHECK ("meal_plans"."current_batch_id" <> "meal_plans"."next_batch_id")
);
--> statement-breakpoint
CREATE TABLE "meal_records" (
	"date" date NOT NULL,
	"meal" text NOT NULL,
	"status" text NOT NULL,
	"batch_id" uuid,
	"assumed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "meal_records_date_meal_pk" PRIMARY KEY("date","meal"),
	CONSTRAINT "meal_records_meal_valid" CHECK ("meal_records"."meal" in ('lunch', 'dinner')),
	CONSTRAINT "meal_records_status_valid" CHECK ("meal_records"."status" in ('eaten', 'swapped', 'skipped')),
	CONSTRAINT "meal_records_batch_given" CHECK (("meal_records"."status" = 'skipped') = ("meal_records"."batch_id" is null))
);
--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batches" ADD CONSTRAINT "batches_cook_log_id_cook_logs_id_fk" FOREIGN KEY ("cook_log_id") REFERENCES "public"."cook_logs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_current_batch_id_batches_id_fk" FOREIGN KEY ("current_batch_id") REFERENCES "public"."batches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_next_batch_id_batches_id_fk" FOREIGN KEY ("next_batch_id") REFERENCES "public"."batches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_records" ADD CONSTRAINT "meal_records_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "batches_recipe" ON "batches" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX "meal_records_batch" ON "meal_records" USING btree ("batch_id");