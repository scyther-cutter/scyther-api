FROM oven/bun:1.4.4-slim AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts && rm -rf node_modules/typescript node_modules/@typescript

FROM oven/bun:1.4.4-distroless
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY migrations ./migrations
COPY src ./src
USER nonroot
EXPOSE 3000
ENTRYPOINT ["bun"]
CMD ["src/main.ts"]
