FROM node:24.11.1 AS build
RUN npm install --global npm@11.19.1
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.28.3-alpine
ENV KEYCLOAK_HOST_PORT=8081
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/ /usr/share/nginx/html/
