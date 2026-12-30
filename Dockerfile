FROM node:20-alpine
WORKDIR /app
COPY server.js index.html ./
COPY assets ./assets
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.js"]
