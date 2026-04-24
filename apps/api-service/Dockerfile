FROM node:20-alpine AS base
WORKDIR /app

# Copy root package files
COPY package.json ./

# Copy all package.json files for workspace resolution
COPY packages/shared/package.json ./packages/shared/
COPY apps/api-service/package.json ./apps/api-service/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY apps/enrichment-service/package.json ./apps/enrichment-service/
COPY apps/producer/package.json ./apps/producer/
COPY apps/user-service/package.json ./apps/user-service/

# Install dependencies (only production if needed, but here we need dev for tsx)
RUN npm install --legacy-peer-deps

# Copy source code for shared and the specific app
COPY packages/shared ./packages/shared
COPY apps/api-service ./apps/api-service

EXPOSE 3003
CMD ["npx", "tsx", "apps/api-service/src/index.ts"]
