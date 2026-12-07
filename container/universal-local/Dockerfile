# The local build helper verifies this exact cached Linux ARM64 base before use.
FROM daedlo-universal:r6-1d1a876-runtime@sha256:9edaf604f0cb4f2e2286d6f9d9183754f47f214909e71acc79a24f1ce6af7780
USER root
COPY workspace.tgz recorder.tgz /tmp/daedlo-packages/
RUN cd /tmp/daedlo-packages \
    && echo '7cda746ce1b5e31bb5a558d330dd29b453f81a47d7ee6d185ffb7c60bd2414b4  workspace.tgz' | sha256sum -c - \
    && echo '40c49a9152870bd31a0df87354f0ef55c00830f6a6d41da9c4e1155d09cc261a  recorder.tgz' | sha256sum -c - \
    && rm -rf /opt/daedlo/universal /opt/daedlo/packages/recorder \
    && mkdir -p /opt/daedlo/universal /opt/daedlo/packages/recorder \
    && tar -xzf workspace.tgz --no-same-owner --strip-components=1 -C /opt/daedlo/universal \
    && tar -xzf recorder.tgz --no-same-owner --strip-components=1 -C /opt/daedlo/packages/recorder \
    && chmod -R a+rX,go-w /opt/daedlo/universal /opt/daedlo/packages/recorder \
    && ln -s /opt/daedlo/packages/recorder/src/cli.mjs /usr/local/bin/daedlo-universal-runtime \
    && rm -r /tmp/daedlo-packages
USER node
