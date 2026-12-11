# Built from the repo root (see compose.yaml).
FROM node:22-alpine
WORKDIR /repo
RUN npm install -g pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile
EXPOSE 8787
CMD ["pnpm", "--filter", "@fund/registrar-sim", "start"]
