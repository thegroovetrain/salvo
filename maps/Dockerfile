# syntax=docker/dockerfile:1
#
# THE MAP MAKER IMAGE. Builds `shared` + `maps` only — no server, no Meta API,
# no client. It listens on no port. Context: the repo root
#   docker build -f maps/Dockerfile .
#
# Stages: `manifests` (package files only, so dependency layers cache across
# source edits) -> `deps` (every dependency the build needs) -> `build` ->
# `dev` (compose.yml's reload-on-save container) -> `runtime` (the default
# target: production dependencies and compiled output only).

FROM node:22.23.5-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
# Every workspace's manifest, so `npm ci` sees the lockfile's whole workspace set;
# only the workspaces named with -w are installed.
COPY shared/package.json shared/
COPY maps/package.json maps/
COPY meta/package.json meta/
COPY server/package.json server/
COPY client/package.json client/

FROM manifests AS deps
RUN npm ci -w shared -w maps --include-workspace-root

FROM deps AS build
COPY tsconfig.base.json ./
COPY shared/ shared/
COPY maps/ maps/
RUN npm run build -w shared && npm run build -w maps

# Everyday dev (compose.yml): src is bind-mounted over the image's; the command
# there recompiles shared on save and restarts the map maker under tsx watch.
FROM build AS dev
WORKDIR /app/maps
CMD ["npm", "run", "dev"]

FROM manifests AS runtime
ENV NODE_ENV=production
RUN npm ci --omit=dev -w shared -w maps && npm cache clean --force
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/maps/dist maps/dist
USER node
WORKDIR /app/maps
CMD ["node", "dist/index.js"]
