# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# next build only needs the variables env.ts validates at import time
RUN DATABASE_URL=postgres://build:build@localhost:5432/build \
    ROOT_DOMAIN=localhost APP_URL=http://localhost \
    BETTER_AUTH_SECRET=build-time-placeholder-secret \
    npm run build
# Standalone-friendly CLI bundles: migrator and ops scripts as plain JS
RUN mkdir -p /out/scripts \
 && for f in src/server/db/migrate.ts:/out/migrate.js \
             scripts/create-superadmin.ts:/out/scripts/create-superadmin.js \
             scripts/seed-demo.ts:/out/scripts/seed-demo.js; do \
      npx esbuild "${f%%:*}" --bundle --platform=node --target=node22 --format=cjs \
        --external:pg-native --tsconfig=tsconfig.json --outfile="${f##*:}" || exit 1; \
    done

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/data/uploads
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs \
 && mkdir -p /data/uploads && chown -R nextjs:nodejs /data
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle
COPY --from=builder --chown=nextjs:nodejs /out/migrate.js ./migrate.js
COPY --from=builder --chown=nextjs:nodejs /out/scripts ./scripts
COPY --chown=nextjs:nodejs docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh
USER nextjs
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
