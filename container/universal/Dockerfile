# Build only from the bounded context produced by universal-container.mjs.
ARG NODE_IMAGE=node:24.22.2-bookworm-slim@sha256:01d566e8d94d8c619591d78652babfccd3c6992a3dffa9ed5ab39e11cf6c70e9
ARG RUST_IMAGE=rust:1.96.0-bookworm@sha256:5e2214abe154fe26e39f64488952e5c991eeed1d6d6da7cc8381ae83927f0cfc
FROM ${NODE_IMAGE} AS verified
WORKDIR /input
COPY . .
RUN node container/universal/verify-context.mjs /input

FROM ${RUST_IMAGE} AS model-sdk
WORKDIR /opt/daedlo-sdk
COPY --from=verified /input/Cargo.toml /input/Cargo.lock ./
COPY --from=verified /input/crates ./crates
COPY --from=verified /input/examples/notebook-engine ./examples/notebook-engine
COPY --from=verified /input/LICENSE /input/THIRD_PARTY_NOTICES.md ./
COPY --from=verified /input/licenses ./licenses
FROM model-sdk AS notebook-model
RUN cargo build --release --locked -p notebook-engine

FROM ${NODE_IMAGE} AS runtime-base
WORKDIR /opt/daedlo
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    DAEDLO_WORKSPACE=/workspace/data DAEDLO_PORT=43110 \
    DAEDLO_PUBLIC_ORIGIN=http://127.0.0.1:43110
COPY --from=verified /input/package.json /input/package-lock.json ./
COPY --from=verified /input/packages/runtime ./packages/runtime
RUN npm install --global npm@11.21.2 --ignore-scripts --no-audit --no-fund \
    && npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && ./node_modules/.bin/playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* /root/.npm \
    && mkdir -p /workspace /ownership /opt/daedlo/project /opt/daedlo/universal \
    && chown node:node /workspace /ownership /opt/daedlo/project
COPY --from=verified /input/universal.tgz /tmp/universal.tgz
RUN tar -xzf /tmp/universal.tgz --strip-components=1 -C /opt/daedlo/universal \
    && rm /tmp/universal.tgz \
    && ln -s /opt/daedlo/container/universal/entrypoint.mjs /usr/local/bin/daedlo-universal
COPY --from=verified /input/container/universal /opt/daedlo/container/universal
RUN chmod 755 /opt/daedlo/container/universal/entrypoint.mjs
COPY --from=verified /input/CONTEXT.json /opt/daedlo/CONTEXT.json
COPY --from=verified /input/LICENSE /input/THIRD_PARTY_NOTICES.md ./
COPY --from=verified /input/licenses ./licenses
USER node
EXPOSE 43110
HEALTHCHECK --interval=5s --timeout=5s --start-period=10s --retries=3 CMD ["node", "/opt/daedlo/container/universal/healthcheck.mjs"]
ENTRYPOINT ["node", "/opt/daedlo/container/universal/entrypoint.mjs"]

# Synthetic conformance only; not the customer runtime's default image.
FROM runtime-base AS notebook-acceptance
COPY --from=model-sdk /opt/daedlo-sdk /opt/daedlo/model-source
COPY --from=notebook-model /opt/daedlo-sdk/target/release/notebook-engine /opt/daedlo/models/notebook-engine
COPY --from=verified /input/examples/notebook /opt/daedlo/examples/notebook
COPY --from=verified /input/tests/fixtures/r6 /opt/daedlo/acceptance
COPY --from=verified /input/tests/universal-container-context.test.mjs /opt/daedlo/tests/universal-container-context.test.mjs

FROM runtime-base AS runtime
