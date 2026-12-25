#!/bin/sh
# Runs on every deploy. If a migration fails the app does not start,
# the health check never passes, and Coolify keeps the old version running.
set -e
node scripts/migrate.mjs
node scripts/create-user.mjs
node scripts/seed.mjs
exec node server.js
