# Builds the page. The result is the same for every processor, so this runs once.
FROM --platform=$BUILDPLATFORM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY server ./server
COPY web ./web
# As one plain file the server starts faster and takes some 30 MB less memory: Node does not load what reads TypeScript.
RUN npm run check && npm run build && npx esbuild server/main.ts --bundle --platform=node --format=esm --target=node24 --outfile=server/main.js

# The bridge uses only what comes with Node, so there is no node_modules here.
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app
ENV NODE_ENV=production BOOTH_HOST=0.0.0.0 BOOTH_DATA=/data
# Nothing runs npm or yarn here: less to attack, and less to turn up in scans.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY package.json ./
COPY --from=build /app/server/main.js ./server/
COPY --from=build /app/web/dist ./web/dist
# The board is kept here. A new volume takes over this owner; without a volume it stays read-only.
RUN install -d -o 10001 -g 10001 -m 700 /data
USER 10001:10001
EXPOSE 8700 8701
# Bash asks for the page itself: starting Node for it every time would take more than the whole server at rest.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/${BOOTH_PORT:-8700} && printf 'GET /healthz HTTP/1.0\\r\\n\\r\\n' >&3 && read -r line <&3 && [[ $line == *' 200 '* ]]"]
CMD ["node", "server/main.js"]
