# The reference app as a standalone image (SvelteKit, adapter-node).
# Build from the monorepo root: docker build -f apps/reference/Dockerfile -t divelog-reference .
#
# Both stages pin node:26.15.1-slim (bookworm) by index digest and install Debian's
# ca-certificates at the suite's current version. Do not go below 26.12.1, the first Node 26
# release that distrusts the compromised eMudhra intermediates (October 2026). Bump the digest with
#   docker buildx imagetools inspect node:<version>-slim
# (it must list manifests) and check the trust probe in docs/DEPLOY.md.

FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS builder

WORKDIR /repo

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates && \
    rm -rf /var/lib/apt/lists/*

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Node 26 images ship no corepack: install the pnpm version pinned in package.json
RUN npm install --global "$(node -p "require('./package.json').packageManager")"
COPY packages/kit/package.json packages/kit/
COPY apps/reference/package.json apps/reference/
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY packages/kit packages/kit
COPY apps/reference apps/reference

RUN pnpm --filter @divelog/kit build && pnpm --filter reference build
RUN pnpm --filter reference deploy --prod --legacy /out && cp -r apps/reference/build /out/build

FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates && \
    rm -rf /var/lib/apt/lists/*

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs sveltekit

COPY --from=builder --chown=sveltekit:nodejs /out/build ./build
COPY --from=builder --chown=sveltekit:nodejs /out/node_modules ./node_modules
COPY --from=builder --chown=sveltekit:nodejs /out/package.json ./package.json

USER sveltekit

EXPOSE 3000

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    BODY_SIZE_LIMIT=50M \
    DIVELOG_BACKEND_URL=http://divelog-server:8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:3000/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"

CMD ["node", "build"]
