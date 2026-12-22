FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/swos
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/swos
COPY --from=build /opt/swos/node_modules ./node_modules
COPY --from=build /opt/swos/prisma ./prisma
COPY --from=build /opt/swos/build ./build
COPY --from=build /opt/swos/dist ./dist
COPY scripts/provision.cjs scripts/provision-platform.cjs ./scripts/
COPY package*.json ./
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4170
USER node
EXPOSE 4170
HEALTHCHECK --interval=20s --timeout=5s --retries=4 CMD node -e "fetch('http://127.0.0.1:4170/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","build/main.js"]
