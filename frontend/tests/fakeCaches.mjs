// テスト用の Cache Storage の代わり。Node にはないので、使う分だけをメモリで作る（D-304）
export const ORIGIN = "https://mochikore.invalid";

const urlOf = (request) =>
  new URL(typeof request === "string" ? request : request.url, ORIGIN).href;

// 画面のコードは `new Request("/...")` と書くが、Node ではパスだけの URL を作れない
const NodeRequest = globalThis.Request;
globalThis.Request = class extends NodeRequest {
  constructor(input, init) {
    super(typeof input === "string" ? urlOf(input) : input, init);
  }
};

class FakeCache {
  entries = new Map();
  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
  async match(request) {
    return this.entries.get(urlOf(request))?.clone();
  }
  async put(request, response) {
    this.entries.set(urlOf(request), response);
  }
  async delete(request) {
    return this.entries.delete(urlOf(request));
  }
}

export class FakeCaches {
  opened = new Map();
  /** cache.add が読むもの。Service Worker のテストで差し替える */
  fetch = async () => new Response("");
  async open(name) {
    if (!this.opened.has(name)) {
      const cache = new FakeCache();
      cache.add = async (path) => {
        const response = await this.fetch(path);
        if (!response.ok) throw new TypeError("読めない");
        await cache.put(path, response);
      };
      this.opened.set(name, cache);
    }
    return this.opened.get(name);
  }
  async match(request, { cacheName }) {
    return this.opened.get(cacheName)?.match(request);
  }
  async delete(name) {
    return this.opened.delete(name);
  }
  /** 入っているもののパス（?以降も） */
  async paths(name) {
    const cache = this.opened.get(name);
    if (!cache) return [];
    return [...cache.entries.keys()].map((url) => url.slice(ORIGIN.length));
  }
}
