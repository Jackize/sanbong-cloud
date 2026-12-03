#!/bin/sh
set -e

# Apply pending SQL migrations (idempotent) before serving traffic.
node migrate.js

exec "$@"
