# Pin the exact Node 26.15.0 Alpine image used for the release so an upstream
# tag move cannot silently change the production runtime.
FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e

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
