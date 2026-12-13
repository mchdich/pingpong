FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server ./server
COPY web ./web
USER node
EXPOSE 8080
CMD ["node", "server/game.js"]
