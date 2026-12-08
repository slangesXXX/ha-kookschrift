FROM node:22-alpine

ARG BUILD_VERSION=dev
ARG BUILD_ARCH=amd64
LABEL io.hass.version="${BUILD_VERSION}" io.hass.type="app" io.hass.arch="${BUILD_ARCH}"

COPY server.js /app/server.js
COPY www /app/www
WORKDIR /app
CMD ["node", "/app/server.js"]
