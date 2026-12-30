// @ts-nocheck — the suite has no @types/node, matching the other unit specs.
import fs from "fs"
import os from "os"
import path from "path"

// docker/nchan_meta.js runs inside NJS, where `ngx` and `require` are globals.
// None of the classification helpers touch either, so the module body can be
// evaluated over stubs and its pure functions exercised directly. The fs-backed
// log reader gets Node's `fs` when a test supplies it.
function loadNchanMeta(
  fsImpl: any = null,
  redisImpl: any = null,
  elide = false
): any {
  const file = path.resolve(process.cwd(), "docker/nchan_meta.js")
  const source = fs
    .readFileSync(file, "utf-8")
    .replace(/^import .*;$/gm, "")
    .replace(/export default \{[\s\S]*?\};/, "")
    // The PRESENCE_ELIDE constant in docker/nchan_meta.js, pinned per load so
    // the suite exercises both modes whatever the shipped default is.
    .replace(
      /^const PRESENCE_ELIDE = \d+;$/m,
      `const PRESENCE_ELIDE = ${elide ? 1 : 0};`
    )
  expect(source).not.toContain("export default")
  // The msg_ids zone from docker/nginx.conf: a number-typed shared dict holding a
  // single counter that starts at 0. njs returns init + delta for an absent key,
  // so the first incr() is 1. Fresh per load, which keeps ids deterministic.
  let messageIdCounter = 0
  const ngx = {
    log: () => {},
    WARN: "warn",
    shared: {
      msg_ids: {
        incr: (_key: string, delta: number) => (messageIdCounter += delta),
      },
    },
    fetch: () => Promise.reject(new Error("no fetch")),
  }
  const requireStub = (name: string) => {
    if (name === "fs" && fsImpl) return fsImpl
    throw new Error("require is not available in this test")
  }
  // Upstash is stubbed: only the daily online peak reaches it, and a test that
  // cares passes its own `redis`.
  const redisStub =
    redisImpl ||
    function () {
      return Promise.resolve(null)
    }
  const upstash = {
    redis: redisStub,
    estimateResponseHeaderBytes: loadHeaderEstimator(),
    // nchan_meta.js reaches KV only through scoped("peak"), so the stub has to
    // expose the scoped helpers and forward to the same recorder.
    scoped: function () {
      return {
        redis: redisStub,
        redisPipeline: function () {
          return Promise.resolve([])
        },
      }
    },
  }
  return new Function(
    "ngx",
    "require",
    "upstash",
    "crypto",
    `${source}
     return { parseUA, cacheSafeUA, classifyForCache, formatCacheValue, geoForRequest, summariseCpuThrottling, publish, presence_sub, presence_unsub, table_sub, table_unsub, presence_heartbeat, presence_history_api, net_history_api, getOnlineUsers, getPresenceFrames, online_presence_api, flushExpiredLeaves, recordPresenceCount, isPresenceHeartbeat, readLogTail, aggregateReferrers, elidePresence, presencePreviousBody, LOG_TAIL_LINES, LOG_TAIL_BYTES, LOG_TAIL_NOISE, ngx };`
  )(ngx, requireStub, upstash, require("crypto"))
}

// publish() forwards through /internal/* with ngx.fetch now that the subrequest
// path is gone, so a test sink has to intercept those URLs. Anything else falls
// back to the geo lookup stub the presence paths use.
function installPublishFetch(
  meta: any,
  published: string[],
  fallback: () => any = () => ({
    text: async () => JSON.stringify({ country: "GB", city: "Blackwood" }),
  })
) {
  meta.ngx.fetch = async (url: string, opts: { body?: string } = {}) => {
    if (String(url).includes("/internal/publish/")) {
      if (opts.body) published.push(opts.body)
      return { status: 200, text: async () => "" }
    }
    return fallback()
  }
}

// The response-header estimate the API and publish paths record lives in
// docker/upstash.njs. Evaluated for real rather than stubbed: the accounting
// tests below assert totals that now include those bytes, so a made-up constant
// here would let the real estimator drift without a failure.
function loadHeaderEstimator(): (r: any, status?: number) => number {
  const source = fs
    .readFileSync(path.resolve(process.cwd(), "docker/upstash.njs"), "utf-8")
    .replace(/^export default \{[\s\S]*?\};$/m, "")
  return new Function(`${source}\nreturn estimateResponseHeaderBytes;`)()
}

const CHROME_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
const CHROME_OS =
  "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36"
const UBUNTU_CHROME =
  "Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36"
// Old Firefox on Linux carries a `U` locale token where newer UAs have the OS.
const FIREFOX_LINUX_LEGACY =
  "Mozilla/5.0 (X11; U; Linux i686; en-US; rv:1.9.2.8) Gecko/20101026 Firefox/3.6.12"
// An OS parseUA() genuinely cannot classify, with a browser it can.
const PLAYSTATION =
  "Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Safari/605.1.15"
const CHROMIUM =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chromium/120.0.6099.71 Chrome/120.0.6099.71 Safari/537.36"
const EDGE_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0"
const OPERA_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 OPR/114.0.0.0"
const SAMSUNG_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36"
const FIREFOX_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:115.0) Gecko/20100101 Firefox/115.0"
const TAURI =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) tbilliards/1.2.3 Tauri/2.0.0"
// Pinterest's in-app browser: a WebKit app shell with no Safari token at all.
const PINTEREST_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Pinterest/iOS"
// A bare iOS WKWebView: the app gave no browser or app token of its own.
const IOS_WEBVIEW =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
// Bing's crawler is Chrome-shaped and carries no OS hint, so both fields
// used to fall back to the raw user agent or "Chr".
const BINGBOT =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/136.0.0.0 Safari/537.36"
const CUBOT_ANDROID =
  "Mozilla/5.0 (Linux; Android 11; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
// Meta's crawlers: no OS token and no bot/crawler/spider suffix, so they used to
// be stored verbatim in both ip_cache fields. meta-externalagent names Facebook
// only in its docs URL.
const FACEBOOK_EXTERNAL_HIT =
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"
const META_EXTERNAL_AGENT =
  "meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)"
// A monitoring bot in the standard compatible form, with no bot/crawler/spider
// suffix to match.
const INFRAWATCH =
  "Mozilla/5.0 (compatible; Infrawatch/1.0; +https://infrawat.ch/)"

describe("presence heartbeat wire validation", () => {
  const meta = loadNchanMeta()

  test("accepts canonical and compact heartbeat types", () => {
    expect(meta.isPresenceHeartbeat({ type: "heartbeat" })).toBe(true)
    expect(meta.isPresenceHeartbeat({ t: "h" })).toBe(true)
    expect(meta.isPresenceHeartbeat({ t: "j" })).toBe(false)
  })
})

describe("nchan_meta geoForRequest", () => {
  let meta: any
  let cacheStore: Record<string, string>
  let cacheWrites: Array<{ key: string; value: string; ttl: number }>

  beforeEach(() => {
    meta = loadNchanMeta()
    cacheStore = {}
    cacheWrites = []
    meta.ngx.shared.ip_cache = {
      get: (key: string) => cacheStore[key],
      set: (key: string, value: string, ttl: number) => {
        cacheStore[key] = value
        cacheWrites.push({ key, value, ttl })
      },
    }
  })

  test("a cache hit returns the stored geo and refreshes that entry", async () => {
    // The cache is keyed by the obfuscated address, not the raw one.
    cacheStore["x.x.x.x"] = "US|Boydton|4|https://example.com|Win|Chr"

    const geo = await meta.geoForRequest({
      headersIn: {
        "x-real-ip": "1.2.3.4",
        origin: "https://example.com",
        "user-agent": CHROME_WINDOWS,
      },
    })

    expect(geo).toEqual({ country: "US", city: "Boydton" })
    expect(cacheWrites).toEqual([
      {
        key: "x.x.x.x",
        value: "US|Boydton|5|https://example.com|Win|Chr",
        ttl: 259200000,
      },
    ])
  })

  test("a read-only hit returns the stored geo without rewriting the entry", async () => {
    cacheStore["x.x.x.x"] = "US|Boydton|4|https://example.com|Win|Chr"

    const geo = await meta.geoForRequest(
      {
        headersIn: {
          "x-real-ip": "1.2.3.4",
          origin: "https://example.com",
          "user-agent": CHROME_WINDOWS,
        },
      },
      { touch: false }
    )

    expect(geo).toEqual({ country: "US", city: "Boydton" })
    expect(cacheWrites).toEqual([])
  })

  test("a cold IP runs the lookup once and seeds the cache", async () => {
    let fetches = 0
    meta.ngx.fetch = () => {
      fetches += 1
      return Promise.resolve({
        text: () =>
          Promise.resolve(JSON.stringify({ country: "GB", city: "London" })),
      })
    }

    const geo = await meta.geoForRequest({
      headersIn: { "x-real-ip": "5.6.7.8", "user-agent": CHROME_WINDOWS },
    })

    expect(geo).toEqual({ country: "GB", city: "London" })
    expect(fetches).toBe(1)
    expect(cacheStore["x.x.x.x"]).toBe("GB|London|1||Win|Chr")
  })

  test("a failed lookup returns the XX sentinel and still caches an entry", async () => {
    meta.ngx.fetch = () => Promise.reject(new Error("boom"))

    const geo = await meta.geoForRequest({
      headersIn: { "x-real-ip": "9.9.9.9" },
    })

    expect(geo).toEqual({ country: "XX", city: "" })
    expect(cacheStore["x.x.x.x"]).toBe("XX||1||Unknown|Unknown")
  })

  test("is reachable through the module's default export", () => {
    // Only a default export can be imported by the njs in the runtime image.
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "docker/nchan_meta.js"),
      "utf-8"
    )
    expect(source).toMatch(/export default \{[^}]*geoForRequest/)
  })
})

