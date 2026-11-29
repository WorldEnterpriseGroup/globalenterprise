# Pin the exact Node 26.13.1 Alpine image used for the release so an upstream
# tag move cannot silently change the production runtime.
FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5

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
