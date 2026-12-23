# The website, as one container. Build it from the top of the repository: docker build -f apps/web/Dockerfile -t home .
FROM oven/bun:1.5.0-slim AS build
WORKDIR /site
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts && bun run site:build
# only what it runs on
RUN rm -rf node_modules packages/*/node_modules apps/*/node_modules examples/node_modules \
  && bun install --frozen-lockfile --ignore-scripts --production

FROM oven/bun:1.5.0-slim
WORKDIR /site
COPY --from=build --chown=root:root /site .
RUN mkdir /data && chown bun:bun /data
USER bun
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 SITE_DATABASE=/data/site.sqlite
VOLUME /data
EXPOSE 8080
HEALTHCHECK CMD ["bun", "-e", "const r = await fetch('http://127.0.0.1:' + process.env.PORT + '/healthz'); process.exit(r.ok ? 0 : 1)"]
CMD ["bun", "apps/web/server/main.ts"]
