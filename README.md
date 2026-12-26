# Meal prep

A private recipe and meal-prep site for one person, with an MCP server so Claude can use the same data.

## Run it locally

You need Node 24 or newer and Postgres 15 or newer.

1. `npm install`
2. `createdb meal_prep`
3. `cp .env.example .env`, then fill it in. Generate the secret with `openssl rand -base64 32`.
4. `npm run db:migrate && npm run user:create && npm run db:seed`
5. `npm run dev`, then open http://localhost:3000 and sign in with `OWNER_EMAIL` and `OWNER_PASSWORD`.

| Command | What it does |
|---|---|
| `npm test` | Runs all tests. Creates its own `meal_prep_test_*` databases. Set `TEST_POSTGRES_URL` if Postgres is not on localhost:5432. |
| `npm run typecheck` | Checks types |
| `npm run food:pack` | Packs the downloaded food databases into one file to upload |
| `npm run db:generate` | Writes a migration after you change `src/db/schema.ts` |

## Deploy on Coolify

1. Add a **PostgreSQL** resource and copy its internal URL.
2. Add an **application** from this repository. Set the build pack to **Dockerfile** and the port to **3000**.
3. Set the domain with `https://`. Claude can only connect to a public HTTPS address on port 443.
4. Add every variable from `.env.example`. `APP_URL` must match the domain exactly, with no trailing slash.
5. Set the health check path to `/api/health`, then deploy.

Each deploy runs new migrations before the app starts. If one fails, the app does not start, so the health check fails and the old version keeps running. The first deploy also creates your account and adds the five starting recipes.

Turn on scheduled backups for the Postgres resource. All your data is there.

**Before the deploy that adds batches, take a backup.** `drizzle/0010_meal_batches.sql` only adds tables. `drizzle/0011_rotation_without_weeks.sql` keeps the rotation order, starting from this week's recipe, or the one after if you have cooked or swapped it. It then removes week dates, week skips and swaps, and the prepped meals per day setting. Those can only come back from a backup. Everything else is kept. Past cooks do not become batches, so add what is in your fridge under **Batches**, then **Add leftovers**.

### Reset your password

Set a new `OWNER_PASSWORD`, redeploy, then run this in the container's terminal. It also signs out every device and disconnects Claude.

    node scripts/create-user.mjs --reset

Locally, use `npm run user:create -- --reset`.

## Connect Claude

Deploy first. Claude connects from Anthropic's servers, so it cannot reach `localhost`.

