FROM node:22-alpine
WORKDIR /app
COPY *.js index.html ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=5s --timeout=3s CMD wget -qO- http://localhost:4000/api/health || exit 1
CMD ["node", "server.js"]
