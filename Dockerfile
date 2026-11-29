# Daari in one container. Starts with no keys: sign in as a guest, and features whose key is not set
# say so. Keys can be passed with an .env file (see .env.example and docker-compose.yml).

FROM node:24-slim AS build
WORKDIR /app
RUN npm install -g pnpm@11.11.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_PATH=/app/.data/daari.db
COPY --from=build --chown=node:node /app ./
# The app writes its cost log in /app, and the database and generated session secret in .data,
# which docker-compose.yml keeps in a volume.
RUN mkdir -p .data && chown node:node . .data
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
