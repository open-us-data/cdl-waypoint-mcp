// The CDL Waypoint data API (static JSON files under /api/v1/).
// File layout and field names follow https://cdldotguide.com/api/v1/openapi.json.

import { JsonClient, NotFoundError } from "../lib/http.js";
import { fold } from "../lib/text.js";

export const SITE = "https://cdldotguide.com";
export const API_BASE = `${SITE}/api/v1/`;
export const DEVELOPERS_PAGE = `${SITE}/developers/`;
export const NATIONAL_REGISTRY = "https://nationalregistry.fmcsa.dot.gov/search-medical-examiners";
export const TRAINING_REGISTRY = "https://tpr.fmcsa.dot.gov/Search";

export class UnknownStateError extends Error {
  constructor(input) {
    super(`Unknown state: "${input}". Use a two-letter code (TX, DC) or a state name; list_states shows all 51.`);
    this.name = "UnknownStateError";
  }
}

export function userAgent(version) {
  return `cdl-waypoint-mcp/${version} (+${DEVELOPERS_PAGE})`;
}

export class CdlApi {
  /** @param {JsonClient} client */
  constructor(client) {
    this.client = client;
  }

  static create({ version, baseUrl = API_BASE, fetch, ttlMs } = {}) {
    return new CdlApi(new JsonClient({ baseUrl, userAgent: userAgent(version), fetch, ttlMs }));
  }

  index() {
    return this.client.get("index.json");
  }
  states() {
    return this.client.get("states.json");
  }
  tools() {
    return this.client.get("tools.json");
  }
  openapi() {
    return this.client.get("openapi.json");
  }
  urlOf(path) {
    return this.client.url(path);
  }

  /** Resolve "tx", "TX", "Texas", "new-york", "District of Columbia" to the list entry. */
  async resolveState(input) {
    const q = fold(input);
    if (!q) throw new UnknownStateError(input);
    const { states } = await this.states();
    const hit = states.find(
      (s) => fold(s.code) === q || fold(s.name) === q || fold(s.slug) === q,
    ) ?? (q === "washington dc" || q === "d c" ? states.find((s) => s.code === "DC") : undefined);
    if (!hit) throw new UnknownStateError(input);
    return hit;
  }

  async #stateFile(input, suffix) {
    const st = await this.resolveState(input);
    const code = st.code.toLowerCase();
    try {
      return await this.client.get(`states/${code}${suffix}`);
    } catch (e) {
      if (e instanceof NotFoundError) throw new UnknownStateError(input);
      throw e;
    }
  }

  state(input) {
    return this.#stateFile(input, ".json");
  }
  clinics(input) {
    return this.#stateFile(input, "/clinics.json");
  }
  schools(input) {
    return this.#stateFile(input, "/schools.json");
  }

  /** Source entry from index.json by id (tpr, nppes, networks, state_rules, ...). */
  async source(id) {
    const idx = await this.index();
    return idx.sources.find((s) => s.id === id) ?? null;
  }
}
