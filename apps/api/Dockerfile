# RepWatch NG API image (also used by worker, migrate and s3-init services).
# Build context is the monorepo root. Multi-stage with a frozen lockfile install.
FROM node:22-alpine AS builder
WORKDIR /repo
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json

# prisma generate and Nest build do not need a live database.
ENV DATABASE_URL=postgresql://repwatch:placeholder@db:5432/repwatch

RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @repwatch/shared build && \
    pnpm --filter @repwatch/api exec prisma generate && \
    pnpm --filter @repwatch/api build

FROM node:22-alpine AS runner
WORKDIR /repo
RUN corepack enable
COPY --from=builder /repo /repo
ENV NODE_ENV=production
EXPOSE 3001
# Default command is the API server. Compose overrides this for worker,
# migrate (prisma migrate deploy) and s3-init (init-buckets script).
CMD ["node", "apps/api/dist/main.js"]
