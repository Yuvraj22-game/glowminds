FROM node:20-alpine AS build
WORKDIR /app
ENV HUSKY=0
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY shared ./shared
COPY server ./server
COPY client ./client
RUN npm run build

FROM build AS client-development
EXPOSE 5173
CMD ["npm", "run", "dev:client", "--", "--host", "0.0.0.0"]

FROM node:20-alpine AS production
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --from=build --chown=node:node /app/server/dist ./server/dist
COPY --from=build --chown=node:node /app/client/dist ./client/dist
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
USER node
EXPOSE 3000
CMD ["node", "server/dist/index.js"]
