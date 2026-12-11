# Built from the repo root (see compose.yaml).
# VITE_* values are compiled into the bundle, so they are build args: rebuild
# after `pnpm run deploy` changes the addresses (`docker compose up --build`).
FROM node:22-alpine AS build
ARG VITE_CHAIN_ID=44005
ARG VITE_RPC_URL
ARG VITE_FUND_UNIT_ADDRESS
ARG VITE_FUND_SETTLEMENT_ADDRESS
ARG VITE_AS_OF_TREASURY_ADDRESS
ENV VITE_CHAIN_ID=$VITE_CHAIN_ID \
    VITE_RPC_URL=$VITE_RPC_URL \
    VITE_FUND_UNIT_ADDRESS=$VITE_FUND_UNIT_ADDRESS \
    VITE_FUND_SETTLEMENT_ADDRESS=$VITE_FUND_SETTLEMENT_ADDRESS \
    VITE_AS_OF_TREASURY_ADDRESS=$VITE_AS_OF_TREASURY_ADDRESS
WORKDIR /repo
RUN npm install -g pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @fund/app build

FROM nginx:alpine
COPY app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/app/dist /usr/share/nginx/html
