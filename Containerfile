FROM docker.io/library/node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
# The same version stamp a Vercel build writes: it ties the page to this server, so open pages notice a new deploy.
ARG COMMIT_SHA=
RUN COMMIT_SHA="$COMMIT_SHA" npm run build
ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
CMD ["node", "server.js"]