describe("nchan_meta ip_cache user agent retention", () => {
  let meta: any

  beforeEach(() => {
    meta = loadNchanMeta()
  })

  test("classified user agents are written unchanged", () => {
    const value = meta.formatCacheValue(
      "US",
      "Boydton",
      3,
      "https://tailuge.github.io",
      meta.parseUA(CHROME_WINDOWS),
      CHROME_WINDOWS
    )

    expect(value).toBe("US|Boydton|3|https://tailuge.github.io|Win|Chr")
  })

  test("ChromeOS is classified from the X11 platform token", () => {
    const parts = meta
      .formatCacheValue(
        "US",
        "San Jose",
        1,
        "",
        meta.parseUA(CHROME_OS),
        CHROME_OS
      )
      .split("|")

    expect(parts[4]).toBe("Chr")
    expect(parts[5]).toBe("Chr")
  })

  test("browser labels are three letters, with a fourth to split a family", () => {
    expect(meta.parseUA(CHROME_WINDOWS).browser).toBe("Chr")
    expect(meta.parseUA(CHROMIUM).browser).toBe("Chro")
    expect(meta.parseUA(EDGE_WINDOWS).browser).toBe("Edg")
    expect(meta.parseUA(FIREFOX_WINDOWS).browser).toBe("Fir")
    expect(meta.parseUA(OPERA_WINDOWS).browser).toBe("Opr")
    expect(meta.parseUA(SAMSUNG_ANDROID).browser).toBe("Sam")
    expect(meta.parseUA(PLAYSTATION).browser).toBe("Saf")
    expect(meta.parseUA(TAURI)).toEqual({ os: "Tau", browser: "Tau" })
  })

  test("the Pinterest in-app browser is classified as Pin", () => {
    expect(meta.parseUA(PINTEREST_IOS)).toEqual({ os: "iOS", browser: "Pin" })
  })

  test("a bare iOS WKWebView is classified as a WebView", () => {
    expect(meta.parseUA(IOS_WEBVIEW)).toEqual({ os: "iOS", browser: "Web" })
  })

  test("crawlers are classified from their bot token, not their Chrome token", () => {
    expect(meta.parseUA(BINGBOT)).toEqual({ os: "Bot", browser: "Bing" })
    const parts = meta
      .formatCacheValue("US", "Boydton", 1, "", meta.parseUA(BINGBOT), BINGBOT)
      .split("|")
    expect(parts[4]).toBe("Bot")
    expect(parts[5]).toBe("Bing")
  })

  test("Facebook's crawlers are labelled FB, since their user agents carry no OS", () => {
    for (const ua of [FACEBOOK_EXTERNAL_HIT, META_EXTERNAL_AGENT]) {
      expect(meta.parseUA(ua)).toEqual({ os: "FB", browser: "FB" })
      const parts = meta
        .formatCacheValue("US", "Boydton", 1, "", meta.parseUA(ua), ua)
        .split("|")
      expect(parts[4]).toBe("FB")
      expect(parts[5]).toBe("FB")
    }
  })

  test("a phone model ending in bot is not mistaken for a crawler", () => {
    expect(meta.parseUA(CUBOT_ANDROID)).toEqual({ os: "And", browser: "Chr" })
  })

  test("a compatible-form bot without a bot token is still a crawler", () => {
    expect(meta.parseUA(INFRAWATCH)).toEqual({ os: "Bot", browser: "Infr" })
    const parts = meta
      .formatCacheValue(
        "US",
        "Boydton",
        1,
        "",
        meta.parseUA(INFRAWATCH),
        INFRAWATCH
      )
      .split("|")
    expect(parts[4]).toBe("Bot")
    expect(parts[5]).toBe("Infr")
  })

  test("an old IE compatible token is not a crawler", () => {
    const ua =
      "Mozilla/4.0 (compatible; MSIE 10.0; Windows NT 6.1; Trident/6.0)"
    expect(meta.parseUA(ua)).toEqual({ os: "Win", browser: "Unknown" })
  })

  test("a real browser token still wins over the late Pinterest rule", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Pinterest/1.0"
    expect(meta.parseUA(ua).browser).toBe("Chr")
  })

  test("X11 platform tokens give three-letter OS labels", () => {
    expect(meta.parseUA(CHROME_OS).os).toBe("Chr")
    expect(meta.parseUA(UBUNTU_CHROME).os).toBe("Ubu")
    expect(meta.parseUA(FIREFOX_LINUX_LEGACY).os).toBe("Lnx")
    expect(
      meta.parseUA(
        "Mozilla/5.0 (X11; FreeBSD amd64) Gecko/20100101 Firefox/115.0"
      ).os
    ).toBe("Fre")
    expect(meta.parseUA(CHROME_WINDOWS).os).toBe("Win")
  })

  test("an unclassified OS keeps the raw user agent instead of the Unknown keyword", () => {
    const value = meta.formatCacheValue(
      "US",
      "San Jose",
      1,
      "",
      meta.parseUA(PLAYSTATION),
      PLAYSTATION
    )
    const parts = value.split("|")

    expect(parts).toHaveLength(6)
    expect(parts[4]).toBe(PLAYSTATION)
    expect(parts[5]).toBe("Saf")
    expect(value).not.toContain("Unknown")
  })

  test("an unclassified browser keeps the raw user agent too", () => {
    const ua = "Mozilla/5.0 (X11; Linux x86_64) UnknownBrowser/1.0"
    const parts = meta
      .formatCacheValue("GB", "Blackwood", 2, "/", meta.parseUA(ua), ua)
      .split("|")

    expect(parts[4]).toBe("Lnx")
    expect(parts[5]).toBe(ua)
  })

  test("a fully unclassified user agent fills both fields with the raw string", () => {
    const ua = "SomeCustomAgent/1.0 (en-US)"
    const parts = meta
      .formatCacheValue("GR", "Athens", 7, "/", meta.parseUA(ua), ua)
      .split("|")

    expect(parts).toEqual(["GR", "Athens", "7", "/", ua, ua])
  })

  test("a user agent with pipes cannot add cache fields", () => {
    const ua = "Weird|Agent/1.0"
    const parts = meta
      .formatCacheValue("NP", "", 1, "", meta.parseUA(ua), ua)
      .split("|")

    expect(parts).toHaveLength(6)
    expect(parts[4]).toBe("Weird Agent/1.0")
    expect(parts[5]).toBe("Weird Agent/1.0")
  })

  test("stored user agents are single-line and length capped", () => {
    const ua = `Bot/1.0\n${"x".repeat(400)}`
    const stored = meta.cacheSafeUA(ua)

    expect(stored.startsWith("Bot/1.0 x")).toBe(true)
    expect(stored).not.toContain("\n")
    expect(stored.length).toBe(200)
  })

  test("an absent user agent keeps the Unknown keyword, since there is nothing to retain", () => {
    const value = meta.formatCacheValue("XX", "", 1, "", meta.parseUA(""), "")
    expect(value).toBe("XX||1||Unknown|Unknown")
  })
})

describe("nchan_meta cpu throttling summary", () => {
  let meta: any

  beforeEach(() => {
    meta = loadNchanMeta()
  })

  test("reads cgroup v2 counters", () => {
    expect(
      meta.summariseCpuThrottling({
        nr_periods: 1000,
        nr_throttled: 10,
        throttled_usec: 250000,
      })
    ).toEqual({
      nr_periods: 1000,
      nr_throttled: 10,
      throttled_usec: 250000,
      throttled_pct: 1,
      throttled_avg_ms: 25,
    })
  })

  test("reads cgroup v1 throttled_time nanoseconds", () => {
    expect(
      meta.summariseCpuThrottling({
        nr_periods: 200,
        nr_throttled: 1,
        throttled_time: 5000000,
      })
    ).toEqual({
      nr_periods: 200,
      nr_throttled: 1,
      throttled_usec: 5000,
      throttled_pct: 0.5,
      throttled_avg_ms: 5,
    })
  })

  test("zero throttled periods do not divide by zero", () => {
    expect(
      meta.summariseCpuThrottling({
        nr_periods: 400,
        nr_throttled: 0,
        throttled_usec: 0,
      })
    ).toEqual({
      nr_periods: 400,
      nr_throttled: 0,
      throttled_usec: 0,
      throttled_pct: 0,
      throttled_avg_ms: null,
    })
  })

  test("missing counters stay null", () => {
    expect(meta.summariseCpuThrottling({})).toEqual({
      nr_periods: null,
      nr_throttled: null,
      throttled_usec: null,
      throttled_pct: null,
      throttled_avg_ms: null,
    })
  })
})

// `publish` only needs the request text, the uri, and a subrequest sink, so the
// whole handler runs here against stubs.
describe("nchan_meta publish meta per channel", () => {
  function prepare(meta: any) {
    meta.ngx.shared.system_stats = {
      get: () => "0",
      set: () => {},
      incr: () => 1,
    }
    meta.ngx.shared.ip_cache = { get: () => undefined, set: () => {} }
    meta.ngx.fetch = async () => ({
      text: async () => JSON.stringify({ country: "GB", city: "Blackwood" }),
    })
  }

  function fakeRequest(meta: any, uri: string, payload: unknown) {
    const published: string[] = []
    installPublishFetch(meta, published)
    expect(meta).toBeDefined()
    return {
      uri,
      method: "POST",
      remoteAddress: "203.0.113.5",
      requestText: JSON.stringify(payload),
      headersIn: {
        origin: "https://billiards.tailuge.workers.dev",
        "user-agent": CHROME_WINDOWS,
      },
      subrequest: async (_path: string, opts: { body: string }) => {
        published.push(opts.body)
        return { status: 200, responseText: "" }
      },
      return: () => {},
      published,
    }
  }

  test("table publishes carry only meta.i, not the server timestamp", async () => {
    const meta = loadNchanMeta()
    prepare(meta)
    const r = fakeRequest(meta, "/publish/table/table-123", {
      type: "CHAT",
      data: { message: "hello" },
      senderId: "Luke-zxcos",
    })

    await meta.publish(r)

    const published = JSON.parse(r.published[0])
    expect(Object.keys(published.meta)).toEqual(["i"])
    expect(published.meta.t).toBeUndefined()
    expect(published.meta.ts).toBeUndefined()
    // A base36 counter, not a random hex draw: 6 chars covers 36^6 = 2.2 billion
    // messages, and a counter cannot collide.
    expect(published.meta.i).toMatch(/^[0-9a-z]+$/)
    expect(published.senderId).toBe("Luke-zxcos")
  })

  test("msgId is a counter, so two messages can never share one", async () => {
    const meta = loadNchanMeta()
    prepare(meta)
    const first = fakeRequest(meta, "/publish/table/table-123", {
      type: "CHAT",
      senderId: "a",
    })
    await meta.publish(first)
    const second = fakeRequest(meta, "/publish/table/table-123", {
      type: "CHAT",
      senderId: "b",
    })
    await meta.publish(second)

    expect(JSON.parse(first.published[0]).meta.i).toBe("1")
    expect(JSON.parse(second.published[0]).meta.i).toBe("2")
  })

  test("presence publishes keep enriched meta without the server timestamp", async () => {
    const meta = loadNchanMeta()
    prepare(meta)
    const r = fakeRequest(meta, "/publish/presence/lobby", {
      messageType: "presence",
      type: "join",
      userId: "user-1",
      userName: "Alice",
      meta: { version: "261019.07-4" },
    })

    await meta.publish(r)

    const published = JSON.parse(r.published[0])
    // The message id and default origin are elided on the presence wire.
    expect(published.meta).toMatchObject({
      c: "GB",
      y: "Blackwood",
      v: "261019.07-4",
    })
    expect(published.meta.o).toBeUndefined()
    expect(published.meta.t).toBeUndefined()
    expect(published.meta.i).toBeUndefined()
  })

  test("presence fanout drops the coded message type but the registry keeps it", async () => {
    const meta = loadNchanMeta()
    prepare(meta)
    const registry: Record<string, string> = {}
    meta.ngx.shared.presence_live = {
      get: (key: string) => registry[key],
      set: (key: string, value: string) => {
        registry[key] = value
      },
      delete: (key: string) => {
        delete registry[key]
      },
      keys: () => Object.keys(registry),
    }
    const join = fakeRequest(meta, "/publish/presence/lobby", {
      m: "p",
      t: "j",
      u: "user-1",
      n: "Alice",
    })

    await meta.publish(join)

    // The lobby channel implies presence; the client restores `m` on receipt.
    expect(join.published[0]).not.toContain('"m":"p",')
    expect(JSON.parse(join.published[0])).toMatchObject({ t: "j", u: "user-1" })
    // Elision diffs against the stored frame and the snapshot serves it, so
    // both keep the coded type; the registry also keeps the server timestamp.
    expect(JSON.parse(registry["u:user-1"]).m).toBe("p")
    expect(JSON.parse(join.published[0]).meta.t).toBeUndefined()
    expect(JSON.parse(join.published[0]).meta.i).toBeUndefined()
    expect(JSON.parse(join.published[0]).meta.o).toBeUndefined()
    // The registry keeps the full frame: timestamp, message id, and origin.
    expect(typeof JSON.parse(registry["u:user-1"]).meta.t).toBe("number")
    expect(JSON.parse(registry["u:user-1"]).meta.o).toBe("/")
    expect(typeof JSON.parse(registry["u:user-1"]).meta.i).toBe("string")

    // Other message types on the same channel keep theirs.
    const challenge = fakeRequest(meta, "/publish/presence/lobby", {
      m: "c",
      t: "o",
      u: "user-1",
      e: "user-2",
    })
    await meta.publish(challenge)
    expect(challenge.published[0]).toContain('"m":"c",')
  })

  function requestWithOrigin(meta: any, origin: string) {
    const r = fakeRequest(meta, "/publish/presence/lobby", {
      messageType: "presence",
      type: "join",
      userId: "user-1",
      userName: "Alice",
    })
    r.headersIn.origin = origin
    return r
  }

  test("the GitHub Pages origin is reduced to its path like the Workers host", async () => {
    const meta = loadNchanMeta()
    prepare(meta)

    const root = requestWithOrigin(meta, "https://tailuge.github.io/")
    await meta.publish(root)
    expect(JSON.parse(root.published[0]).meta.o).toBeUndefined()

    const deep = requestWithOrigin(
      meta,
      "https://tailuge.github.io/billiards/lobby.html"
    )
    await meta.publish(deep)
    expect(JSON.parse(deep.published[0]).meta.o).toBe("/billiards/lobby.html")
  })

  test("other origins are kept verbatim", async () => {
    const meta = loadNchanMeta()
    prepare(meta)
    const r = requestWithOrigin(meta, "https://example.com/x.html")

    await meta.publish(r)

    expect(JSON.parse(r.published[0]).meta.o).toBe("https://example.com/x.html")
  })

  test("presence wire drops the message id and default origin but keeps country", async () => {
    const meta = loadNchanMeta()
    prepare(meta)
    const registry: Record<string, string> = {}
    meta.ngx.shared.presence_live = {
      get: (key: string) => registry[key],
      set: (key: string, value: string) => {
        registry[key] = value
      },
      delete: (key: string) => {
        delete registry[key]
      },
      keys: () => Object.keys(registry),
    }
    const r = requestWithOrigin(meta, "https://tailuge.github.io")
    meta.ngx.fetch = async (url: string, opts: { body?: string } = {}) => {
      if (String(url).includes("/internal/publish/")) {
        if (opts.body) r.published.push(opts.body)
        return { status: 200, text: async () => "" }
      }
      return {
        text: async () => JSON.stringify({ country: "KR", city: "Seoul" }),
      }
    }

    await meta.publish(r)

    const wire = JSON.parse(r.published[0])
    expect(wire.meta.i).toBeUndefined()
    expect(wire.meta.o).toBeUndefined()
    expect(wire.meta.c).toBe("KR")
    expect(wire.meta.y).toBe("Seoul")
    const stored = JSON.parse(registry["u:user-1"])
    expect(stored.meta.o).toBe("/")
    expect(stored.meta.c).toBe("KR")
    expect(typeof stored.meta.i).toBe("string")
  })
})

