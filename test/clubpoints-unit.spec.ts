// @ts-nocheck — the suite has no @types/node, matching the other unit specs.
import fs from "fs"
import path from "path"
import crypto from "crypto"

// docker/clubpoints.njs runs inside NJS, where `ngx` is a global and imports are
// resolved by njs. Evaluate the module body over stubs so the cache, ETag and
// validation can be exercised with no container and no KV writes.
function loadClubPoints(options: any = {}): any {
  const file = path.resolve(process.cwd(), "docker/clubpoints.njs")
  const source = fs
    .readFileSync(file, "utf-8")
    .replace(/^import .*;$/gm, "")
    .replace(/export default \{[\s\S]*?\};/, "")
  expect(source).not.toContain("export default")

  const calls: any[][] = []
  const store = new Map<string, string>()
  for (const [key, value] of Object.entries(options.seed || {}))
    store.set(key, value as string)
  let failSet = false
  const redisStub = async (...args: any[]) => {
    calls.push(args)
    if (args[0] === "GET") return store.get(args[1]) ?? null
    if (args[0] === "SET") {
      if (failSet) throw new Error("kv down")
      store.set(args[1], args[2])
      return "OK"
    }
    return null
  }
  const upstash = {
    netBucketBatch: () => {},
    estimateResponseHeaderBytes: () => 0,
    redis: redisStub,
    scoped: () => ({ redis: redisStub }),
  }
  const shared: Map<string, string> = options.shared || new Map()
  // summary_cache is type=string in nginx.conf, and incr() on a string dict
  // throws there. The stub must throw too, or the test misses that bug again.
  const sharedDict = {
    get: (key: string) => shared.get(key),
    set: (key: string, value: string) => {
      shared.set(key, value)
      return true
    },
    incr: () => {
      throw new Error("shared dict is not a number dict")
    },
    delete: (key: string) => shared.delete(key),
  }
  const gen: Map<string, number> = new Map()
  const genDict = {
    get: (key: string) => gen.get(key),
    set: (key: string, value: number) => {
      gen.set(key, value)
      return true
    },
    incr: (key: string, step: number, init: number) => {
      const base = gen.has(key) ? gen.get(key)! : init || 0
      const next = base + step
      gen.set(key, next)
      return next
    },
    delete: (key: string) => gen.delete(key),
  }
  const ngx = {
    log: () => {},
    ERR: "err",
    shared: { summary_cache: sharedDict, clubs_points_gen: genDict },
  }

  const mod = new Function(
    "ngx",
    "upstash",
    "crypto",
    `${source}
     return { listPoints, addClubPoints, getPoints, addPoints, withAddedPoints, KV_KEY, CACHE_TTL_MS };`
  )(ngx, upstash, crypto)

  return {
    mod,
    calls,
    store,
    failNextSet: () => {
      failSet = true
    },
  }
}

function fakeRequest(method: string, body: unknown = "", headers: any = {}) {
  const answered: Array<{ status: number; payload: string }> = []
  const r = {
    uri: "/api/clubs/points",
    method,
    requestText: typeof body === "string" ? body : JSON.stringify(body),
    headersIn: headers,
    headersOut: {},
    return: (status: number, payload?: string) => {
      answered.push({ status, payload })
    },
    answered,
  }
  return r
}

const CLUB = "까치당구클럽"
const SEED = JSON.stringify({
  version: 1,
  clubs: { [CLUB]: { points: 320, visits: 7 } },
})

