FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/package.json
COPY apps/gateway/package.json apps/gateway/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY packages/core packages/core
COPY apps/gateway apps/gateway
RUN npm run build -w @mcp-gate/core && npm run build -w @mcp-gate/gateway

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/package.json
COPY apps/gateway/package.json apps/gateway/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --omit=dev
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/apps/gateway/dist apps/gateway/dist
COPY apps/gateway/src/db/migrations apps/gateway/dist/db/migrations
WORKDIR /app/apps/gateway
EXPOSE 3000 3001
CMD ["node", "dist/main.js"]