// The online count is derived from the presence registry, not from the retired
// online_users zone: keys are "u:<userId>" and the value is the published frame.
describe("nchan_meta online users derived from presence_live", () => {
  function fakePresenceDict(entries: Record<string, string>) {
    return {
      keys: () => Object.keys(entries),
      get: (key: string) => entries[key],
      set: () => undefined,
      delete: () => undefined,
    }
  }

  function load(frames: Record<string, unknown>) {
    const meta = loadNchanMeta()
    const entries: Record<string, string> = {}
    Object.keys(frames).forEach((userId) => {
      entries["u:" + userId] = JSON.stringify(frames[userId])
    })
    meta.ngx.shared.presence_live = fakePresenceDict(entries)
    return meta
  }

  test("lists ids from live presence frames", () => {
    const now = Date.now()
    const meta = load({
      "user-b": { u: "user-b", n: "Bob", meta: { t: now } },
      "user-a": { u: "user-a", n: "Alice", meta: { t: now } },
    })

    // Sorted by display name, so the dashboard list is stable between polls.
    expect(meta.getOnlineUsers()).toEqual(["user-a", "user-b"])
  })

  test("snapshot drops transport-only and server-only fields but the stored frame keeps them", () => {
    const now = Date.now()
    const meta = load({
      "user-a": {
        m: "p",
        t: "h",
        u: "user-a",
        n: "Alice",
        meta: { t: now, i: "7", c: "GB" },
      },
      "user-b": {
        messageType: "presence",
        type: "join",
        userId: "user-b",
        userName: "Bob",
        meta: { t: now, i: "8" },
      },
    })
    const r: any = {
      uri: "/api/online/presence",
      method: "GET",
      args: {},
      headersIn: {},
      headersOut: {},
      return: (status: number, text = "") => {
        r.status = status
        r.responseBody = text
      },
    }

    meta.online_presence_api(r)

    // Sorted by display name: Alice (compact frame), then Bob (canonical frame).
    const body = JSON.parse(r.responseBody)
    expect(body.ts).toBeUndefined()
    expect(body.users).toHaveLength(2)
    expect(body.users[0].meta).toEqual({ c: "GB" })
    expect(body.users[0].t).toBeUndefined()
    expect(body.users[1].meta).toBeUndefined()
    expect(body.users[1].type).toBeUndefined()
    // The registry keeps what the projection drops: the id is the elision base,
    // the timestamp feeds the sweep and TTL checks, and the type must stay for
    // every later fanout frame.
    expect(
      JSON.parse(meta.ngx.shared.presence_live.get("u:user-a")).meta.i
    ).toBe("7")
    expect(
      JSON.parse(meta.ngx.shared.presence_live.get("u:user-a")).meta.t
    ).toBe(now)
    expect(JSON.parse(meta.ngx.shared.presence_live.get("u:user-b")).type).toBe(
      "join"
    )
  })

  test("snapshot drops the message id and default origin but keeps country", () => {
    const now = Date.now()
    const meta = load({
      "user-a": {
        m: "p",
        t: "h",
        u: "user-a",
        n: "Alice",
        meta: { t: now, i: "7", o: "/", c: "KR", y: "Seoul" },
      },
    })
    const r: any = {
      uri: "/api/online/presence",
      method: "GET",
      args: {},
      headersIn: {},
      headersOut: {},
      return: (status: number, text = "") => {
        r.status = status
        r.responseBody = text
      },
    }

    meta.online_presence_api(r)

    const body = JSON.parse(r.responseBody)
    expect(body.users[0].meta).toEqual({ c: "KR", y: "Seoul" })
    // The stored frame still carries the message id and default origin.
    const stored = JSON.parse(meta.ngx.shared.presence_live.get("u:user-a"))
    expect(stored.meta).toEqual({ t: now, i: "7", o: "/", c: "KR", y: "Seoul" })
  })

  test("snapshot keeps a non-default origin", () => {
    const now = Date.now()
    const meta = load({
      "user-a": {
        m: "p",
        t: "h",
        u: "user-a",
        n: "Alice",
        meta: { t: now, o: "https://example.com", c: "GB" },
      },
    })
    const r: any = {
      uri: "/api/online/presence",
      method: "GET",
      args: {},
      headersIn: {},
      headersOut: {},
      return: (status: number, text = "") => {
        r.status = status
        r.responseBody = text
      },
    }

    meta.online_presence_api(r)

    const body = JSON.parse(r.responseBody)
    expect(body.users[0].meta).toEqual({
      o: "https://example.com",
      c: "GB",
    })
  })

  test("snapshot drops empty table, arena and options but the stored frame keeps them", () => {
    const now = Date.now()
    const meta = load({
      "user-a": {
        m: "p",
        t: "h",
        u: "user-a",
        n: "Alice",
        r: "sagu",
        T: "",
        A: "",
        o: {},
        meta: { t: now, c: "GB" },
      },
      "user-b": {
        m: "p",
        t: "h",
        u: "user-b",
        n: "Bob",
        r: "sagu",
        T: "tbl-1",
        A: "arena-1",
        o: { tableSize: "5" },
        meta: { t: now },
      },
      "user-c": {
        messageType: "presence",
        type: "heartbeat",
        userId: "user-c",
        userName: "Cara",
        tableId: "",
        arenaId: "",
        options: {},
        meta: { t: now },
      },
    })
    const r: any = {
      uri: "/api/online/presence",
      method: "GET",
      args: {},
      headersIn: {},
      headersOut: {},
      return: (status: number, text = "") => {
        r.status = status
        r.responseBody = text
      },
    }

    meta.online_presence_api(r)

    const body = JSON.parse(r.responseBody)
    // Sorted by display name: Alice (compact), Bob (compact, real values), Cara
    // (canonical). Empty values are omitted in either spelling; real ones stay.
    expect(body.users[0]).toMatchObject({ u: "user-a", n: "Alice" })
    expect(body.users[0].T).toBeUndefined()
    expect(body.users[0].A).toBeUndefined()
    expect(body.users[0].o).toBeUndefined()
    expect(body.users[1]).toMatchObject({
      T: "tbl-1",
      A: "arena-1",
      o: { tableSize: "5" },
    })
    expect(body.users[2].tableId).toBeUndefined()
    expect(body.users[2].arenaId).toBeUndefined()
    expect(body.users[2].options).toBeUndefined()
    // The registry keeps the empties: it is the elision diff base, and `""` is
    // the explicit-clear spelling the publish path relies on.
    const storedA = JSON.parse(meta.ngx.shared.presence_live.get("u:user-a"))
    expect(storedA.T).toBe("")
    expect(storedA.A).toBe("")
    expect(storedA.o).toEqual({})
    const storedC = JSON.parse(meta.ngx.shared.presence_live.get("u:user-c"))
    expect(storedC.tableId).toBe("")
    expect(storedC.arenaId).toBe("")
    expect(storedC.options).toEqual({})
  })

  test("slim snapshot (?s=1) returns names pairs, omits empty challenges, and keeps held offers", () => {
    const now = Date.now()
    const meta = load({
      "user-b": {
        messageType: "presence",
        type: "join",
        userId: "user-b",
        userName: "Bob",
        meta: { t: now },
      },
      "user-a": {
        m: "p",
        t: "h",
        u: "user-a",
        n: "Alice",
        meta: { t: now },
      },
      "user-nameless": {
        m: "p",
        t: "h",
        u: "user-nameless",
        meta: { t: now },
      },
    })
    const makeReq = (args: Record<string, string>) => {
      const r: any = {
        uri: "/api/online/presence",
        method: "GET",
        args,
        headersIn: {},
        headersOut: {},
        return: (status: number, text = "") => {
          r.status = status
          r.responseBody = text
        },
      }
      return r
    }

    // Plain URL omits empty challenges and returns users.
    const plainReq = makeReq({})
    meta.online_presence_api(plainReq)
    const plainBody = JSON.parse(plainReq.responseBody)
    expect(plainBody.ts).toBeUndefined()
    expect(plainBody.users).toHaveLength(3)
    expect(plainBody.challenges).toBeUndefined()

    // ?s=1 returns flat [name, id, ...] sorted by display name and omits users/challenges.
    const slimReq = makeReq({ s: "1" })
    meta.online_presence_api(slimReq)
    const slimBody = JSON.parse(slimReq.responseBody)
    expect(slimBody.ts).toBeUndefined()
    expect(slimBody.users).toBeUndefined()
    expect(slimBody.challenges).toBeUndefined()
    expect(slimBody.names).toEqual([
      "",
      "user-nameless",
      "Alice",
      "user-a",
      "Bob",
      "user-b",
    ])

    // Held offers for uid still ride ?s=1&uid=<id>.
    const offer = {
      m: "c",
      t: "o",
      u: "user-b",
      n: "Bob",
      e: "user-a",
      r: "8ball",
      T: "tbl-9",
      meta: { i: "9", t: now, o: "/", c: "KR" },
    }
    meta.ngx.shared.challenges_live = fakePresenceDict({
      "c:user-b|user-a": JSON.stringify(offer),
    })
    const slimUidReq = makeReq({ s: "1", uid: "user-a" })
    meta.online_presence_api(slimUidReq)
    const slimUidBody = JSON.parse(slimUidReq.responseBody)
    expect(slimUidBody.names).toEqual(slimBody.names)
    expect(slimUidBody.challenges).toEqual([{ ...offer, meta: { c: "KR" } }])
  })

  test("drops frames older than the presence TTL", () => {
    const now = Date.now()
    const meta = load({
      stale: { u: "stale", n: "Stale", meta: { t: now - 131 * 1000 } },
      fresh: { u: "fresh", n: "Fresh", meta: { t: now } },
    })

    expect(meta.getOnlineUsers()).toEqual(["fresh"])
  })

  test("skips unparseable entries instead of throwing", () => {
    const now = Date.now()
    const meta = load({ ok: { u: "ok", n: "Ok", meta: { t: now } } })
    const dict = meta.ngx.shared.presence_live
    const get = dict.get
    dict.get = (key: string) => (key === "u:broken" ? "{not json" : get(key))
    const keys = dict.keys
    dict.keys = () => ["u:broken"].concat(keys())

    expect(meta.getOnlineUsers()).toEqual(["ok"])
  })

  test("returns an empty list when the registry is empty", () => {
    const meta = load({})

    expect(meta.getOnlineUsers()).toEqual([])
  })
})

