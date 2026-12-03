ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite inline ces variables au build : les passer via --build-arg
ARG VITE_AZURE_CLIENT_ID
ARG VITE_AZURE_TENANT_ID
ARG VITE_SENZIO_API_BASE_URL=/api/v1
ARG VITE_SENZIO_API_CLIENT_ID
ENV VITE_AZURE_CLIENT_ID=$VITE_AZURE_CLIENT_ID \
    VITE_AZURE_TENANT_ID=$VITE_AZURE_TENANT_ID \
    VITE_SENZIO_API_BASE_URL=$VITE_SENZIO_API_BASE_URL \
    VITE_SENZIO_API_CLIENT_ID=$VITE_SENZIO_API_CLIENT_ID
RUN npm run build

FROM nginx:1.30.8-alpine3.24
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
