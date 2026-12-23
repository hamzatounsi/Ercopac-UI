FROM node:18 AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Node heap for the Angular build (MB). The default keeps the production build unchanged;
# staging passes a larger value through its compose build args.
ARG NODE_MAX_OLD_SPACE=1024
ENV NODE_OPTIONS=--max-old-space-size=${NODE_MAX_OLD_SPACE}
RUN npm run build -- --configuration production
FROM nginx:alpine
COPY --from=build /app/dist/ercopac-frontend /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
