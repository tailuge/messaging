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
      notes: "유튜브 채널 https://youtube.com/@club",
    })
    await mod.addPending(post)
    expect(post.answered[0].status).toBe(200)
    expect(post.answered[0].payload).toBeUndefined()

    const post2 = fakeRequest("POST", {
      name: "Second",
      notes: "",
    })
    await mod.addPending(post2)
    expect(post2.answered[0].status).toBe(200)

    const saved = JSON.parse(store.get("clubs:pending"))
    expect(saved.version).toBeUndefined()
    expect(saved.pending).toHaveLength(2)
    expect(saved.pending[0].name).toBe("까치당구클럽")
    expect(saved.pending[0].notes).toBe("유튜브 채널 https://youtube.com/@club")
    expect(saved.pending[0].url).toBeUndefined()
    expect(typeof saved.pending[0].createdAt).toBe("string")

    const list = fakeRequest("GET")
    await mod.listPending(list)
    expect(JSON.parse(list.answered[0].payload).pending).toEqual(saved.pending)
  })

  test("POST rejects bad name, long notes and JSON without touching KV", async () => {
    const { mod, store } = loadClubPending()

    const badName = fakeRequest("POST", {
      name: "",
      notes: "x",
    })
    await mod.addPending(badName)
    expect(badName.answered[0].status).toBe(400)

    const longName = fakeRequest("POST", {
      name: "1234567890123",
      notes: "x",
    })
    await mod.addPending(longName)
    expect(longName.answered[0].status).toBe(400)

    const longNotes = fakeRequest("POST", {
      name: "Club",
      notes: "x".repeat(257),
    })
    await mod.addPending(longNotes)
    expect(longNotes.answered[0].status).toBe(400)

    const notJson = fakeRequest("POST", "nope")
    await mod.addPending(notJson)
    expect(notJson.answered[0].status).toBe(400)

    expect(store.size).toBe(0)
  })

  test("POST accepts empty notes and ignores a legacy url field", async () => {
    const { mod, store } = loadClubPending()

    const withNotes = fakeRequest("POST", {
      name: "Club",
      notes: "유튜브 채널 https://youtube.com/@club",
    })
    await mod.addPending(withNotes)
    expect(withNotes.answered[0].status).toBe(200)

    const legacyUrl = fakeRequest("POST", {
      name: "Legacy",
      url: "not-a-url",
      notes: "",
    })
    await mod.addPending(legacyUrl)
    expect(legacyUrl.answered[0].status).toBe(200)

    const saved = JSON.parse(store.get("clubs:pending"))
    expect(saved.pending).toHaveLength(2)
    expect(saved.pending[0].notes).toBe("유튜브 채널 https://youtube.com/@club")
    expect(saved.pending[0].url).toBeUndefined()
    expect(saved.pending[1].notes).toBe("")
    expect(saved.pending[1].url).toBeUndefined()
  })

  test("GET drops a legacy url field from stored rows", async () => {
    const seed = JSON.stringify({
      pending: [
        {
          name: "Old",
          url: "https://example.com",
          notes: "note",
          createdAt: "2026-12-19T10:00:00.000Z",
        },
      ],
    })
    const { mod } = loadClubPending({ seed: { "clubs:pending": seed } })
    const r = fakeRequest("GET")
    await mod.listPending(r)
    expect(JSON.parse(r.answered[0].payload).pending).toEqual([
      {
        name: "Old",
        notes: "note",
        createdAt: "2026-12-19T10:00:00.000Z",
      },
    ])
  })
})
