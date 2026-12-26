-- The rotation stops following weeks and becomes the order to cook in.
-- It starts with this week's recipe, or the one after if this week's was cooked or swapped for something else.
WITH "week" AS (
	SELECT date_trunc('week', now() AT TIME ZONE 'Pacific/Auckland')::date AS "monday"
), "slots" AS (
	SELECT "id", "recipe_id", row_number() OVER (ORDER BY "position", "id")::int - 1 AS "place", count(*) OVER ()::int AS "total" FROM "rotation_slots"
), "due" AS (
	SELECT ("anchor"."place" + greatest(0, ("week"."monday" - "state"."anchor_week") / 7
		- (SELECT count(*)::int FROM "rotation_overrides" WHERE "kind" = 'skip' AND "week_start" >= "state"."anchor_week" AND "week_start" < "week"."monday"))) % "anchor"."total" AS "place",
		"week"."monday", "state"."anchor_week" <= "week"."monday" AS "started"
	FROM "rotation_state" "state" JOIN "slots" "anchor" ON "anchor"."id" = "state"."anchor_slot_id" CROSS JOIN "week"
), "first" AS (
	SELECT "due"."place" + CASE WHEN "due"."started" AND (
		EXISTS (SELECT 1 FROM "rotation_overrides" WHERE "week_start" = "due"."monday" AND "kind" = 'swap')
		OR EXISTS (SELECT 1 FROM "cook_logs" WHERE "cook_logs"."recipe_id" = "slots"."recipe_id" AND "archived_at" IS NULL AND "cooked_on" >= "due"."monday")
	) THEN 1 ELSE 0 END AS "place"
	FROM "due" JOIN "slots" ON "slots"."place" = "due"."place"
)
UPDATE "rotation_slots" SET "position" = ("slots"."place" - "first"."place" + "slots"."total") % "slots"."total"
FROM "slots", "first" WHERE "slots"."id" = "rotation_slots"."id";--> statement-breakpoint
ALTER TABLE "rotation_overrides" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rotation_state" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "rotation_overrides" CASCADE;--> statement-breakpoint
DROP TABLE "rotation_state" CASCADE;--> statement-breakpoint
ALTER TABLE "nutrition_profile" DROP CONSTRAINT "nutrition_profile_meals_valid";--> statement-breakpoint
ALTER TABLE "nutrition_profile" DROP COLUMN "meals_per_day";