# pi requires Node >= 22.19
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm install
COPY server server
COPY web web
RUN npm run build

FROM node:22-slim
WORKDIR /app

# git and openssh so pi can work with real repos; ca-certificates for HTTPS.
# curl and wget because install scripts and the /data/bin workflow assume them.
# Installed here rather than into a running container, where they look like they
# stuck — a restart keeps them — and then vanish on the next rebuild.
RUN apt-get update && apt-get install -y --no-install-recommends \
      git openssh-client ca-certificates curl wget \
    && rm -rf /var/lib/apt/lists/*

# uv, so the agent can run Python tooling — a large share of MCP servers are
# Python and are launched with uvx. Static musl binaries, no Python needed to
# install them; uv fetches a managed interpreter on first use, into HOME on the
# data volume. Pinned so a rebuild does not silently change the toolchain.
COPY --from=ghcr.io/astral-sh/uv:0.12.1 /uv /uvx /usr/local/bin/

# A browser, so the agent can look at the pages it builds instead of reporting
# them "unverified visually". Debian's chromium brings the system libraries a
# Playwright-downloaded Chromium lacks here (libglib, libnss3, libX11...), which
# is why one in ~/.cache/ms-playwright on the data volume cannot start. Fonts so
# screenshots do not render text as boxes. `look` (deploy/browser/look.mjs)
# drives it through playwright-core, pinned to the repo's Playwright version;
# the browser-check skill tells the agent to use it.
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium fonts-liberation fonts-noto-core fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*
ENV CHROMIUM_PATH=/usr/bin/chromium
RUN mkdir -p /opt/look && cd /opt/look \
    && npm init -y >/dev/null && npm install --omit=dev playwright-core@1.63.0 \
    && printf '#!/bin/sh\nexec node /opt/look/look.mjs "$@"\n' > /usr/local/bin/look \
    && chmod +x /usr/local/bin/look
COPY deploy/browser/look.mjs /opt/look/look.mjs

# Pinned to the SDK version in server/package.json. @latest was frozen by the
# layer cache, so the CLI and the in-process SDK drifted apart.
RUN npm install -g @earendil-works/pi-coding-agent@1.10.0

COPY package.json package-lock.json* ./
COPY server/package.json server/
RUN npm install --omit=dev -w server

COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist

# The builtin channel packages. Loaded from here at runtime; third-party ones
# are installed into CHANNELS_DIR on the data volume instead, so they survive
# an image rebuild.
COPY channels channels

# Skills the portal ships. Loaded from here for every session; anything the
# agent writes goes to the data volume instead.
COPY skills skills
COPY deploy/voice deploy/voice

# HOME lives on the data volume so pi packages and settings (~/.pi/agent)
# survive image rebuilds instead of being silently wiped.
# /data/bin is the escape hatch: anything dropped there is on PATH for pi and
# every tool it launches, and survives an image rebuild. Installing a CLI into
# the image filesystem instead looks like it worked — it survives a restart —
# and then vanishes on the next deploy, which rebuilds.
ENV PATH=/data/bin:$PATH
ENV NODE_ENV=production \
    PORT=4100 \
    DATA_DIR=/data \
    SESSION_DIR=/data/sessions \
    WORKSPACE_ROOT=/workspaces \
    CHANNELS_DIR=/data/channels \
    AGENT_HOME=/data/agent-home \
    HOME=/data/home
RUN mkdir -p /data/home /data/bin
EXPOSE 4100
VOLUME /data
CMD ["node", "server/dist/index.js"]
