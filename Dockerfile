FROM node:20-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm install --omit=dev

COPY src ./src
COPY public ./public
COPY package.json ./

RUN mkdir -p sessions data && chown -R node:node /app
USER node

EXPOSE 3000
CMD ["node", "src/index.js"]
