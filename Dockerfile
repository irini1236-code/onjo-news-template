# News Template — white-label internet newspaper host + provisioning engine
# Zero npm dependencies: Node 24 built-in http + node:sqlite.
FROM node:24-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data

WORKDIR /app

COPY package.json ./
COPY server.mjs provision.mjs docker-entrypoint.sh ./
COPY src ./src
COPY examples ./examples
COPY test/seed-demo.mjs ./test/seed-demo.mjs

RUN apk add --no-cache su-exec python3 py3-pillow \
 && python3 -c "from PIL import Image; import io; b=io.BytesIO(); Image.new('RGB', (16,16)).save(b, 'WEBP', quality=85); assert b.getvalue()[8:12] == b'WEBP'" \
 && sed -i 's/\r$//' ./docker-entrypoint.sh \
 && chmod +x ./docker-entrypoint.sh \
 && mkdir -p /app/data/tenants && chown -R node:node /app

EXPOSE 3000
# Attach /app/data using the hosting platform persistent volume.

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health >/dev/null 2>&1 || exit 1

# First boot on an empty data volume: provisions 온조데일리 (examples/onjodaily.json) and seeds
# the demo articles through the Onjo API, then starts the server. See docker-entrypoint.sh.
CMD ["sh", "./docker-entrypoint.sh"]
