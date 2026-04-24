FROM node:20-alpine
WORKDIR /app

# Copy workspace manifests only (no lockfile – fresh install avoids version conflicts)
COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api-service/package.json ./apps/api-service/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY apps/enrichment-service/package.json ./apps/enrichment-service/
COPY apps/producer/package.json ./apps/producer/
COPY apps/user-service/package.json ./apps/user-service/

RUN npm install --legacy-peer-deps

# Copy only the code this service needs
COPY packages/shared ./packages/shared
COPY apps/dashboard ./apps/dashboard

EXPOSE 3000
# NEXT_PUBLIC_* vars are read from env at dev-server runtime (not baked in)
CMD ["npm", "run", "dev", "-w", "dashboard"]