// The history sampler buckets samples by 10 minutes and stores that bucket's
// peak count; an unchanged count (heartbeats) writes nothing.
describe("nchan_meta presence history sampling", () => {
  function load(count: number, last?: string) {
    const meta = loadNchanMeta()
    const writes: [string, string][] = []
    const store = new Map<string, string>()
    if (last !== undefined) store.set("last", last)
    let online = count
    meta.ngx.shared.presence_live = {
      keys: () => Array.from({ length: online }, (_, i) => `u:user-${i}`),
    }
    meta.ngx.shared.presence_history = {
      get: (key: string) => store.get(key),
      set: (key: string, value: string) => {
        store.set(key, value)
        // The daily-peak record shares this zone (see the peak suite below), but
        // it is not a presence sample, so it stays out of `writes`.
        if (key !== "peak") writes.push([key, value])
      },
    }
    return {
      meta,
      writes,
      store,
      setCount: (n: number) => {
        online = n
      },
    }
  }

  afterEach(() => jest.useRealTimers())

  test("stores a sample when the online count changes", () => {
    const { meta, writes } = load(3, "2")

    meta.recordPresenceCount()

    expect(writes).toHaveLength(2)
    expect(writes[0][0]).toMatch(/^s:\d+$/)
    expect(writes[0][1]).toBe("3")
    expect(writes[1]).toEqual(["last", "3"])
  })

  test("writes nothing while heartbeats leave the count unchanged", () => {
    const { meta, writes } = load(3, "3")

    meta.recordPresenceCount()

    expect(writes).toEqual([])
  })

  test("starts the series on the first sample", () => {
    const { meta, writes } = load(0, undefined)

    meta.recordPresenceCount()

    expect(writes[1]).toEqual(["last", "0"])
  })

  test("keeps one bucket per 10 minutes, holding its peak count", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:00:05Z"))
    const { meta, writes, store, setCount } = load(2, "1")

    meta.recordPresenceCount()
    setCount(5)
    meta.recordPresenceCount()
    setCount(3)
    meta.recordPresenceCount()

    // Same key three times: 2, then the higher 5, then the lower 3 is skipped.
    expect(writes.filter(([key]) => key !== "last")).toEqual([
      ["s:1792576800000", "2"],
      ["s:1792576800000", "5"],
    ])
    expect(store.get("s:1792576800000")).toBe("5")
    expect(store.get("last")).toBe("3")
  })

  test("rolls over to a new bucket at the 10 minute boundary", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:09:59Z"))
    const { meta, writes, setCount } = load(4, "3")

    meta.recordPresenceCount()
    jest.setSystemTime(new Date("2026-10-21T10:10:00Z"))
    setCount(1)
    meta.recordPresenceCount()

    expect(writes.map(([key]) => key)).toEqual([
      "s:1792576800000",
      "last",
      "s:1792577400000",
      "last",
    ])
  })
})

// The day's peak online count goes to Upstash as it rises, in the shape the
// usage counters use. The first frame of a day reads the stored value, so a
// restart does not rewrite every count up to the persisted peak.
describe("nchan_meta daily online peak", () => {
  const DAY = '{"date":"2026-10-21"}'

  // The maximum lives in the sampler's shared zone, so the stub has to behave
  // like one. Two `load()` calls can be given the same dict to stand in for the
  // two nginx workers sharing it.
  function makeDict() {
    const store = new Map<string, string>()
    return {
      get: (key: string) => store.get(key),
      set: (key: string, value: string) => {
        store.set(key, value)
      },
      delete: (key: string) => {
        store.delete(key)
      },
      keys: () => [...store.keys()],
    }
  }

  function load(count: number, redisImpl: any, dict: any = makeDict()) {
    const meta = loadNchanMeta(null, redisImpl)
    let online = count
    meta.ngx.shared.presence_live = {
      keys: () => Array.from({ length: online }, (_, i) => `u:user-${i}`),
    }
    meta.ngx.shared.presence_history = dict
    return {
      meta,
      setCount: (n: number) => {
        online = n
      },
    }
  }

  afterEach(() => jest.useRealTimers())

  test("seeds the in-memory maximum from Upstash, then writes a new peak", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:00:00Z"))
    const calls: any[][] = []
    const { meta } = load(7, (...args: any[]) => {
      calls.push(args)
      return Promise.resolve(null)
    })

    await meta.recordPresenceCount()

    expect(calls).toEqual([
      ["ZSCORE", "onlinePeakUsage", DAY],
      ["ZADD", "onlinePeakUsage", "GT", "7", DAY],
    ])
  })

  test("writes only when the count is a new maximum", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:00:00Z"))
    const calls: any[][] = []
    const { meta, setCount } = load(7, (...args: any[]) => {
      calls.push(args)
      return Promise.resolve(null)
    })

    await meta.recordPresenceCount()
    setCount(5)
    await meta.recordPresenceCount()
    setCount(9)
    await meta.recordPresenceCount()
    await meta.recordPresenceCount()

    expect(calls.filter(([cmd]) => cmd === "ZADD")).toEqual([
      ["ZADD", "onlinePeakUsage", "GT", "7", DAY],
      ["ZADD", "onlinePeakUsage", "GT", "9", DAY],
    ])
  })

  test("keeps the stored peak, so a restart does not write up to it again", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:00:00Z"))
    const calls: any[][] = []
    const { meta, setCount } = load(7, (...args: any[]) => {
      calls.push(args)
      return Promise.resolve(args[0] === "ZSCORE" ? "12" : 1)
    })

    await meta.recordPresenceCount()
    expect(calls).toEqual([["ZSCORE", "onlinePeakUsage", DAY]])

    // A new maximum still goes out.
    setCount(13)
    await meta.recordPresenceCount()
    expect(calls[1]).toEqual(["ZADD", "onlinePeakUsage", "GT", "13", DAY])
  })

  test("a failed read still writes the peak", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:00:00Z"))
    const calls: any[][] = []
    const { meta } = load(4, (...args: any[]) => {
      calls.push(args)
      return args[0] === "ZSCORE"
        ? Promise.reject(new Error("upstash down"))
        : Promise.resolve(1)
    })

    await meta.recordPresenceCount()

    expect(calls).toEqual([
      ["ZSCORE", "onlinePeakUsage", DAY],
      ["ZADD", "onlinePeakUsage", "GT", "4", DAY],
    ])
  })

  test("both workers share the maximum, so a new peak is one write", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-21T10:00:00Z"))
    const calls: any[][] = []
    const redis = (...args: any[]) => {
      calls.push(args)
      return Promise.resolve(null)
    }
    const dict = makeDict()
    const a = load(7, redis, dict)
    const b = load(7, redis, dict)

    await a.meta.recordPresenceCount()
    // The second worker reads the maximum the first one published: it neither
    // seeds nor writes the same count again.
    await b.meta.recordPresenceCount()

    expect(calls.filter(([cmd]) => cmd === "ZSCORE")).toHaveLength(1)
    expect(calls.filter(([cmd]) => cmd === "ZADD")).toEqual([
      ["ZADD", "onlinePeakUsage", "GT", "7", DAY],
    ])

    b.setCount(9)
    await b.meta.recordPresenceCount()
    // Worker A saw the same rise already, so 9 is not a new maximum for it.
    a.setCount(9)
    await a.meta.recordPresenceCount()

    expect(calls.filter(([cmd]) => cmd === "ZADD")).toEqual([
      ["ZADD", "onlinePeakUsage", "GT", "7", DAY],
      ["ZADD", "onlinePeakUsage", "GT", "9", DAY],
    ])
  })
})

