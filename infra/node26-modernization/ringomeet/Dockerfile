# Pin the exact Node 26.15.0 Alpine image used for the release so an upstream
# tag move cannot silently change the production runtime.
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.mjs ./
COPY build ./build

USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
