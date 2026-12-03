FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./

RUN npm ci --omit=dev

COPY . .

CMD ["node", "deploy-commands.js", "--guild", "1437011415478304801", "--allow-remove"]
CMD ["node", "index.js"]
