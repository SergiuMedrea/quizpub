# One image per micro frontend (build arg APP = shell | host | player).
# Build context: repository root (see deploy/compose/docker-compose.yml)
FROM node:24-alpine AS build
RUN npm install -g pnpm@10.28.0
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/contracts ./packages/contracts
COPY frontends ./frontends
ARG APP
RUN pnpm install --frozen-lockfile --filter "@quizpub/web-${APP}..."
RUN pnpm --filter "@quizpub/web-${APP}" build

# Each micro frontend is a static site in its own nginx container, deployed on its own.
FROM nginx:1.29-alpine
ARG APP
COPY --from=build /repo/frontends/${APP}/dist /usr/share/nginx/html
