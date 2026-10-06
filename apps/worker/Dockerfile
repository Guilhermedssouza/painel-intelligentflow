# Build a partir da RAIZ do monorepo:
#   docker build -f apps/worker/Dockerfile -t intelligentflow-worker .
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter @intelligentflow/worker...
COPY packages/core packages/core
COPY apps/worker apps/worker
RUN pnpm --filter @intelligentflow/worker build

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
# Hoje o worker não tem dependência de runtime (core vai empacotado no dist).
# Quando entrar pg-boss/supabase-js, trocar por `pnpm deploy --prod` para levar o node_modules.
COPY --from=build /repo/apps/worker/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
