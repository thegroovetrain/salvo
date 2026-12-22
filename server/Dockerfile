# syntax=docker/dockerfile:1
#
# THE GAME SERVER IMAGE (Story 13.3, AC 21). Builds `shared` + `server` only.
# Context: the repo root
#   docker build -f server/Dockerfile .
#
# Stages: `manifests` (package files only, so dependency layers cache across
# source edits) -> `deps` -> `build` -> `dev` (compose.yml's reload-on-save
# container) -> `runtime` (the default target: production dependencies and
# compiled output only).
#
# The server boots FROM server/ (its compiled dist, built with server/tsconfig
# — the one the Colyseus schema decorators need) and reads the version from the
# root package.json two levels up, so the image keeps the repo layout.
# @colyseus/tools loads /etc/environment on import: this base image ships it
# empty.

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
RUN npm ci -w shared -w server --include-workspace-root

FROM deps AS build
COPY tsconfig.base.json ./
COPY shared/ shared/
COPY server/ server/
RUN npm run build -w shared && npm run build -w server

# Everyday dev (compose.yml): src is bind-mounted over the image's; the command
# there recompiles shared on save and restarts the server under tsx watch.
FROM build AS dev
WORKDIR /app/server
EXPOSE 2567
CMD ["npm", "run", "dev"]

FROM manifests AS runtime
ENV NODE_ENV=production
RUN npm ci --omit=dev -w shared -w server && npm cache clean --force
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/dist server/dist
# The commit this image was built from, when the builder passes it. Left empty
# otherwise, so Render's runtime RENDER_GIT_COMMIT names the build instead.
ARG HC_BUILD
ENV HC_BUILD=${HC_BUILD}
USER node
WORKDIR /app/server
EXPOSE 2567
CMD ["node", "dist/index.js"]
