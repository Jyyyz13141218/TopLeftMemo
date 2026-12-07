FROM node:24-alpine

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY src ./src

ENV PORT=3789
ENV TOPLEFT_DB_PATH=/data/topleftmemo.sqlite

VOLUME ["/data"]
EXPOSE 3789

CMD ["node", "src/server.js"]