// /api/stats must not park the worker on a whole-log read, so the reader takes
// bounded windows from the end of the file, widens them until it has the
// requested number of useful records, and filters the noisy ones out.
describe("nchan_meta error log tail reader", () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "njs-log-"))
  })

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function writeLog(name: string, lines: string[]): string {
    const file = path.join(dir, name)
    fs.writeFileSync(file, lines.join("\n"))
    return file
  }

  // Wraps readSync so a test can prove the whole file was not read.
  function countingFs() {
    const bytes = { read: 0 }
    return {
      fs: {
        openSync: fs.openSync,
        closeSync: fs.closeSync,
        fstatSync: fs.fstatSync,
        readSync: (
          fd: number,
          buffer: any,
          offset: number,
          length: number,
          position: number
        ) => {
          const n = fs.readSync(fd, buffer, offset, length, position)
          bytes.read += n
          return n
        },
      },
      bytesRead: () => bytes.read,
    }
  }

  test("returns the whole log when it fits in one window", () => {
    const file = writeLog("small.log", ["first", "second", "third"])
    const meta = loadNchanMeta(fs)

    expect(meta.readLogTail(file, 100)).toEqual(["first", "second", "third"])
  })

  test("does not keep the empty record after the final newline", () => {
    const file = path.join(dir, "newline.log")
    fs.writeFileSync(file, "one\ntwo\n")
    const meta = loadNchanMeta(fs)

    expect(meta.readLogTail(file, 100)).toEqual(["one", "two"])
  })

  test("returns complete records from a log larger than the window", () => {
    const lines = Array.from(
      { length: 500 },
      (_, i) => `line-${i} ${"x".repeat(100)}`
    )
    const file = writeLog("large.log", lines)
    const counting = countingFs()
    const meta = loadNchanMeta(counting.fs)

    const tail = meta.readLogTail(file, 100)

    // The window begins mid-file, so the leading fragment must be discarded and
    // the first record returned whole.
    expect(tail).toHaveLength(100)
    expect(tail[0]).toBe(lines[400])
    expect(tail[99]).toBe(lines[499])
    expect(counting.bytesRead()).toBeLessThan(fs.statSync(file).size)
  })

  test("widens the window backwards until it has the requested number of records", () => {
    const lines = Array.from(
      { length: 150 },
      (_, i) => `line-${i} ${"y".repeat(900)}`
    )
    const file = writeLog("long.log", lines)
    const meta = loadNchanMeta(fs)

    const tail = meta.readLogTail(file, 100)

    // 16 KB holds ~18 of these records, so the window has to double a few times.
    expect(tail).toHaveLength(100)
    expect(tail.every((line) => line.startsWith("line-"))).toBe(true)
    expect(tail[0]).toBe(lines[50])
    expect(tail[99]).toBe(lines[149])
  })

  test("keeps widening past a tail that is nothing but noise", () => {
    const useful = Array.from(
      { length: 120 },
      (_, i) =>
        `2026/10/24 12:00:00 [warn] 29#29: *9 js: API: tidy removed ${i}`
    )
    const noise = Array.from(
      { length: 400 },
      () =>
        "2026/10/24 12:00:01 [info] 29#29: *2 client 1.2.3.4 closed keepalive connection"
    )
    const file = writeLog("noise-tail.log", useful.concat(noise))
    const meta = loadNchanMeta(fs)

    const tail = meta.readLogTail(file, 100)

    // The last 16 KB is all noise, so only widening finds the records behind it.
    expect(tail).toHaveLength(100)
    expect(tail[0]).toBe(useful[20])
    expect(tail[99]).toBe(useful[119])
  })

  test("drops keepalive and socket noise before taking the tail", () => {
    const lines = [
      "2026/10/24 12:00:00 [warn] 29#29: *1 js: Stats data",
      "2026/10/24 12:00:01 [info] 29#29: *2 client 1.2.3.4 closed keepalive connection",
      "2026/10/24 12:00:02 [error] 29#29: *3 recv() failed (107: Socket not connected)",
      "2026/10/24 12:00:03 [warn] 29#29: *4 js: API: tidy removed 1",
    ]
    const file = writeLog("noise.log", lines)
    const meta = loadNchanMeta(fs)

    expect(meta.readLogTail(file, 100)).toEqual([lines[0], lines[3]])
  })

  test("missing and empty logs have an empty tail", () => {
    const meta = loadNchanMeta(fs)
    const empty = writeLog("empty.log", [])

    expect(meta.readLogTail(path.join(dir, "absent.log"), 100)).toEqual([])
    expect(meta.readLogTail(empty, 100)).toEqual([])
  })
})

// /api/referrers feeds the usage page: the per-IP rref: lists are summed per
// site, the known high-volume sources roll up to their root, and our own
// hosts are labelled with their path and lead the table as self-navigation.
describe("referrer aggregation for the usage page", () => {
  const meta = loadNchanMeta()
  const encode = (url: string) => encodeURIComponent(url)
  const cache = (lists: string[]) => {
    const entries: Record<string, string> = {}
    lists.forEach((list, index) => {
      entries[`rref:10.x.x.${index}`] = list
    })
    return entries
  }

  test("sums per-site counts and rolls the known sources onto their root", () => {
    const rows = meta.aggregateReferrers(
      cache([
        `2|${encode("https://tailuge.github.io/billiards/game.html")},1|${encode("https://tailuge.github.io/lobby.html")}`,
        `1|${encode("https://github.com/tailuge/billiards/releases")},2|${encode("https://example.com/page")}`,
      ])
    )

    expect(rows).toEqual([
      { ref: "https://tailuge.github.io/", count: 3 },
      { ref: "https://example.com/page", count: 2 },
      { ref: "https://github.com/tailuge/billiards", count: 1 },
    ])
  })

  test("labels our own hosts with their path and lists them first", () => {
    const rows = meta.aggregateReferrers(
      cache([
        `1|${encode("https://billiards.tailuge.workers.dev/game.html")},1|${encode("https://billiards.tailuge.workers.dev/game.html")}`,
        `4|${encode("https://billiards.tailuge.workers.dev/lobby")},1|${encode("https://billiards.tailuge.workers.dev/")}`,
        `1|${encode("https://nchanproxy.tailuge.workers.dev/")}`,
        `2|${encode("https://billiards-network.onrender.com/usage.html")}`,
        `9|${encode("https://example.com/page")}`,
      ])
    )

    expect(rows).toEqual([
      { ref: "/lobby", count: 4 },
      { ref: "/game.html", count: 2 },
      { ref: "/usage.html", count: 2 },
      { ref: "/", count: 1 },
      { ref: "https://example.com/page", count: 9 },
      { ref: "https://nchanproxy.tailuge.workers.dev/", count: 1 },
    ])
  })

  test("ignores malformed entries instead of inventing rows", () => {
    const rows = meta.aggregateReferrers({
      "rref:10.x.x.1": `not-a-pair,x|y,0|${encode("https://example.com/zero")}`,
      "rref:10.x.x.2": encode("https://example.com/bare"),
    })

    expect(rows).toEqual([])
  })
})

