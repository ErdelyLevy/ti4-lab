# syntax = docker/dockerfile:1
ARG NODE_VERSION=22-bookworm
FROM node:${NODE_VERSION}-slim AS base

# Skia renders preview images using the bundled fonts and system font fallback.
RUN apt-get update && \
  apt-get install -y --no-install-recommends ca-certificates fontconfig fonts-dejavu-core sqlite3 && \
  rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Set production environment
ENV NODE_ENV="production"
ARG YARN_VERSION=1.22.19
RUN npm install -g yarn@$YARN_VERSION --force

# Throw-away build stage to reduce size of final image
FROM base AS build

# Install packages needed to build node modules
RUN apt-get update -qq && \
    apt-get install -y build-essential pkg-config python-is-python3

# Install node modules
COPY --link package.json yarn.lock ./
RUN yarn install --frozen-lockfile --production=false --network-timeout=120000

# Copy application code
COPY --link . .

# Build application
ARG BASE_URL=
RUN BASE_URL="$BASE_URL" yarn run build

# Remove development dependencies
RUN yarn install --frozen-lockfile --production=true --network-timeout=120000

# Final stage for app image
FROM base

# Copy built application
COPY --from=build /app /app

# Setup sqlite3 on a separate volume
RUN mkdir -p /data
VOLUME /data

# add shortcut for connecting to database CLI
RUN printf '%s\n' '#!/bin/sh' 'exec sqlite3 "$DATABASE_URL"' > /usr/local/bin/database-cli && chmod +x /usr/local/bin/database-cli

# Start the server by default, this can be overwritten at runtime
EXPOSE 3000
ENV DATABASE_URL="file:///data/sqlite.db"
ENV TI4_LAB_DATABASE_PATH="file:///data/sqlite.db"
CMD [ "yarn", "run", "start" ]
