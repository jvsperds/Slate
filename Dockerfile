FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 DATA_DIR=/data
COPY package*.json LICENSE ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server server
COPY src/core/constants.js src/core/workdays.js src/core/
COPY --from=build /app/dist dist
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/api/auth/status || exit 1
CMD ["node", "server/index.js"]
