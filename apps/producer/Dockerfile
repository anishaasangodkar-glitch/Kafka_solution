FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api-service/package.json ./apps/api-service/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY apps/enrichment-service/package.json ./apps/enrichment-service/
COPY apps/producer/package.json ./apps/producer/
COPY apps/user-service/package.json ./apps/user-service/
RUN npm install --legacy-peer-deps
COPY packages/shared ./packages/shared
COPY apps/producer ./apps/producer
CMD ["npx", "tsx", "apps/producer/src/index.ts", "--rate", "10", "--count", "10000"]
