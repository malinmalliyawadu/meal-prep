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
| `npm run db:generate` | Writes a migration after you change `src/db/schema.ts` |

## Deploy on Coolify

1. Add a **PostgreSQL** resource and copy its internal URL.
2. Add an **application** from this repository. Set the build pack to **Dockerfile** and the port to **3000**.
3. Set the domain with `https://`. Claude can only connect to a public HTTPS address on port 443.
4. Add every variable from `.env.example`. `APP_URL` must match the domain exactly, with no trailing slash.
5. Set the health check path to `/api/health`, then deploy.

Each deploy runs new migrations before the app starts. If one fails, the app does not start, so the health check fails and the old version keeps running. The first deploy also creates your account and adds the five starting recipes.

Turn on scheduled backups for the Postgres resource. All your data is there.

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
| `search_recipes`, `get_recipe`, `get_rotation`, `get_shopping_list`, `get_cook_log` | No |
| `add_recipe`, `log_cook`, `create_shopping_list` | Adds a record |
| `import_recipe` | Adds a draft. For a link you already have, it saves nothing and shows what it found |
| `update_recipe`, `update_rotation`, `update_shopping_list` | Yes, and returns the record before and after |

If connecting fails, check that `APP_URL` matches the domain exactly, and that both of these open without signing in:

- `https://your-domain/.well-known/oauth-protected-resource/mcp`
- `https://your-domain/.well-known/oauth-authorization-server/api/auth`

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

## How the rotation counts weeks

`rotation_state` says which place in the order falls on which Monday, and every later week is counted from there. Skipping a week holds the order back by one. A swap belongs to its date and never moves the order. Saving a new order restarts the count from the current batch, so this week never changes by surprise. A recipe in the rotation, or in an upcoming swap, cannot be archived or turned back into a draft until you take it out.

## How shopping lists add up

Each batch is scaled to its portions, then lines for the same ingredient are added together. Teaspoons, tablespoons and millilitres combine because they convert exactly. Grams and millilitres of one thing stay as two lines. Things you buy whole round up. A list is a copy, so editing a recipe later never changes it.

Ticks save on the phone first and are sent when there is signal. The page must already be open: it cannot load for the first time with no signal.

## Decisions

- A weekly batch is one recipe. Weeks start on Monday, NZ time.
- Skipping a week pushes that batch to the next week.
- Reordering the rotation never changes this week's batch.
- A recipe under 35 g protein shows the gap. Nothing is changed for you.
- `import_recipe` saves a draft. Drafts stay out of the rotation and shopping lists until approved.
- Grams and millilitres of the same item stay on separate shopping lines.
- OAuth accepts only Claude's published client identity (CIMD) and Claude's callback addresses.
