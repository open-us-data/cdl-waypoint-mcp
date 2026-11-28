FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY bin ./bin
COPY src ./src
COPY README.md LICENSE ./
USER node
# stdio by default; for HTTP run with: --http --host 0.0.0.0 --port 3000
ENTRYPOINT ["node", "bin/cdl-waypoint-mcp.js"]
