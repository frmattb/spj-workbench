ARG BUILD_FROM=node:20-alpine
FROM ${BUILD_FROM}
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server.js ./
COPY public ./public
COPY run.sh /run.sh
RUN chmod +x /run.sh
EXPOSE 8796
CMD ["/run.sh"]
