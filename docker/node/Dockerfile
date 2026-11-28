ARG NODE_VERSION=24
FROM node:${NODE_VERSION}-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates make \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 1001 sandbox

USER sandbox
WORKDIR /work
