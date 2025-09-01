FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./

RUN apk add --no-cache git openssh

RUN npm install

COPY . .

ENV APP_PORT=3000
ENV PROJECTS_DIR=/app/projects

EXPOSE 3000

CMD ["npm", "start"]
