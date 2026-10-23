FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/packages/executor/package.json ./packages/executor/package.json
COPY --from=build /app/packages/executor/dist ./packages/executor/dist
COPY --from=build /app/packages/library/package.json ./packages/library/package.json
COPY --from=build /app/packages/library/dist ./packages/library/dist
COPY --from=build /app/packages/library/dataset ./packages/library/dataset
EXPOSE 3000
CMD ["node", "apps/server/dist/index.js"]
