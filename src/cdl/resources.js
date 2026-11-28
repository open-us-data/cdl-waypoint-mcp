// MCP resources: the API's OpenAPI description, data dates and terms.

const json = (uri, value) => ({
  contents: [{ uri, mimeType: "application/json", text: JSON.stringify(value, null, 2) }],
});

/**
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("./api.js").CdlApi} api
 */
export function registerResources(server, api) {
  server.registerResource(
    "openapi",
    "cdl-waypoint://openapi.json",
    {
      title: "CDL Waypoint API: OpenAPI 3.1",
      description: "OpenAPI description of the static JSON files at https://cdldotguide.com/api/v1/.",
      mimeType: "application/json",
    },
    async (uri) => json(uri.href, await api.openapi()),
  );

  server.registerResource(
    "data-dates",
    "cdl-waypoint://data-dates.json",
    {
      title: "CDL Waypoint data dates and sources",
      description: "When the data was last rebuilt, the date of each upstream source, and the record counts.",
      mimeType: "application/json",
    },
    async (uri) => {
      const idx = await api.index();
      return json(uri.href, {
        data_as_of: idx.meta?.data_as_of,
        api: api.urlOf("index.json"),
        counts: idx.counts,
        sources: idx.sources.map(({ id, name, url, as_of, licence }) => ({ id, name, url, as_of, licence })),
      });
    },
  );

  server.registerResource(
    "terms",
    "cdl-waypoint://terms.json",
    {
      title: "CDL Waypoint data terms and attribution",
      description: "Attribution, licence and usage notes exactly as the API states them.",
      mimeType: "application/json",
    },
    async (uri) => {
      const idx = await api.index();
      return json(uri.href, idx.meta?.terms ?? {});
    },
  );
}
