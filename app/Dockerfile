# All three images build from the repository root; see compose.yaml.
# VITE_* are build-time variables: they are injected as build args and take effect only after a rebuild.
FROM node:22-alpine AS build
WORKDIR /repo
COPY . .
ARG VITE_RPC_URL
ARG VITE_FUND_UNIT_ADDRESS
ARG VITE_FUND_SETTLEMENT_ADDRESS
ARG VITE_AS_OF_TREASURY_ADDRESS
ARG VITE_SIM_URL
ARG VITE_RELAYER_URL
ENV VITE_RPC_URL=$VITE_RPC_URL \
    VITE_FUND_UNIT_ADDRESS=$VITE_FUND_UNIT_ADDRESS \
    VITE_FUND_SETTLEMENT_ADDRESS=$VITE_FUND_SETTLEMENT_ADDRESS \
    VITE_AS_OF_TREASURY_ADDRESS=$VITE_AS_OF_TREASURY_ADDRESS \
    VITE_SIM_URL=$VITE_SIM_URL \
    VITE_RELAYER_URL=$VITE_RELAYER_URL
RUN corepack enable && pnpm install --no-frozen-lockfile && pnpm --filter @fund/app build

FROM nginx:alpine
COPY --from=build /repo/app/dist /usr/share/nginx/html
