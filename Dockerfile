# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM axllent/mailpit:latest AS mail
FROM rustfs/rustfs:latest AS storage
FROM nginx:1.27-alpine AS proxy
RUN mkdir /proxy && cp -L /lib/ld-musl-*.so.1 /proxy/loader && cp -L /usr/lib/libpcre2-8.so.0 /usr/lib/libssl.so.3 /usr/lib/libcrypto.so.3 /usr/lib/libz.so.1 /proxy/

FROM clamav/clamav-debian:latest AS runner
USER root
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=mail /mailpit /usr/local/bin/mailpit
COPY --from=storage /usr/bin/rustfs /usr/local/bin/rustfs
COPY --from=proxy /proxy/ /opt/proxy/
COPY --from=proxy /usr/sbin/nginx /opt/proxy/nginx
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=127.0.0.1

RUN groupadd --system --gid 1001 nodejs && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle
COPY --from=builder --chown=nextjs:nodejs /app/docs/request/tax-guides.json ./docs/request/tax-guides.json
COPY --from=builder --chown=nextjs:nodejs /app/src/server ./src/server
COPY --from=builder --chown=nextjs:nodejs /app/src/worker ./src/worker
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nextjs:nodejs /app/tsconfig.json ./tsconfig.json

COPY docker/runtime/ /opt/heyum/
COPY docker/nginx/default.conf /opt/proxy/nginx.conf
RUN install -d -o 10001 -g 10001 -m 750 /data && \
    sed -i 's/\r$//' /opt/heyum/start.sh && \
    setpriv --reuid=10003 --regid=10003 --clear-groups /opt/proxy/loader --library-path /opt/proxy /opt/proxy/nginx -e stderr -t -c /opt/proxy/nginx.conf
EXPOSE 8080
ENTRYPOINT ["/bin/bash", "/opt/heyum/start.sh"]