describe("nchan net_stats breakdown and reconciliation", () => {
  function makeSharedDict(initial: Record<string, string> = {}) {
    const store = new Map<string, string>(Object.entries(initial))
    return {
      get: (k: string) => store.get(k),
      set: (k: string, v: string) => store.set(k, String(v)),
      delete: (k: string) => store.delete(k),
      incr: (k: string, delta: number) => {
        const next = (parseInt(store.get(k) || "0", 10) || 0) + delta
        store.set(k, String(next))
        return next
      },
      keys: () => Array.from(store.keys()),
    }
  }

  function setupNetMeta(fsImpl: any = null) {
    const meta = loadNchanMeta(fsImpl)
    meta.ngx.shared.net_stats = makeSharedDict()
    meta.ngx.shared.presence_live = makeSharedDict()
    meta.ngx.shared.leave_grace = makeSharedDict()
    meta.ngx.shared.presence_history = makeSharedDict()
    meta.ngx.shared.challenge_live = makeSharedDict()
    meta.ngx.shared.challenges_live = makeSharedDict()
    meta.ngx.shared.tables_seen = makeSharedDict()
    meta.ngx.shared.system_stats = makeSharedDict({
      start_time: String(Date.now()),
    })
    meta.ngx.shared.ip_cache = makeSharedDict({
      "192.0.2.0": "US|New York|Win|Chr|1",
    })
    return meta
  }

  function makeReq(
    uri: string,
    body = "",
    headers: Record<string, string> = {},
    args: Record<string, string> = {}
  ) {
    const req: any = {
      uri,
      method: body ? "POST" : "GET",
      remoteAddress: "192.0.2.1",
      requestText: body,
      headersIn: {
        "x-forwarded-for": "192.0.2.1",
        "user-agent": "test",
        ...headers,
      },
      headersOut: {},
      args,
      status: 0,
      responseBody: "",
      subrequest: async () => ({ status: 200, responseText: "" }),
      return: (status: number, text = "") => {
        req.status = status
        req.responseBody = text
      },
      log: () => {},
      error: () => {},
    }
    return req
  }

  test("splits presence.out by join, leave, challenge, change, auto_leave, and suppresses legacy heartbeats", async () => {
    const meta = setupNetMeta()

    // 2 subscribers on presence/lobby
    await meta.presence_sub(makeReq("/sub/presence"))
    await meta.presence_sub(makeReq("/sub/presence"))

    // join
    await meta.publish(
      makeReq(
        "/publish/presence/lobby",
        JSON.stringify({ m: "p", t: "j", u: "u1", n: "Alice" })
      )
    )
    // challenge
    await meta.publish(
      makeReq(
        "/publish/presence/lobby",
        JSON.stringify({ m: "c", t: "o", u: "u1", target: "u2" })
      )
    )
    // legacy heartbeat (suppressed)
    const hbReq = makeReq(
      "/publish/presence/lobby",
      JSON.stringify({ m: "p", t: "h", u: "u1" })
    )
    await meta.publish(hbReq)
    expect(hbReq.status).toBe(204)
    // explicit leave
    await meta.publish(
      makeReq(
        "/publish/presence/lobby",
        JSON.stringify({ m: "p", t: "l", u: "u1" })
      )
    )

    // /api/presence/heartbeat: first seeds u2 ("change"), second identical is silent, third with tableId fans out ("change")
    await meta.presence_heartbeat(
      makeReq(
        "/api/presence/heartbeat",
        JSON.stringify({ m: "p", t: "h", u: "u2", n: "Bob" })
      )
    )
    await meta.presence_heartbeat(
      makeReq(
        "/api/presence/heartbeat",
        JSON.stringify({ m: "p", t: "h", u: "u2", n: "Bob" })
      )
    )
    await meta.presence_heartbeat(
      makeReq(
        "/api/presence/heartbeat",
        JSON.stringify({ m: "p", t: "h", u: "u2", n: "Bob", T: "tbl-1" })
      )
    )

    // auto_leave on presence unsubscribe
    await meta.presence_unsub(
      makeReq("/unsub/presence", "", { "X-User-Id": "u2" })
    )
    meta.ngx.shared.leave_grace.set("u2", String(Date.now() - 6000))
    meta.ngx.shared.presence_live.delete("u:u2")
    await meta.flushExpiredLeaves(makeReq("/publish/presence/lobby"))

    const historyReq = makeReq("/api/net/history")
    meta.net_history_api(historyReq)
    const history = JSON.parse(historyReq.responseBody)

    expect(history.totals["presence.subs"]).toBe(2)
    expect(history.totals["presence.unsubs"]).toBe(1)
    expect(history.totals["presence.msg.join"]).toBe(1)
    expect(history.totals["presence.msg.challenge"]).toBe(1)
    expect(history.totals["presence.msg.legacy_hb"]).toBe(1)
    expect(history.totals["presence.msg.leave"]).toBe(1)
    expect(history.totals["presence.msg.change"]).toBe(2)
    expect(history.totals["presence.msg.auto_leave"]).toBe(1)

    const sumSubtypes =
      (history.totals["presence.out.join"] || 0) +
      (history.totals["presence.out.challenge"] || 0) +
      (history.totals["presence.out.leave"] || 0) +
      (history.totals["presence.out.change"] || 0) +
      (history.totals["presence.out.auto_leave"] || 0)
    expect(sumSubtypes).toBe(history.totals["presence.out"])
    expect(history.totals["presence.out.join"]).toBeGreaterThan(0)
    expect(history.totals["presence.out.change"]).toBeGreaterThan(0)
    expect(history.totals["presence.out.leave"] || 0).toBe(0)
    expect(history.totals["presence.out.auto_leave"]).toBeGreaterThan(0)
  })

  test("tracks table subscribe/spectator/unsubscribe churn and auto_leave", async () => {
    const meta = setupNetMeta()
    const published: string[] = []
    installPublishFetch(meta, published)

    meta.table_sub(
      makeReq("/sub/table/t1", "", {
        "X-User-Id": "p1",
        "X-Nchan-Channel-Id": "t1",
      })
    )
    meta.table_sub(
      makeReq(
        "/sub/table/t1",
        "",
        { "X-User-Id": "s1", "X-Nchan-Channel-Id": "t1" },
        { spectator: "1" }
      )
    )
    // A replacement connection carries the cursor the client last saw.
    meta.table_sub(
      makeReq(
        "/sub/table/t1",
        "",
        { "X-User-Id": "p1", "X-Nchan-Channel-Id": "t1" },
        { last_event_id: "1796549244:0" }
      )
    )
    await meta.table_unsub(
      makeReq("/unsub/table/t1", "", {
        "X-User-Id": "p1",
        "X-Nchan-Channel-Id": "t1",
      })
    )

    const historyReq = makeReq("/api/net/history")
    meta.net_history_api(historyReq)
    const history = JSON.parse(historyReq.responseBody)

    expect(history.totals["table.subs"]).toBe(3)
    expect(history.totals["table.spectator_subs"]).toBe(1)
    expect(history.totals["table.reconnects"]).toBe(1)
    expect(history.totals["table.unsubs"]).toBe(1)
    expect(history.totals["table.msg.auto_leave"]).toBe(1)
    expect(history.totals["table.out.auto_leave"]).toBe(
      history.totals["table.out"]
    )
    // The auto-leave frame leaves without a server timestamp too; the client
    // rebuilds meta.ts from the Nchan frame id.
    const leave = published.map((b) => JSON.parse(b))[0]
    expect(leave.type).toBe("table:leave")
    expect(leave.meta.ts).toBeUndefined()
    expect(leave.meta.t).toBeUndefined()
    expect(typeof leave.meta.msgId).toBe("string")
    expect(leave.meta.origin).toBe("internal")
  })

  test("reconciles accounted_bytes against tx_bytes in net_history_api", async () => {
    const procNetDev = [
      "Inter-|   Receive                                                |  Transmit",
      " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets",
      "    lo:    1000      10    0    0    0     0          0         0     1000      10",
      "  eth0:   50000     100    0    0    0     0          0         0    10000     100",
    ].join("\n")
    const fsStub = {
      readFileSync: (p: string) => {
        if (p === "/proc/net/dev") return procNetDev
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" })
      },
    }
    const meta = setupNetMeta(fsStub)
    await meta.publish(
      makeReq(
        "/publish/presence/lobby",
        JSON.stringify({ m: "p", t: "j", u: "u1" })
      )
    )

    const historyReq = makeReq("/api/net/history")
    meta.net_history_api(historyReq)
    const history = JSON.parse(historyReq.responseBody)

    expect(history.tx_bytes).toBe(10000)
    // Header bytes are counted now, so the publish that ran above leaves a
    // publish.hdr_out slice in accounted egress next to the fan-out.
    expect(history.totals["publish.hdr_out"]).toBeGreaterThan(0)
    expect(history.accounted_bytes).toBe(
      history.totals["presence.out"] + history.totals["publish.hdr_out"]
    )
    expect(history.unaccounted_bytes).toBe(10000 - history.accounted_bytes)
  })

  // `start_time` is a shared-dict entry and used to expire after a day, which
  // rebased it to "now": the chart then started at that minute and hid the
  // minutes already recorded. The buckets decide what was measured.
  test("keeps minutes recorded before a rewritten start time", () => {
    const meta = setupNetMeta()
    const nowMinute = Math.floor(Date.now() / 60000)
    meta.ngx.shared.net_stats.set(
      "n:" + (nowMinute - 90),
      JSON.stringify({ "presence.out": 4096 })
    )
    meta.ngx.shared.system_stats.set(
      "start_time",
      String((nowMinute - 5) * 60000)
    )

    const historyReq = makeReq("/api/net/history")
    meta.net_history_api(historyReq)
    const history = JSON.parse(historyReq.responseBody)

    expect(history.minutes).toBe(91)
    expect(history.totals["presence.out"]).toBe(4096)
  })

  test("counts KV request bytes as egress and leaves KV responses out of it", async () => {
    const procNetDev = [
      "Inter-|   Receive                                                |  Transmit",
      " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets",
      "  eth0:   50000     100    0    0    0     0          0         0    10000     100",
    ].join("\n")
    const fsStub = {
      readFileSync: (p: string) => {
        if (p === "/proc/net/dev") return procNetDev
        throw Object.assign(new Error("ENOENT"), { code: "ENOENT" })
      },
    }
    const meta = setupNetMeta(fsStub)
    await meta.publish(
      makeReq(
        "/publish/presence/lobby",
        JSON.stringify({ m: "p", t: "j", u: "u1" })
      )
    )

    // Same shape noteUpstash() writes: the request bodies are outbound, the
    // response bodies come back inbound. Merge into the minute the publish
    // already wrote rather than replacing its presence counters.
    const key = "n:" + Math.floor(Date.now() / 60000)
    const bucket = JSON.parse(meta.ngx.shared.net_stats.get(key) || "{}")
    bucket["up.calls"] = 3
    bucket["up.in"] = 400
    bucket["up.out"] = 9000
    meta.ngx.shared.net_stats.set(key, JSON.stringify(bucket))

    const historyReq = makeReq("/api/net/history")
    meta.net_history_api(historyReq)
    const history = JSON.parse(historyReq.responseBody)

    expect(history.totals["up.in"]).toBe(400)
    expect(history.totals["up.out"]).toBe(9000)
    // up.in is added to accounted egress, so it leaves the residual; up.out is
    // inbound and must not be added, or accounted would claim bytes tx never sent.
    expect(history.accounted_bytes).toBe(
      history.totals["presence.out"] + history.totals["publish.hdr_out"] + 400
    )
    expect(history.unaccounted_bytes).toBe(10000 - history.accounted_bytes)
  })
})

// upstash.njs attributes every call twice: once in the aggregate `up.*` set and
// once under `up.<scope>.*`. Loaded for real rather than stubbed, because the key
// names are the contract the dashboard panel reads.
describe("upstash caller attribution", () => {
  function loadUpstash(responseBody: string) {
    const file = path.resolve(process.cwd(), "docker/upstash.njs")
    const source = fs
      .readFileSync(file, "utf-8")
      .replace(/^export default \{[\s\S]*?\};$/m, "")
    const store = new Map<string, string>()
    const ngx = {
      log: () => {},
      WARN: "warn",
      fetch: async () => ({ text: async () => responseBody }),
      shared: {
        net_stats: {
          get: (key: string) => store.get(key),
          set: (key: string, value: string) => store.set(key, value),
          delete: (key: string) => store.delete(key),
        },
      },
    }
    const processStub = {
      env: {
        UPSTASH_REDIS_REST_URL: "https://kv.example",
        UPSTASH_REDIS_REST_TOKEN: "token",
      },
    }
    const upstash = new Function(
      "ngx",
      "process",
      `${source}\n return { redis, redisPipeline, scoped };`
    )(ngx, processStub)
    return { upstash, store }
  }

  function onlyBucket(store: Map<string, string>) {
    const values = [...store.values()]
    expect(values).toHaveLength(1)
    return JSON.parse(values[0])
  }

  test("a scoped call lands in the aggregate and its own counters", async () => {
    const { upstash, store } = loadUpstash('{"result":"ok"}')

    await upstash.scoped("usage").redis("GET", "k")

    const bucket = onlyBucket(store)
    expect(bucket["up.calls"]).toBe(1)
    expect(bucket["up.usage.calls"]).toBe(1)
    expect(bucket["up.usage.in"]).toBe(JSON.stringify(["GET", "k"]).length)
    expect(bucket["up.usage.out"]).toBe('{"result":"ok"}'.length)
    expect(bucket["up.usage.err"]).toBeUndefined()
  })

  test("a pipeline counts as one round trip under its scope", async () => {
    const { upstash, store } = loadUpstash('[{"result":1},{"result":2}]')

    await upstash.scoped("arena").redisPipeline([
      ["GET", "a"],
      ["HGETALL", "b"],
    ])

    const bucket = onlyBucket(store)
    expect(bucket["up.calls"]).toBe(1)
    expect(bucket["up.arena.calls"]).toBe(1)
    expect(bucket["up.usage.calls"]).toBeUndefined()
  })

  test("an unscoped call is attributed to other, not to a feature", async () => {
    const { upstash, store } = loadUpstash('{"result":"ok"}')

    await upstash.redis("GET", "k")

    const bucket = onlyBucket(store)
    expect(bucket["up.calls"]).toBe(1)
    expect(bucket["up.other.calls"]).toBe(1)
    expect(bucket["up.usage.calls"]).toBeUndefined()
  })
})

