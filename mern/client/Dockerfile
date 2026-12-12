# ==============================================================================
# Yatra Sahayak — React Vite Frontend Dockerfile
# Multi-stage build producing an optimized Nginx container.
# ==============================================================================

# Stage 1: Build the Vite production bundle
FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Build production assets to /app/dist
RUN npm run build

# Stage 2: Serve through high-performance Nginx
FROM nginx:alpine AS runner

# Copy custom Nginx configuration with SPA fallback & API proxy
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy compiled static assets from builder
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
