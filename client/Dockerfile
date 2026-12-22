# syntax=docker/dockerfile:1
#
# THE WEB PORTAL IMAGE (Story 13.3, AC 21) — LOCAL ONLY. On Render the Portal is
# a Static Site built from the same `npm run build -w client`; this image stands
# in for it on the Compose test profile. Context: the repo root
#   docker build -f client/Dockerfile --build-arg VITE_META_URL=http://localhost:2570 .
#
# Stages: `manifests` -> `deps` -> `dev` (compose.yml's Vite dev server) ->
# `build` -> `runtime` (the default target: the built site behind nginx, no Node).

FROM node:22.23.5-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
# Every workspace's manifest, so `npm ci` sees the lockfile's whole workspace set;
# only the workspaces named with -w are installed.
COPY shared/package.json shared/
COPY meta/package.json meta/
COPY server/package.json server/
COPY client/package.json client/

FROM manifests AS deps
RUN npm ci -w shared -w client --include-workspace-root

FROM deps AS source
COPY tsconfig.base.json ./
COPY shared/ shared/
COPY client/ client/
# The client type-checks against shared's emitted declarations.
RUN npm run build -w shared

# Everyday dev (compose.yml): src is bind-mounted over the image's; Vite serves
# it on 0.0.0.0:5173 with HMR (shared is aliased to its source, so a shared edit
# reloads the page too).
FROM source AS dev
WORKDIR /app/client
EXPOSE 5173
CMD ["npx", "vite", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]

FROM source AS build
# Where the browser finds the Meta API. Baked in at build time, as Vite does
# with every VITE_ variable.
ARG VITE_META_URL
ENV VITE_META_URL=${VITE_META_URL}
# The commit this site was built from, when the builder passes it: the build
# writes it to /build.txt, beside the bundle (vite.config.ts `hc-build-stamp`).
ARG HC_BUILD
ENV HC_BUILD=${HC_BUILD}
RUN npm run build -w client

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
ENV NODE_ENV=production
# `absolute_redirect off`: nginx's directory redirect (/privacy -> /privacy/)
# would otherwise name the container's own port, not the one the host maps.
# As on Render (Story 13.4): an unknown path gets the site's /404.html with a
# real 404 status, and the game page (/play/) and the versioned game builds
# (/game/) carry `X-Robots-Tag: noindex`. Story 13.5 (R4): a match is
# /play/<room id> and a lobby /lobby/<code>; any path under either that is not
# a real file is answered with that one document (as render.new.yaml's
# `routes` rewrites do), and /lobby/ is noindex too. Story 13.7: every
# content page is a built file (dist/guide/…/index.html), so `try_files` finds it.
COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
    listen 8080;
    server_name _;
    root /usr/share/nginx/html;
    absolute_redirect off;
    error_page 404 /404.html;
    location / {
        try_files $uri $uri/ =404;
    }
    location /play/ {
        add_header X-Robots-Tag noindex always;
        try_files $uri $uri/ /play/index.html;
    }
    location /lobby/ {
        add_header X-Robots-Tag noindex always;
        try_files $uri $uri/ /lobby/index.html;
    }
    location /game/ {
        add_header X-Robots-Tag noindex always;
        try_files $uri $uri/ =404;
    }
    location = /404.html {
        internal;
    }
    # Story 13.7: the old How to Play pages moved to the guide (as
    # render.new.yaml's redirect routes).
    location ~ ^/(guide/)?how-to-play(/.*)?$ {
        return 301 /guide/;
    }
    # The Ships page is gone (epic-13 amendment 72); the ship pages under it stay.
    location ~ ^/guide/ships/?$ {
        return 301 /guide/;
    }
}
EOF
COPY --from=build /app/client/dist /usr/share/nginx/html
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
