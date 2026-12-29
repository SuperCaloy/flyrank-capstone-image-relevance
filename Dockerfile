FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json tsconfig.json vitest.config.ts ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY migrations ./migrations
COPY config ./config
COPY corpus ./corpus
COPY eval ./eval
COPY public ./public
COPY src ./src
COPY scripts ./scripts
COPY tests ./tests
COPY README.md capstone.yaml EVIDENCE.md BUILDLOG.md .env.example LICENSE Dockerfile docker-compose.yml ./
RUN chown -R node:node /app
USER node
EXPOSE 3000
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/src/server.js"]
