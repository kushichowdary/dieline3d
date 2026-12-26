# Stage 1: Build static bundle
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json bun.lock* ./
RUN npm install

COPY . .
RUN npm run build

# Stage 2: Minimal zero-dependency production runtime
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.mjs ./server.mjs

EXPOSE 3000
CMD ["node", "server.mjs"]
