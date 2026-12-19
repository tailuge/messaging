// @ts-nocheck — the suite has no @types/node, matching the other unit specs.
import fs from "fs"
import path from "path"

// docker/clubpending.njs runs inside NJS, where `ngx` is a global and imports
// are resolved by njs. Evaluate the module body over stubs so validation, the
// append and the list read can be exercised with no container and no real KV.
function loadClubPending(options: any = {}): any {
  const file = path.resolve(process.cwd(), "docker/clubpending.njs")
  const source = fs
    .readFileSync(file, "utf-8")
    .replace(/^import .*;$/gm, "")
    .replace(/export default \{[\s\S]*?\};/, "")
  expect(source).not.toContain("export default")

  const store = new Map<string, string>()
  for (const [key, value] of Object.entries(options.seed || {}))
    store.set(key, value as string)
  const redisStub = async (...args: any[]) => {
    if (args[0] === "GET") return store.get(args[1]) ?? null
    if (args[0] === "SET") {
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
  const ngx = { log: () => {}, ERR: "err", shared: {} }

  const mod = new Function(
    "ngx",
    "upstash",
    `${source}
     return { listPending, addPending, readPending, parsePending, KV_KEY };`
  )(ngx, upstash)

  return { mod, store }
}

function fakeRequest(method: string, body: unknown = "") {
  const answered: Array<{ status: number; payload: string }> = []
  const r = {
    uri: "/api/clubs/pending",
    method,
    requestText: typeof body === "string" ? body : JSON.stringify(body),
    headersIn: {},
    headersOut: {},
    return: (status: number, payload?: string) => {
      answered.push({ status, payload })
    },
    answered,
  }
  return r
}

describe("clubpending", () => {
  test("GET returns an empty list when the KV key is missing", async () => {
    const { mod } = loadClubPending()
    const r = fakeRequest("GET")
    await mod.listPending(r)
    expect(r.answered[0].status).toBe(200)
    expect(JSON.parse(r.answered[0].payload)).toEqual({ pending: [] })
    expect(r.headersOut["Cache-Control"]).toBe("no-store")
  })

  test("POST appends a row to clubs:pending and GET returns it", async () => {
    const { mod, store } = loadClubPending()

    const post = fakeRequest("POST", {
      name: "까치당구클럽",
      url: "https://example.com",
    })
    await mod.addPending(post)
    expect(post.answered[0].status).toBe(200)
    expect(post.answered[0].payload).toBeUndefined()

    const post2 = fakeRequest("POST", {
      name: "Second",
      url: "https://second.example.com",
    })
    await mod.addPending(post2)
    expect(post2.answered[0].status).toBe(200)

    const saved = JSON.parse(store.get("clubs:pending"))
    expect(saved.pending).toHaveLength(2)
    expect(saved.pending[0].name).toBe("까치당구클럽")
    expect(saved.pending[0].url).toBe("https://example.com")
    expect(typeof saved.pending[0].createdAt).toBe("string")

    const list = fakeRequest("GET")
    await mod.listPending(list)
    expect(JSON.parse(list.answered[0].payload).pending).toEqual(saved.pending)
  })

  test("POST rejects bad name, url and JSON without touching KV", async () => {
    const { mod, store } = loadClubPending()

    const badName = fakeRequest("POST", {
      name: "",
      url: "https://example.com",
    })
    await mod.addPending(badName)
    expect(badName.answered[0].status).toBe(400)

    const longName = fakeRequest("POST", {
      name: "1234567890123",
      url: "https://example.com",
    })
    await mod.addPending(longName)
    expect(longName.answered[0].status).toBe(400)

    const badUrl = fakeRequest("POST", {
      name: "Club",
      url: "example.com",
    })
    await mod.addPending(badUrl)
    expect(badUrl.answered[0].status).toBe(400)

    const notJson = fakeRequest("POST", "nope")
    await mod.addPending(notJson)
    expect(notJson.answered[0].status).toBe(400)

    expect(store.size).toBe(0)
  })
})
