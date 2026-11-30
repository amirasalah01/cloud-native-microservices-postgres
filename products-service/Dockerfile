# Image de base legere avec Node.js LTS
FROM node:22-alpine

WORKDIR /app

# Dependances d'abord (optimise le cache Docker)
COPY package*.json ./
RUN npm install --omit=dev

# Code source
COPY . .

# Execution avec un utilisateur non-root
USER node

EXPOSE 3002

CMD ["node", "app.js"]