describe("clubpoints", () => {
  test("GET reads KV once, then serves the cached list with an ETag", async () => {
    const { mod, calls } = loadClubPoints({ seed: { "clubs:points": SEED } })

    const first = fakeRequest("GET")
    await mod.listPoints(first)
    expect(first.answered[0].status).toBe(200)
    expect(JSON.parse(first.answered[0].payload).clubs[CLUB].points).toBe(320)
    expect(first.headersOut["ETag"]).toBeTruthy()
    expect(first.headersOut["Cache-Control"]).toBe("private, no-cache")

    // Same tag comes back: 304 and no body, still no second KV read.
    const second = fakeRequest("GET", "", {
      "if-none-match": first.headersOut["ETag"],
    })
    await mod.listPoints(second)
    expect(second.answered[0].status).toBe(304)
    expect(second.answered[0].payload).toBeUndefined()

    expect(calls.filter((c) => c[0] === "GET")).toHaveLength(1)
  })

  test("GET with no KV key returns an empty club map", async () => {
    const { mod } = loadClubPoints()
    const r = fakeRequest("GET")
    await mod.listPoints(r)
    expect(r.answered[0].status).toBe(200)
    expect(JSON.parse(r.answered[0].payload)).toEqual({
      clubs: {},
    })
  })

  test("POST adds points, writes KV and updates the cache", async () => {
    const { mod, calls, store } = loadClubPoints({
      seed: { "clubs:points": SEED },
    })
    await mod.getPoints()

    const r = fakeRequest("POST", { clubName: CLUB, points: 25 })
    await mod.addClubPoints(r)
    expect(r.answered[0].status).toBe(200)
    expect(r.answered[0].payload).toBeUndefined()
    expect(JSON.parse(store.get("clubs:points")).clubs[CLUB]).toEqual({
      points: 345,
      visits: 8,
    })

    // The next GET is served from the updated cache, no extra KV read.
    const before = calls.length
    const list = fakeRequest("GET")
    await mod.listPoints(list)
    expect(JSON.parse(list.answered[0].payload).clubs[CLUB]).toEqual({
      points: 345,
      visits: 8,
    })
    expect(calls.length).toBe(before)

    // A new club name starts at the posted points with one visit.
    const r2 = fakeRequest("POST", { clubName: "새 클럽", points: 10 })
    await mod.addClubPoints(r2)
    expect(r2.answered[0].status).toBe(200)
    const list2 = fakeRequest("GET")
    await mod.listPoints(list2)
    expect(JSON.parse(list2.answered[0].payload).clubs["새 클럽"]).toEqual({
      points: 10,
      visits: 1,
    })
  })

  test("POST accepts any non-empty name up to 16 characters", async () => {
    const { mod } = loadClubPoints()
    const fifteen = "ビリヤード ARAI 本店" // 13 characters
    const sixteen = "0123456789abcdef"
    for (const clubName of [fifteen, sixteen]) {
      const r = fakeRequest("POST", { clubName, points: 5 })
      await mod.addClubPoints(r)
      expect(r.answered[0].status).toBe(200)
    }
  })

  test("POST rejects bad names and points without touching KV", async () => {
    const { mod, calls } = loadClubPoints()
    const emptyName = fakeRequest("POST", { clubName: "", points: 5 })
    await mod.addClubPoints(emptyName)
    expect(emptyName.answered[0].status).toBe(400)

    const longName = fakeRequest("POST", {
      clubName: "0123456789abcdefg",
      points: 5,
    })
    await mod.addClubPoints(longName)
    expect(longName.answered[0].status).toBe(400)

    const noName = fakeRequest("POST", { points: 5 })
    await mod.addClubPoints(noName)
    expect(noName.answered[0].status).toBe(400)

    const badPoints = fakeRequest("POST", { clubName: CLUB, points: -1 })
    await mod.addClubPoints(badPoints)
    expect(badPoints.answered[0].status).toBe(400)

    const notJson = fakeRequest("POST", "nope")
    await mod.addClubPoints(notJson)
    expect(notJson.answered[0].status).toBe(400)

    expect(calls).toHaveLength(0)
  })

  test("a failed KV write leaves the cache unchanged", async () => {
    const { mod, failNextSet } = loadClubPoints({
      seed: { "clubs:points": SEED },
    })
    await mod.getPoints()
    failNextSet()

    await expect(mod.addPoints(CLUB, 25, 1)).rejects.toThrow("kv down")
    const value = await mod.getPoints()
    expect(value.clubs[CLUB].points).toBe(320)
  })

  test("addPoints adds the given number of visits", async () => {
    const { mod, store } = loadClubPoints({
      seed: { "clubs:points": SEED },
    })

    await mod.addPoints(CLUB, 26, 2)

    expect(JSON.parse(store.get("clubs:points")).clubs[CLUB]).toEqual({
      points: 346,
      visits: 9,
    })
  })
})
