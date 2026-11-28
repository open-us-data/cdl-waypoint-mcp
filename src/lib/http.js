// Small read-only JSON client for static open-data APIs.
// Nothing in this file knows about CDL Waypoint: it can be copied as is.
//
// - one GET per URL, results kept in memory for `ttlMs`
// - concurrent requests for the same URL share one fetch
// - at most `maxEntries` files are kept (oldest dropped first)
// - 404 becomes a NotFoundError so callers can say "unknown state" etc.

export class NotFoundError extends Error {
  constructor(url) {
    super(`Not found: ${url}`);
    this.name = "NotFoundError";
    this.url = url;
  }
}

export class UpstreamError extends Error {
  constructor(url, detail) {
    super(`Could not read ${url}: ${detail}`);
    this.name = "UpstreamError";
    this.url = url;
  }
}

export class JsonClient {
  /**
   * @param {object} opts
   * @param {string} opts.baseUrl     base URL, files are resolved against it
   * @param {string} opts.userAgent   sent with every request
   * @param {number} [opts.ttlMs]     how long a file stays cached (default 6 h)
   * @param {number} [opts.maxEntries] cache size limit (default 64 files)
   * @param {number} [opts.timeoutMs] per request timeout (default 15 s)
   * @param {typeof fetch} [opts.fetch] fetch implementation (tests pass a fake)
   * @param {() => number} [opts.now] clock, for tests
   */
  constructor(opts) {
    if (!opts?.baseUrl) throw new Error("JsonClient needs baseUrl");
    if (!opts.userAgent) throw new Error("JsonClient needs userAgent");
    this.baseUrl = opts.baseUrl.endsWith("/") ? opts.baseUrl : opts.baseUrl + "/";
    this.userAgent = opts.userAgent;
    this.ttlMs = opts.ttlMs ?? 6 * 60 * 60 * 1000;
    this.maxEntries = opts.maxEntries ?? 64;
    this.timeoutMs = opts.timeoutMs ?? 15000;
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
    this.now = opts.now ?? Date.now;
    this.cache = new Map(); // url -> { at, value }
    this.pending = new Map(); // url -> Promise
    this.requests = 0; // number of real fetches, handy in tests
  }

  url(path) {
    return new URL(path.replace(/^\//, ""), this.baseUrl).toString();
  }

  async get(path) {
    const url = this.url(path);
    const hit = this.cache.get(url);
    if (hit && this.now() - hit.at < this.ttlMs) {
      // refresh position so the most used files stay
      this.cache.delete(url);
      this.cache.set(url, hit);
      return hit.value;
    }
    if (this.pending.has(url)) return this.pending.get(url);
    const job = this.#load(url).finally(() => this.pending.delete(url));
    this.pending.set(url, job);
    return job;
  }

  async #load(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res;
    try {
      this.requests += 1;
      res = await this.fetchImpl(url, {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        signal: ctrl.signal,
      });
    } catch (err) {
      throw new UpstreamError(url, err?.name === "AbortError" ? "timed out" : String(err?.message ?? err));
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) throw new NotFoundError(url);
    if (!res.ok) throw new UpstreamError(url, `HTTP ${res.status}`);
    let value;
    try {
      value = await res.json();
    } catch {
      throw new UpstreamError(url, "response was not JSON");
    }
    this.cache.set(url, { at: this.now(), value });
    while (this.cache.size > this.maxEntries) {
      this.cache.delete(this.cache.keys().next().value);
    }
    return value;
  }

  clear() {
    this.cache.clear();
  }
}
