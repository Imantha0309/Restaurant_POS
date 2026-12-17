FROM node:22-alpine AS build
WORKDIR /app

COPY server/package.json ./server/
RUN cd server && npm install

COPY admin/package.json ./admin/
RUN cd admin && npm install

COPY server/tsconfig.json ./server/
COPY server/src ./server/src
COPY server/migrations ./server/migrations
COPY server/scripts ./server/scripts
RUN cd server && npm run build

COPY admin/index.html admin/tsconfig.json admin/vite.config.ts ./admin/
COPY admin/src ./admin/src
RUN cd admin && npm run build

FROM node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production
ENV ADMIN_DIST=/app/admin/dist
COPY --from=build /app/server/package.json ./
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/server/migrations ./dist/migrations
COPY --from=build /app/admin/dist /app/admin/dist
EXPOSE 3000
CMD ["node", "dist/src/index.js"]
