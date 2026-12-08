# Bike's image: one Node process with the pages, the kernel, MCP, email replies and the job worker. Run exactly one per
# database: a second would send the same emails twice. Two targets: "open", the Bike a company runs on its own server
# (src/main.ts, install/compose.yaml builds it), and "hosted", bikeapp.si (src/hosted/main.ts), the last and so the
# default, built for the server's arm64: docker build --platform linux/arm64 -t <image> freewheel
# TypeScript runs through tsx (a dependency); the stylesheet is built here, so nothing is built at start.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_HOME=/corepack
WORKDIR /app
# pnpm itself, at package.json's version, in the image, so a starting container never downloads it.
COPY package.json ./
RUN corepack enable && corepack install && chmod -R a+rX /corepack

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
RUN pnpm css

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod && rm -rf /pnpm/store

FROM base AS open
ENV NODE_ENV=production PORT=3000 WORKER=on FILES_DIR=/data/files
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY gallery ./gallery
COPY --from=build /app/dist ./dist
# Uploaded files' bytes; a volume mounted here starts owned by the app's user.
RUN mkdir -p /data/files && chown node:node /data/files
USER node
EXPOSE 3000
CMD ["node", "--import", "tsx", "src/main.ts"]

FROM open AS hosted
# The server's compose file, Caddyfile and scripts, which deploy.sh copies out of the image.
COPY deploy ./deploy
CMD ["node", "--import", "tsx", "src/hosted/main.ts"]
