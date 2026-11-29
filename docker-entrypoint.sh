#!/bin/sh
set -e

# Ensure wrangler config / log directory exists in container
mkdir -p /root/.config/.wrangler /tmp/.wrangler

# If custom command arguments are provided, execute them directly
if [ $# -gt 0 ]; then
    exec "$@"
fi

echo "Applying pending D1 migrations (local)..."
if command -v pnpm >/dev/null 2>&1; then
    echo "y" | pnpm exec wrangler d1 migrations apply api --local -y || true
else
    echo "y" | npx wrangler d1 migrations apply api --local -y || true
fi

# Optional: seed admin if ADMIN_EMAIL and ADMIN_PASSWORD are provided
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PASSWORD" ]; then
    echo "Checking/upserting default admin user..."
    node scripts/create-admin.js || echo "Admin creation step skipped or already exists."
fi

# Optional: seed portfolio data if SEED_DATA=true
if [ "$SEED_DATA" = "true" ] || [ "$SEED_DATA" = "1" ]; then
    echo "Seeding portfolio data..."
    node scripts/seed-data.js || echo "Seed step skipped or already exists."
fi

WRANGLER_FLAGS="--ip 0.0.0.0 --port 8787"

# If CLOUDFLARE_API_TOKEN is not configured, run with --local to prevent
# wrangler from crashing on remote AI binding proxy in non-interactive mode.
if [ -z "$CLOUDFLARE_API_TOKEN" ] || [ "$CLOUDFLARE_API_TOKEN" = "# ★ secret" ]; then
    echo "CLOUDFLARE_API_TOKEN not set; running with --local to disable remote AI proxy..."
    WRANGLER_FLAGS="$WRANGLER_FLAGS --local"
fi

# Database driver for this container. wrangler.jsonc sets DB_DRIVER="turso" for
# production, and `wrangler dev` does not turn the container's environment
# (env_file: .env) into worker variables, so without this the container would
# run with "turso" and no credentials and fail on every request. Default to the
# local D1 volume; DB_DRIVER=turso in .env opts into Turso with its credentials.
DB_DRIVER_VALUE="${DB_DRIVER:-d1}"
WRANGLER_FLAGS="$WRANGLER_FLAGS --var DB_DRIVER:$DB_DRIVER_VALUE"
if [ "$DB_DRIVER_VALUE" = "turso" ]; then
    if [ -z "$TURSO_DATABASE_URL" ] || [ -z "$TURSO_AUTH_TOKEN" ]; then
        echo "DB_DRIVER=turso needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env" >&2
        exit 1
    fi
    WRANGLER_FLAGS="$WRANGLER_FLAGS --var TURSO_DATABASE_URL:$TURSO_DATABASE_URL --var TURSO_AUTH_TOKEN:$TURSO_AUTH_TOKEN"
fi
echo "Database driver: $DB_DRIVER_VALUE"

echo "Starting Wrangler dev server ($(echo "$WRANGLER_FLAGS" | sed 's/TURSO_AUTH_TOKEN:[^ ]*/TURSO_AUTH_TOKEN:***/'))..."
if command -v pnpm >/dev/null 2>&1; then
    exec pnpm exec wrangler dev $WRANGLER_FLAGS
else
    exec npx wrangler dev $WRANGLER_FLAGS
fi
