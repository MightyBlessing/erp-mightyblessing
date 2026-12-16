FROM node:24-bookworm-slim AS web
WORKDIR /src
COPY app/package*.json app/
RUN npm ci --prefix app
COPY app/ app/
COPY scripts/build-web scripts/
RUN ./scripts/build-web

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /erp
COPY server/package*.json server/
RUN npm ci --omit=dev --prefix server
COPY server/ server/
COPY app/src/features/format.ts app/src/features/
COPY app/src/features/settle/compute.ts app/src/features/settle/round.ts app/src/features/settle/evdiff.ts app/src/features/settle/edit.ts app/src/features/settle/
COPY app/src/features/docs/doc.ts app/src/features/docs/methods.ts app/src/features/docs/
COPY --from=web /src/app/dist app/dist
USER node
EXPOSE 8080
CMD ["node","server/index.ts"]
