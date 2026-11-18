FROM node:24.11.1 AS build
RUN npm install --global npm@11.19.1
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
