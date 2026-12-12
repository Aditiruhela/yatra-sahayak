# ==============================================================================
# Yatra Sahayak — Express API Server Dockerfile
# Multi-stage production build running as non-root user.
# ==============================================================================

FROM node:20-alpine AS builder

WORKDIR /app

# Copy package dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy source code
COPY . .

# ── Runtime Stage ─────────────────────────────────────────────────────────────
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8000

# Security: Run as unprivileged node user
USER node

# Copy dependencies and application source from builder
COPY --chown=node:node --from=builder /app /app

EXPOSE 8000

# Container healthcheck
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:8000/api/health || exit 1

CMD ["node", "src/index.js"]
