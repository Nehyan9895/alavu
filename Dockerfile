FROM node:24-alpine
WORKDIR /srv
COPY app ./app
COPY server ./server
ENV PORT=8080 DATA_DIR=/data NODE_ENV=production TRUST_PROXY=1
EXPOSE 8080
CMD ["node", "server/server.js"]
