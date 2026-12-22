# syntax=docker/dockerfile:1
#
# THE META API / MATCHMAKING IMAGE (Story 13.3, AC 21). Builds `shared` + `meta`
# only — no server, no client. Context: the repo root
#   docker build -f meta/Dockerfile .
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
RUN npm ci -w shared -w meta --include-workspace-root

FROM deps AS build
COPY tsconfig.base.json ./
COPY shared/ shared/
COPY meta/ meta/
RUN npm run build -w shared && npm run build -w meta

# Everyday dev (compose.yml): src is bind-mounted over the image's; the command
# there recompiles shared on save and restarts the Meta API under tsx watch.
FROM build AS dev
WORKDIR /app/meta
EXPOSE 2570
CMD ["npm", "run", "dev"]

FROM manifests AS runtime
ENV NODE_ENV=production
RUN npm ci --omit=dev -w shared -w meta && npm cache clean --force
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/meta/dist meta/dist
# The commit this image was built from, when the builder passes it. Left empty
# otherwise, so Render's runtime RENDER_GIT_COMMIT names the build instead.
ARG HC_BUILD
ENV HC_BUILD=${HC_BUILD}
USER node
WORKDIR /app/meta
EXPOSE 2570
CMD ["node", "dist/index.js"]
