FROM node:22-alpine
LABEL io.modelcontextprotocol.server.name="io.github.open-us-data/cdl-waypoint-mcp"
LABEL org.opencontainers.image.source="https://github.com/open-us-data/cdl-waypoint-mcp"
LABEL org.opencontainers.image.title="cdl-waypoint-mcp"
LABEL org.opencontainers.image.description="CDL Waypoint MCP server: state DOT medical card rules, CDL fees, DOT physical clinics and CDL schools"
LABEL org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY bin ./bin
COPY src ./src
COPY README.md LICENSE ./
USER node
# stdio by default; for HTTP run with: --http --host 0.0.0.0 --port 3000
ENTRYPOINT ["node", "bin/cdl-waypoint-mcp.js"]
