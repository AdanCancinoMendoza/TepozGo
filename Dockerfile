# ==============================================================================
# Multi-stage Dockerfile para cualquier microservicio del Monorepo TepozGo
# Uso: docker build --build-arg APP_NAME=api-gateway -t tepozgo-gateway .
# ==============================================================================
FROM node:22-alpine AS builder

ARG APP_NAME=api-gateway
WORKDIR /usr/src/app

RUN apk add --no-cache openssl

COPY package*.json ./
COPY prisma ./prisma/
RUN npm ci

COPY . .
RUN npx prisma generate
RUN npx nest build ${APP_NAME}

FROM node:22-alpine AS production

ARG APP_NAME=api-gateway
ENV NODE_ENV=production
ENV APP_NAME=${APP_NAME}

WORKDIR /usr/src/app
RUN apk add --no-cache openssl

COPY package*.json ./
COPY prisma ./prisma/
RUN npm ci --omit=dev

# Reutilizar cliente Prisma ya generado desde builder (build 100% reproducible)
COPY --from=builder /usr/src/app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /usr/src/app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder /usr/src/app/dist/apps/${APP_NAME} ./dist/apps/${APP_NAME}

RUN chown -R node:node /usr/src/app
USER node

EXPOSE 3000

CMD ["sh", "-c", "exec node dist/apps/${APP_NAME}/main.js"]
