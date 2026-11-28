FROM necromancer-node:latest

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl unzip \
 && rm -rf /var/lib/apt/lists/*

USER sandbox
RUN curl -fsSL https://cli.kiro.dev/install | bash
ENV PATH="/home/sandbox/.local/bin:${PATH}"
