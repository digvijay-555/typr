FROM node:20-slim AS builder
WORKDIR /app

COPY package*.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/server/package.json ./apps/server/package.json

RUN npm install --include=dev --workspace=@neontype/shared --workspace=@neontype/server --include-workspace-root

COPY packages/shared ./packages/shared
COPY apps/server ./apps/server

RUN npm run build:shared && npm run build -w @neontype/server

FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/server/package.json ./apps/server/package.json

RUN npm install --omit=dev --workspace=@neontype/shared --workspace=@neontype/server --include-workspace-root

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/server/dist ./apps/server/dist

EXPOSE 4000
CMD ["node", "apps/server/dist/index.js"]