1. Open [claude.ai/customize/connectors](https://claude.ai/customize/connectors). Choose **Add**, then **Add custom connector**.
2. Enter `https://your-domain/mcp`. The exact address is in the site's Settings, under Claude.
3. For the sign-in method, choose **OAuth**, then **Claude's OAuth client (CIMD)**. Automatic registration is not supported.
4. Sign in to the site if asked, then choose **Connect**.
5. In a chat, open **+**, then **Connectors**, and switch it on. Ask "What's next in my rotation?"

Claude's Free plan allows one custom connector.

For Claude Code, run this, then sign in with `/mcp`:

    claude mcp add --transport http --scope user meal-prep https://your-domain/mcp

To end access, open Settings on the site and choose **Disconnect**. It works at once. Claude stays connected when you sign out of the site, and needs connecting again after 90 days without use.

| Tool | Changes data |
|---|---|
| `search_recipes`, `get_recipe`, `get_rotation`, `list_batches`, `get_shopping_list`, `get_cook_log`, `get_recipe_nutrition`, `get_nutrition_profile`, `search_foods` | No |
| `add_recipe`, `create_shopping_list`, `add_batch` | Adds a record |
| `log_cook` | Adds a cook and its batch. The same recipe on the same date returns the first one and adds nothing |
| `import_recipe` | Adds a draft. For a link you already have, it saves nothing and shows what it found |
| `update_recipe`, `update_rotation`, `set_meal_batch`, `mark_meal`, `correct_portions`, `update_shopping_list`, `match_ingredient`, `set_regular_food`, `set_supplement` | Yes, and returns the record before and after |

If connecting fails, check that `APP_URL` matches the domain exactly, and that both of these open without signing in:

- `https://your-domain/.well-known/oauth-protected-resource/mcp`
- `https://your-domain/.well-known/oauth-authorization-server/api/auth`

## Food data

Nutrition figures come from published food composition databases, stored in Postgres. No figure is ever written by an AI model.

- **New Zealand FOODfiles 2024** is the main source. Its [terms of use](https://www.foodcomposition.co.nz/terms) allow free use if the data is unaltered and credited.
- **USDA FoodData Central, SR Legacy** (public domain) is used for vitamin K only, because FOODfiles has it for 4% of foods.

**The data files are not in this repository, and must not be added to it.** FOODfiles limits copying. `food-data/` is ignored by Git. To load the data:

1. Download [FOODfiles 2024](https://www.foodcomposition.co.nz/foodfiles/) and the [SR Legacy CSV](https://fdc.nal.usda.gov/download-datasets/), and unpack both. On a Mac, `brew install msitools`, then `msiextract -C foodfiles foodfiles-2024-v1.msi`.
2. `npm run food:pack -- <FOODfiles folder> <USDA folder>`
3. Open Settings on the site, then **Food data**, and upload `food-data/food-data.json.gz`.

Uploading again replaces the values and keeps each food's id. A food that a newer release drops is hidden from search but keeps its values.

A nutrient with no row is missing, never zero. Each value also has a kind, taken from the source's own codes: `presumed_zero`, `below_detection`, `trace`, `partial` (calculated with an ingredient's value missing) or `uncertain` (the source has no confidence in it).

### Matching ingredients

Settings, then **Match ingredients**, lists every ingredient with a suggested food. Only the ones you confirm count towards nutrition. A choice is kept for every recipe. The canned form of an ingredient is matched separately from the fresh one.

**Foods and weights** on a recipe shows each amount in grams and where the weight came from. Weights are used in this order: your own, FOODfiles, then USDA. These are guesses, and are marked as guesses: a can with no size is 400 g, a handful is half a cup, and a pinch with no weight is 1/16 teaspoon. An amount with no weight is listed as not counted, never as zero.

### Nutrition per portion

Each recipe shows nutrients per portion and which ingredients they mostly come from. For each ingredient: grams eaten ÷ 100 × the food's value × the share left after cooking.

- **Coverage** is the lower of the share by weight and the share by number of ingredients. Below 80%, a figure is shown as "Not enough data". Values the source has no confidence in do not count.
- **Salt.** While salt or another salty ingredient is not counted, sodium is "Not enough data". For salt, so is iodine.
- **Cooking losses** come from FOODfiles' nutrient retention factors. Each food has a usual cooking method, marked as assumed, which you can change under **Foods and weights**. Where FOODfiles has no factor for a food cooked that way, the nearest one is used. Nothing is taken off where it publishes no loss, such as for protein, vitamin D and selenium.

The sums are in `src/domain/nutrition.ts` and the cooking methods are in `src/domain/cooking.ts`. One recipe in `tests/food-data.test.ts` is checked against figures worked out by hand from the source files.

The suggestion wording is in `src/domain/food-match.ts` and the weights are in `src/domain/food-weight.ts`.

### Daily targets

Settings, then **Nutrition targets**, takes your date of birth, sex and an optional protein target of your own. The **Daily targets** page then lists each official figure with its limit, its source and the date it was checked.

The figures are the [Nutrient Reference Values for Australia and New Zealand](https://www.eatforhealth.gov.au/nutrient-reference-values), for adults who are not pregnant or breastfeeding. They are in the `nutrient_targets` table, filled in by `drizzle/0007_nutrient_targets.sql`. Iodine, selenium, sodium and vitamin B6 were revised in 2026 and use different age groups from the rest. To change a figure, check its source page, write a new migration and update `tests/targets.test.ts`.

A limit is not always for everything you eat. Magnesium counts supplements only, vitamin A counts retinol only, folate counts folic acid only and niacin counts nicotinic acid only. Vitamin C has a suggested maximum, not an official limit. Sodium has an amount to stay under.

### Regular foods and supplements

Settings, then **Regular foods and supplements**, holds what you have besides your meal prep. Amounts are averaged over a week.

- **Foods** use the same database and rules as recipe ingredients. A measure such as "1 cup" keeps the database's weight and food id beside it.
- **Supplements** hold the amounts on the label. The form matters: folic acid counts for more than folate in food, and beta-carotene for less than retinol. These conversions are in `src/domain/supplements.ts`, copied from the Nutrient Reference Values pages.
- **Limits** are checked against foods and supplements together, or supplements alone where the limit says so. If the label does not give the form, it is treated as the form the limit covers.
- **One meal's share** is 33% of the day unless you change it. Recipe pages compare a portion with that share. Nothing is called likely low until you tick "This covers most of what I eat".

"Stop counting this" keeps the entry, so you can count it again.

### Nutrition page

**Nutrition** shows an average day across this week or the whole rotation. This week is the average of its seven days. Each day is the actual lunch and dinner portions, or the planned ones for meals still to come, plus an average day of regular foods and supplements. Days with a planned meal are labelled. Choose a day to see it alone. The whole rotation counts two portions a day. The rules are in `src/services/average-day.ts` and `src/domain/gaps.ts`.

- **Before you tick "This covers most of what I eat"**, it compares an average meal with one meal's share and never says likely low.
- **Likely low** is below the average need (EAR), or below the adequate intake (AI) where there is no EAR, which is marked as weaker evidence. Being under a target you set yourself is listed apart.
- **Not enough data** is anything based on less than 80% of your food. A recipe with no ingredients lowers every figure's coverage, and so does a meal that was skipped, not recorded or has no batch. They are missing, not zero.
- **Suggestions** come from a fixed list of everyday foods in `src/domain/food-ideas.ts`, which holds only names, amounts and FOODfiles ids. The effect is worked out from the database. A food is left out if it would take you over a limit, or if you already eat it.
- **Different plants** are named from each confirmed food in `src/domain/plants.ts`. There is no official way to count them.

### Nutrition in Claude

The nutrition tools give the same figures as the site, with their unit, target, coverage and source. Below 80% coverage a figure is left empty, not zero. Claude is told to use only these figures, never its own, and to ask before confirming a food match.

`set_regular_food` and `set_supplement` change only what is given. They also say which limits an average day across the rotation is over. Cooking methods, your own weights, daily targets and "This covers most of what I eat" can only be changed on the site.

## How it fits together

- `src/services` holds every rule. Pages and MCP tools both use it, and nothing else changes app data.
- `src/mcp` holds the tools and the token check for `/mcp`.
- `src/domain` holds units, scaling, NZ names, aisles and dish colours, with no database access.
- `src/proxy.ts` redirects signed-out visitors, and every page and action also checks the session itself. Only the sign-in page, its API, the health check, icons and the two addresses that tell Claude how to sign in load without signing in. `/mcp` needs a token.
- Recipes and cook log entries are archived, never deleted.

## How import works

Import reads the schema.org recipe data that most recipe sites publish. On the site you check everything before it is saved. Claude saves a draft, which you approve on the site or in chat. If you already have a recipe from that link, import fills in that recipe and keeps your name, tweaks and tags.

- **Paste instead** when a site blocks import, needs a subscription or has no recipe data. The app never works around a block. It does not open NYT pages at all, and refuses any page marked as not free to read.
- **Amounts:** a range such as "3-4 cloves" uses the larger amount. Cups count as 250 mL. The original line stays beside each ingredient while you check it.
- **Aisles and pantry staples** are guesses for new ingredients. Ones you have used before keep your settings.
- **Safety:** pages are fetched over HTTPS only, from public addresses only. The address is checked and then used for the connection, and each redirect is checked again. There are limits on time (15 seconds) and size (5 MB).

## How batches and meals work

The rules are in `src/services/batches.ts` and `src/domain/meals.ts`.

- **Portions left** is never stored. It is the portions made, less the meals eaten from the batch, plus or minus your corrections. Correcting a past day corrects the count.
- **Each meal** has a current batch and an optional next one. When the current batch runs out, the next takes over. If lunch and dinner share the last portion, lunch gets it.
- **A day that passes without a mark counts as eaten**, and shows as "Assumed eaten". Nothing runs at midnight: past days are worked out when you look, and saved with your next change.
- **Switch** changes a meal from now on. **Just today** swaps one meal and leaves the plan alone. **Skip** uses no portion.
- **The day to cook** is the first day your batches cannot cover, counting ones you have not chosen yet. If lunch is the gap, it is the day before.
- **The rotation** is the order to cook in. Cooking or skipping a recipe moves it to the back. Filling in an older cook, or adding leftovers, does not.

A recipe in the rotation cannot be archived or turned back into a draft until you take it out.

## How shopping lists add up

Each batch is scaled to its portions, then lines for the same ingredient are added together. Teaspoons, tablespoons and millilitres combine because they convert exactly. Grams and millilitres of one thing stay as two lines. Things you buy whole round up. A list is a copy, so editing a recipe later never changes it.

Ticks save on the phone first and are sent when there is signal. The page must already be open: it cannot load for the first time with no signal.

## Decisions

- Lunch and dinner are one portion each, every day, from any batch. Days change at midnight, NZ time.
- The rotation is not tied to dates.
- The same recipe on the same date is one cook. For a double batch, change its portions.
- A recipe under 35 g protein shows the gap. Nothing is changed for you.
- `import_recipe` saves a draft. Drafts stay out of the rotation and shopping lists until approved.
- Grams and millilitres of the same item stay on separate shopping lines.
- OAuth accepts only Claude's published client identity (CIMD) and Claude's callback addresses.