// The PRESENCE_ELIDE switch in docker/nchan_meta.js is exercised through the
// real publish handlers: off must behave exactly as before, on must publish only
// what changed since the frame stored for that user (tune.md).
describe("nchan_meta presence fanout elision", () => {
  function makeDict(initial: Record<string, string> = {}) {
    const store = new Map<string, string>(Object.entries(initial))
    return {
      get: (k: string) => store.get(k),
      set: (k: string, v: string) => store.set(k, v),
      delete: (k: string) => store.delete(k),
      keys: () => Array.from(store.keys()),
    }
  }

  function setup(elide: boolean) {
    const meta = loadNchanMeta(null, null, elide)
    // Separate dicts: presence_live.keys() is the online count and must not see
    // the history buckets sharing a zone in production.
    meta.ngx.shared.presence_live = makeDict()
    meta.ngx.shared.leave_grace = makeDict()
    meta.ngx.shared.presence_history = makeDict()
    meta.ngx.shared.challenges_live = makeDict()
    meta.ngx.shared.net_stats = makeDict()
    meta.ngx.shared.system_stats = {
      get: () => "0",
      set: () => {},
      incr: () => 1,
    }
    meta.ngx.shared.ip_cache = { get: () => undefined, set: () => {} }

    const published: string[] = []
    installPublishFetch(meta, published)
    const request = async (
      payload: unknown,
      headers: Record<string, string> = {}
    ) => {
      const r: any = {
        uri: "/publish/presence/lobby",
        method: "POST",
        remoteAddress: "203.0.113.5",
        requestText: JSON.stringify(payload),
        headersIn: {
          origin: "https://example.com",
          ...headers,
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        },
        status: 0,
        subrequest: async (_path: string, opts: { body: string }) => {
          published.push(opts.body)
          return { status: 200, responseText: "" }
        },
        return: (status: number) => {
          r.status = status
        },
      }
      await meta.publish(r)
      return {
        status: r.status,
        frame: published.length
          ? JSON.parse(published[published.length - 1])
          : null,
      }
    }
    return { meta, request, published }
  }

  const alice = { m: "p", t: "j", u: "user-1", n: "Alice" }

  test("off: every frame is the full enriched message, as before", async () => {
    const { request } = setup(false)
    const first = await request(alice)
    const second = await request({ ...alice, T: "tbl-1" })

    expect(first.frame).toMatchObject({
      t: "j",
      u: "user-1",
      n: "Alice",
    })
    // The fanout drops the coded type on top of whatever elision does.
    expect(first.frame.m).toBeUndefined()
    expect(first.frame.meta.o).toBe("https://example.com")
    expect(second.frame.meta).toMatchObject({
      o: "https://example.com",
      c: "GB",
      y: "Blackwood",
    })
    // Wire elision applies even with the diff switch off: presence frames
    // carry no message id.
    expect(first.frame.meta.i).toBeUndefined()
    expect(second.frame.meta.i).toBeUndefined()
    expect(second.frame.T).toBe("tbl-1")
  })

  test("on: the first frame for a user is still full", async () => {
    const { meta, request } = setup(true)
    const { frame } = await request(alice)

    expect(frame.meta).toMatchObject({
      o: "https://example.com",
      c: "GB",
      y: "Blackwood",
    })
    expect(frame.meta.i).toBeUndefined()
    // The stored registry body keeps the message id for the elision base/TTL.
    const stored = JSON.parse(meta.ngx.shared.presence_live.get("u:user-1"))
    expect(typeof stored.meta.i).toBe("string")
    expect(stored.meta.o).toBe("https://example.com")
  })

  test("on: a first frame drops empty table, arena and options", async () => {
    const { request } = setup(true)
    // The lobby's presenceFrame() always carries these, and no base is stored
    // for an empty value to clear.
    const { frame } = await request({ ...alice, T: "", A: "", o: {} })

    expect(frame.T).toBeUndefined()
    expect(frame.A).toBeUndefined()
    expect(frame.o).toBeUndefined()
    // The rest of the frame is whole, without the message id.
    expect(frame.meta).toMatchObject({ c: "GB", y: "Blackwood" })
    expect(frame.meta.i).toBeUndefined()
  })

  test("on: a first frame keeps a real table and arena id", async () => {
    const { request } = setup(true)
    const { frame } = await request({ ...alice, T: "tbl-1", A: "arena-1" })

    expect(frame.T).toBe("tbl-1")
    expect(frame.A).toBe("arena-1")
  })

  test("on: a first frame still carries the build version", async () => {
    const { request } = setup(true)
    // The version only rides this frame (elided frames drop it), so the trim
    // must not be a trip through elidePresence().
    const { frame } = await request({
      ...alice,
      T: "",
      A: "",
      meta: { version: "v16.16" },
    })

    expect(frame.T).toBeUndefined()
    expect(frame.meta.v).toBe("v16.16")
  })

  test("on: the stored frame keeps the empty clear", async () => {
    const { meta, request } = setup(true)
    await request({ ...alice, T: "", A: "" })

    // The registry keeps the full body: it is the next frame's diff base.
    const stored = JSON.parse(meta.ngx.shared.presence_live.get("u:user-1"))
    expect(stored.T).toBe("")
    expect(stored.A).toBe("")
  })

  test("on: a later frame carries the required fields and only what changed", async () => {
    const { request } = setup(true)
    await request(alice)
    // A heartbeat on this channel is the legacy suppression path, so a repeat
    // join is the realistic frame that carries a change here.
    const { frame } = await request({ ...alice, T: "tbl-1" })

    expect(frame).toEqual({
      t: "j",
      u: "user-1",
      n: "Alice",
      T: "tbl-1",
      meta: { o: "https://example.com" },
    })
  })

  test("on: a cleared field is sent as null so the record drops it", async () => {
    const { request } = setup(true)
    await request({ ...alice, T: "tbl-1" })
    const { frame } = await request(alice)

    expect(frame.T).toBeNull()
    expect(frame.meta).toEqual({ o: "https://example.com" })
  })

  test("on: origin is not diffed; absence means the own-site /", async () => {
    const { request } = setup(true)
    const ownSite = { origin: "https://billiards.tailuge.workers.dev" }
    // First frame from the own site: origin is omitted.
    const first = await request(alice, ownSite)
    expect(first.frame.meta.o).toBeUndefined()
    // A later change from the own site still omits it.
    const second = await request({ ...alice, T: "tbl-1" }, ownSite)
    expect(second.frame.T).toBe("tbl-1")
    expect(second.frame.meta).toBeUndefined()
    // A non-default origin is sent even when unchanged.
    const external = await request({ ...alice, T: "tbl-2" })
    expect(external.frame.meta.o).toBe("https://example.com")
    const unchanged = await request({ ...alice, T: "tbl-3" })
    expect(unchanged.frame.meta.o).toBe("https://example.com")
    // Changing back to the own site sends a frame without o.
    const back = await request({ ...alice, T: "tbl-4" }, ownSite)
    expect(back.frame.T).toBe("tbl-4")
    expect(back.frame.meta).toBeUndefined()
  })

  test("on: an unchanged frame is not published at all", async () => {
    const { request, published } = setup(true)
    await request(alice)
    const before = published.length
    const { status } = await request(alice)

    expect(status).toBe(204)
    expect(published).toHaveLength(before)
  })

  test("on: an empty options object and an absent one are the same state", async () => {
    const { request } = setup(true)
    await request({ ...alice, o: {} })
    const { status } = await request(alice)

    expect(status).toBe(204)
  })

  test("on: empty table and arena ids are the same state as absent", async () => {
    const forward = setup(true)
    await forward.request(alice)
    const before = forward.published.length
    const { status } = await forward.request({ ...alice, T: "", A: "" })
    expect(status).toBe(204)
    expect(forward.published).toHaveLength(before)

    const reverse = setup(true)
    await reverse.request({ ...alice, T: "", A: "" })
    const beforeReverse = reverse.published.length
    const { status: reverseStatus } = await reverse.request(alice)
    expect(reverseStatus).toBe(204)
    expect(reverse.published).toHaveLength(beforeReverse)
  })

  test("on: clearing a real table id with an empty string still publishes", async () => {
    const { request, published } = setup(true)
    await request({ ...alice, T: "tbl-1" })
    const before = published.length
    const { frame } = await request({ ...alice, T: "" })

    expect(published).toHaveLength(before + 1)
    expect(frame.T).toBe("")
  })

  test("on: the client build version alone does not publish", async () => {
    const { request, published } = setup(true)
    await request({ ...alice, meta: { version: "v16.16" } })
    const before = published.length
    const { status } = await request({ ...alice, meta: { version: "1203.11" } })

    expect(status).toBe(204)
    expect(published).toHaveLength(before)
  })

  test("on: the first frame keeps the version, but elided frames drop it", async () => {
    const { request, published } = setup(true)
    const first = await request({ ...alice, meta: { version: "v16.16" } })
    expect(first.frame.meta.v).toBe("v16.16")

    const before = published.length
    const { frame } = await request({
      ...alice,
      T: "tbl-1",
      meta: { version: "1203.11" },
    })
    expect(published).toHaveLength(before + 1)
    expect(frame.T).toBe("tbl-1")
    expect(frame.meta).toEqual({ o: "https://example.com" })
  })

  test("on: two pages with the same rule and different versions do not flap", async () => {
    const { request, published } = setup(true)
    // Lobby side: explicit empty table/arena values and the lobby build.
    await request({
      ...alice,
      r: "sagu-eat",
      T: "",
      A: "",
      meta: { version: "v16.16" },
    })
    const before = published.length
    // Game side: the same presence, but T/A are absent and the build differs.
    const { status } = await request({
      ...alice,
      r: "sagu-eat",
      meta: { version: "1203.11" },
    })
    expect(status).toBe(204)
    expect(published).toHaveLength(before)
    // Back to the lobby: the explicit "" is still the same empty state.
    const { status: statusBack } = await request({
      ...alice,
      r: "sagu-eat",
      T: "",
      A: "",
      meta: { version: "v16.16" },
    })
    expect(statusBack).toBe(204)
    expect(published).toHaveLength(before)
  })

  test("on: a canonical publisher is never diffed against a compact frame", async () => {
    const { request } = setup(true)
    await request(alice)
    const { frame } = await request({
      messageType: "presence",
      type: "join",
      userId: "user-1",
      userName: "Alice",
      tableId: "tbl-2",
    })

    expect(frame.tableId).toBe("tbl-2")
    expect(frame.messageType).toBe("presence")
    // No compact key is nulled out by the spelling change.
    expect(frame.T).toBeUndefined()
  })

  test("on: the HTTP heartbeat publishes the same elided shape", async () => {
    const { meta, request, published } = setup(true)
    await request(alice)
    // The join above is the setup's own frame; the beats below are what this
    // test measures.
    published.length = 0
    const beat = async (payload: unknown) => {
      const r: any = {
        uri: "/api/presence/heartbeat",
        method: "POST",
        remoteAddress: "203.0.113.5",
        requestText: JSON.stringify(payload),
        headersIn: {
          origin: "https://example.com",
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        },
        headersOut: {},
        subrequest: async (_path: string, opts: { body: string }) => {
          published.push(opts.body)
          return { status: 200, responseText: "" }
        },
        return: () => {},
      }
      await meta.presence_heartbeat(r)
    }

    await beat({ m: "p", t: "h", u: "user-1", n: "Alice", A: "arena-1" })
    await beat({ m: "p", t: "h", u: "user-1", n: "Alice", A: "arena-1" })

    expect(published).toHaveLength(1)
    expect(JSON.parse(published[0])).toMatchObject({
      u: "user-1",
      A: "arena-1",
    })
    expect(JSON.parse(published[0]).meta).toEqual({
      o: "https://example.com",
    })

    // A rename is a real change even though `n` is a required field carried by
    // every frame: the diff must not mistake "only a required field differs" for
    // "nothing to send".
    await beat({
      m: "p",
      t: "h",
      u: "user-1",
      n: "Alice Updated",
      A: "arena-1",
    })
    expect(published).toHaveLength(2)
    expect(JSON.parse(published[1]).n).toBe("Alice Updated")
  })

  test("on: a first heartbeat frame drops an empty arena", async () => {
    const { meta, published } = setup(true)
    const r: any = {
      uri: "/api/presence/heartbeat",
      method: "POST",
      remoteAddress: "203.0.113.5",
      requestText: JSON.stringify({
        m: "p",
        t: "h",
        u: "user-1",
        n: "Alice",
        r: "sagu",
        T: "",
        A: "",
        o: {},
      }),
      headersIn: {
        origin: "https://example.com",
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      },
      headersOut: {},
      subrequest: async (_path: string, opts: { body: string }) => {
        published.push(opts.body)
        return { status: 200, responseText: "" }
      },
      return: () => {},
    }
    await meta.presence_heartbeat(r)

    // No stored base, so the empty state is padding rather than a clear.
    const frame = JSON.parse(published[0])
    expect(frame.T).toBeUndefined()
    expect(frame.A).toBeUndefined()
    expect(frame.o).toBeUndefined()
    expect(frame.r).toBe("sagu")
  })
})

