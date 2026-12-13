# syntax=docker/dockerfile:1

# Image de production de l'API : compilation dans une étape à part, puis une
# image légère sans outils de build, exécutée par un utilisateur non root.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts : pas de hook git (husky) dans l'image ; argon2 embarque
# ses binaires précompilés.
RUN npm ci --ignore-scripts
COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    UPLOAD_DIR=/app/storage/uploads
WORKDIR /app
RUN apk add --no-cache tini \
 && mkdir -p /app/storage/uploads \
 && chown -R node:node /app/storage
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist

ARG APP_RELEASE=dev
ENV APP_RELEASE=$APP_RELEASE
LABEL org.opencontainers.image.source="https://github.com/LucasRatiaray/patrimoine-os-api" \
      org.opencontainers.image.title="patrimoine-os-api"

USER node
EXPOSE 3000
VOLUME ["/app/storage/uploads"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main"]
