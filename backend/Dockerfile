# Multi-stage build: deps cached separately from source so code-only
# changes don't trigger npm reinstall.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Run as the unprivileged 'node' user that ships with the official image.
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src

USER node

# Liveness probe — hits /api/health which is a cheap SELECT 1 in this codebase.
# Note: requires curl in alpine; use wget which is built in.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:3000/api/health || exit 1

EXPOSE 3000
CMD ["node", "src/index.js"]
