# Minimal execution image. Extend it with the runtimes you want to allow.
FROM debian:bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bash \
        coreutils \
        python3 \
        nodejs \
        gcc \
        libc6-dev \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --uid 1000 --create-home --shell /bin/bash sandbox

WORKDIR /workspace
USER sandbox

CMD ["sleep", "infinity"]