// A heartbeat only reads the IP cache: the hit counter and the origin list are a
// join's business, so a beat must not rewrite the entry, and must still serve the
// geo fields from it (no country.is lookup when the cache already has them).
describe("nchan_meta heartbeat IP cache", () => {
  function makeDict(initial: Record<string, string> = {}) {
    const store = new Map<string, string>(Object.entries(initial))
    const writes: string[] = []
    return {
      writes,
      get: (k: string) => store.get(k),
      set: (k: string, v: string) => {
        writes.push(k)
        store.set(k, v)
      },
      delete: (k: string) => store.delete(k),
      incr: (k: string, delta: number) => {
        const next = (parseInt(store.get(k) || "0", 10) || 0) + delta
        store.set(k, String(next))
        return next
      },
      keys: () => Array.from(store.keys()),
    }
  }

  test("reads the cached geo without rewriting the entry", async () => {
    const meta = loadNchanMeta()
    // obfuscateIp() masks the digits in front of each dot and drops the last
    // octet, so 203.0.113.5 and its neighbours share this entry.
    const ipCache = makeDict({
      "20x.x.11x.x": "GB|London|3|https://example.com|Win|Chr",
    })
    meta.ngx.shared.ip_cache = ipCache
    meta.ngx.shared.presence_live = makeDict()
    meta.ngx.shared.leave_grace = makeDict()
    meta.ngx.shared.presence_history = makeDict()
    meta.ngx.shared.challenges_live = makeDict()
    meta.ngx.shared.net_stats = makeDict()
    meta.ngx.shared.system_stats = makeDict()
    // A lookup would be a cold-cache miss, which this test must not need.
    const published: string[] = []
    installPublishFetch(meta, published, () =>
      Promise.reject(new Error("the cache should be enough"))
    )
    const r: any = {
      uri: "/api/presence/heartbeat",
      method: "POST",
      remoteAddress: "203.0.113.5",
      requestText: JSON.stringify({ m: "p", t: "h", u: "user-1", n: "Alice" }),
      headersIn: {
        origin: "https://example.com",
        "user-agent": CHROME_WINDOWS,
      },
      headersOut: {},
      subrequest: async (_path: string, opts: { body: string }) => {
        published.push(opts.body)
        return { status: 200, responseText: "" }
      },
      return: () => {},
    }

    await meta.presence_heartbeat(r)

    expect(ipCache.writes).toEqual([])
    // Still enriched from the entry: this is the user's first frame, so it goes
    // out whole.
    expect(published).toHaveLength(1)
    expect(JSON.parse(published[0]).meta).toMatchObject({
      c: "GB",
      y: "London",
    })
  })

  test("drops the message id from a first heartbeat frame", async () => {
    const meta = loadNchanMeta()
    const ipCache = makeDict({
      "20x.x.11x.x": "KR|Seoul|3|https://example.com|Win|Chr",
    })
    meta.ngx.shared.ip_cache = ipCache
    meta.ngx.shared.presence_live = makeDict()
    meta.ngx.shared.leave_grace = makeDict()
    meta.ngx.shared.presence_history = makeDict()
    meta.ngx.shared.challenges_live = makeDict()
    meta.ngx.shared.net_stats = makeDict()
    meta.ngx.shared.system_stats = makeDict()
    const published: string[] = []
    installPublishFetch(meta, published, () =>
      Promise.reject(new Error("the cache should be enough"))
    )
    const r: any = {
      uri: "/api/presence/heartbeat",
      method: "POST",
      remoteAddress: "203.0.113.5",
      requestText: JSON.stringify({ m: "p", t: "h", u: "user-1", n: "Alice" }),
      headersIn: {
        origin: "https://billiards.tailuge.workers.dev",
        "user-agent": CHROME_WINDOWS,
      },
      headersOut: {},
      return: () => {},
    }

    await meta.presence_heartbeat(r)

    const wire = JSON.parse(published[0])
    expect(wire.meta.y).toBe("Seoul")
    expect(wire.meta.i).toBeUndefined()
    expect(wire.meta.o).toBeUndefined()
    expect(wire.meta.c).toBe("KR")
    expect(wire.meta.t).toBeUndefined()
    // The registry keeps the full frame for elision and TTL.
    const stored = JSON.parse(meta.ngx.shared.presence_live.get("u:user-1"))
    expect(stored.meta.o).toBe("/")
    expect(stored.meta.c).toBe("KR")
    expect(typeof stored.meta.i).toBe("string")
  })
})

// A departure is published by both the page (its own leave) and the server (the
// auto-leave on socket close). Only the first of the two is forwarded, and a
// leave is never dropped because the registry entry happened to be gone.
describe("nchan_meta duplicate leave suppression", () => {
  function makeDict(initial: Record<string, string> = {}) {
    const store = new Map<string, string>(Object.entries(initial))
    return {
      store,
      get: (k: string) => store.get(k),
      set: (k: string, v: string) => {
        store.set(k, String(v))
      },
      delete: (k: string) => store.delete(k),
      incr: (k: string, delta: number) => {
        const next = (parseInt(store.get(k) || "0", 10) || 0) + delta
        store.set(k, String(next))
        return next
      },
      keys: () => Array.from(store.keys()),
    }
  }

  function setup() {
    const meta = loadNchanMeta(null, null, true)
    meta.ngx.shared.presence_live = makeDict()
    meta.ngx.shared.leave_grace = makeDict()
    meta.ngx.shared.presence_history = makeDict()
    meta.ngx.shared.challenges_live = makeDict()
    meta.ngx.shared.net_stats = makeDict()
    meta.ngx.shared.system_stats = makeDict()
    meta.ngx.shared.ip_cache = makeDict()
    const published: string[] = []
    installPublishFetch(meta, published)
    const handler = async (
      run: (r: any) => unknown,
      uri: string,
      body = "",
      headers = {}
    ) => {
      const r: any = {
        uri,
        method: body ? "POST" : "GET",
        remoteAddress: "203.0.113.5",
        requestText: body,
        headersIn: {
          origin: "https://example.com",
          "user-agent": "test",
          ...headers,
        },
        headersOut: {},
        args: {},
        status: 0,
        responseBody: "",
        subrequest: async (_path: string, opts: { body: string }) => {
          published.push(opts.body)
          return { status: 200, responseText: "" }
        },
        return: (status: number, text = "") => {
          r.status = status
          r.responseBody = text
        },
        log: () => {},
        error: () => {},
      }
      await run(r)
      return r.status
    }

    return {
      meta,
      published,
      request: (payload: unknown) =>
        handler(
          meta.publish,
          "/publish/presence/lobby",
          JSON.stringify(payload)
        ),
      unsubscribe: (userId: string) =>
        handler(meta.presence_unsub, "/unsub/presence", "", {
          "X-User-Id": userId,
        }),
    }
  }

  const alice = { m: "p", t: "j", u: "user-1", n: "Alice" }
  const aliceLeave = { m: "p", t: "l", u: "user-1" }

  test("a reconnect during grace cancels both page and socket leaves", async () => {
    const { meta, request, unsubscribe, published } = setup()
    await request(alice)
    await request(aliceLeave)
    await unsubscribe("user-1")
    const afterLeaveSignals = published.length
    await request(alice)

    expect(published).toHaveLength(afterLeaveSignals)
    expect(meta.presencePreviousBody("user-1")).toBeDefined()
  })

  test("an expired leave is published on the next presence event", async () => {
    const { request, unsubscribe, published } = setup()
    const start = Date.now()
    const clock = jest.spyOn(Date, "now").mockReturnValue(start)
    try {
      await request(alice)
      await request(aliceLeave)
      await unsubscribe("user-1")
      clock.mockReturnValue(start + 6000)
      await request({ m: "p", t: "j", u: "user-2", n: "Bob" })
    } finally {
      clock.mockRestore()
    }

    expect(published.map((frame) => JSON.parse(frame))).toContainEqual(
      expect.objectContaining({ t: "l", u: "user-1" })
    )
  })

  test("an iframe ruleType change is fanned out after an expired deferred leave", async () => {
    const { request, unsubscribe, published } = setup()
    const start = Date.now()
    const clock = jest.spyOn(Date, "now").mockReturnValue(start)
    try {
      await request({ ...alice, r: "eat" })
      await unsubscribe("user-1")

      // The iframe takes over the same userId and changes the lobby status.
      // Its frame must reach subscribers before cleanup can publish a stale
      // leave for the previous page's closed presence socket.
      clock.mockReturnValue(start + 6000)
      await request({ ...alice, r: "sagu-eat" })
    } finally {
      clock.mockRestore()
    }

    const frames = published.map((frame) => JSON.parse(frame))
    expect(frames).toContainEqual(
      expect.objectContaining({ u: "user-1", r: "sagu-eat" })
    )
    expect(
      frames.filter((frame) => frame.u === "user-1" && frame.t === "l")
    ).toHaveLength(0)
    expect(frames[frames.length - 1]).toMatchObject({
      u: "user-1",
      r: "sagu-eat",
    })
  })

  test("an expired unsubscribe is published even when the registry never held the user", async () => {
    const { meta, unsubscribe, published } = setup()
    await unsubscribe("autoprobe")
    meta.ngx.shared.leave_grace.set("autoprobe", String(Date.now() - 6000))
    await meta.flushExpiredLeaves({
      subrequest: async (_path: string, opts: { body: string }) =>
        published.push(opts.body),
    })

    expect(published).toHaveLength(1)
    // The fanout drops the coded message type and the auto-leave carries no
    // origin or server time: only the type and the user id leave.
    expect(JSON.parse(published[0])).toEqual({
      t: "l",
      u: "autoprobe",
    })
  })

  test("leave markers do not inflate the online count", async () => {
    const { meta } = setup()
    const live = meta.ngx.shared.presence_live
    live.set("u:user-1", JSON.stringify({ f: Date.now(), b: "{}" }))
    live.set("l:gone", String(Date.now()))

    meta.recordPresenceCount()
    expect(meta.ngx.shared.presence_history.get("last")).toBe("1")

    const r: any = {
      uri: "/api/presence/history",
      headersIn: {},
      headersOut: {},
    }
    r.return = (_status: number, text = "") => {
      r.responseBody = text
    }
    meta.presence_history_api(r)
    expect(JSON.parse(r.responseBody).current).toBe(1)
  })
})
