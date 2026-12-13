# All three images build from the repository root; see compose.yaml.
FROM node:22-alpine
WORKDIR /repo
COPY . .
RUN corepack enable && pnpm install --no-frozen-lockfile
EXPOSE 8787
CMD ["pnpm", "--filter", "@fund/registrar-sim", "start"]
