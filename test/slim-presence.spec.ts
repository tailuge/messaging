import { NchanClient } from "../src/nchanclient"
import { MessagingClient } from "../src/messagingclient"
import { Lobby } from "../src/lobby"

describe("slimPresence snapshot projection", () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it("requests ?s=1 (with and without uid) and expands names to PresenceMessage defaults", async () => {
    const urls: string[] = []
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return {
        ok: true,
        json: async () => ({
          ts: 1796629452008,
          names: ["Alice", "u1", "Bob", "u2"],
          challenges: [
            { m: "c", t: "o", u: "u2", n: "Bob", e: "u1", r: "8ball" },
          ],
        }),
      } as unknown as Response
    })

    const client = new NchanClient("https://nchan.example", {
      slimPresence: true,
    })

    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(777)
    const withUid = await client.fetchPresenceSnapshot("u1")
    nowSpy.mockRestore()
    expect(urls[0]).toBe("https://nchan.example/api/online/presence?uid=u1&s=1")
    expect(withUid).not.toHaveProperty("ts")
    expect(withUid.users).toEqual([
      {
        messageType: "presence",
        type: "join",
        userId: "u1",
        userName: "Alice",
        tableId: "",
        arenaId: "",
        ruleType: "",
        options: {},
        meta: { ts: 777 },
      },
      {
        messageType: "presence",
        type: "join",
        userId: "u2",
        userName: "Bob",
        tableId: "",
        arenaId: "",
        ruleType: "",
        options: {},
        meta: { ts: 777 },
      },
    ])
    expect(withUid.challenges).toEqual([
      {
        messageType: "challenge",
        type: "offer",
        challengerId: "u2",
        challengerName: "Bob",
        challengeeId: "u1",
        ruleType: "8ball",
      },
    ])

    await client.fetchPresenceSnapshot()
    expect(urls[1]).toBe("https://nchan.example/api/online/presence?s=1")
  })

  it("tolerates an odd-length names array by ignoring the trailing unpaired element", async () => {
    globalThis.fetch = jest.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          ts: 1000,
          names: ["Alice", "u1", "Dangling"],
        }),
      } as unknown as Response
    })

    const client = new NchanClient("https://nchan.example", {
      slimPresence: true,
    })
    const res = await client.fetchPresenceSnapshot()
    expect(res.users).toHaveLength(1)
    expect(res.users[0].userId).toBe("u1")
    expect(res.challenges).toEqual([])
  })

  it("falls back to decoding users when a server ignores s=1", async () => {
    globalThis.fetch = jest.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          ts: 2000,
          users: [{ m: "p", u: "u1", n: "Alice", r: "sagu" }],
        }),
      } as unknown as Response
    })

    const client = new NchanClient("https://nchan.example", {
      slimPresence: true,
    })
    const res = await client.fetchPresenceSnapshot()
    expect(res.users).toEqual([
      {
        messageType: "presence",
        userId: "u1",
        userName: "Alice",
        ruleType: "sagu",
      },
    ])
  })

  it("MessagingClient forwards slimPresence to its constructed NchanClient", async () => {
    const urls: string[] = []
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return {
        ok: true,
        json: async () => ({ ts: 1, names: [] }),
      } as unknown as Response
    })

    const mc = new MessagingClient({
      baseUrl: "https://nchan.example",
      slimPresence: true,
    })
    await (mc as any).nchan.fetchPresenceSnapshot("u1")
    expect(urls[0]).toBe("https://nchan.example/api/online/presence?uid=u1&s=1")
  })

  it("Lobby keeps count and merges live heartbeat updates over slim defaults", async () => {
    jest.useFakeTimers()
    let onMessage: ((data: string) => void) | undefined
    globalThis.fetch = jest.fn(async () => {
      return {
        ok: true,
        json: async () => ({
          ts: 1000,
          names: ["Alice", "alice", "Bob", "bob"],
        }),
      } as unknown as Response
    })

    const nchan = new NchanClient("https://nchan.example", {
      slimPresence: true,
    })
    jest.spyOn(nchan, "subscribePresence").mockImplementation((_uid, cb) => {
      onMessage = cb
      return { stop: jest.fn(), ready: Promise.resolve() }
    })
    jest.spyOn(nchan, "publishPresence").mockResolvedValue(undefined)

    const lobby = new Lobby(
      nchan,
      {
        messageType: "presence",
        type: "join",
        userId: "bob",
        userName: "Bob",
      },
      { heartbeatInterval: 999999 }
    )

    const seen: Array<
      { userId: string; tableId?: string; ruleType?: string }[]
    > = []
    lobby.onUsersChange((users) => seen.push(users))

    await lobby.join()
    expect(seen[seen.length - 1]).toHaveLength(2)

    // Live state change for Alice arrives and merges onto her slim default record.
    onMessage!(
      JSON.stringify({
        messageType: "presence",
        type: "heartbeat",
        userId: "alice",
        userName: "Alice",
        tableId: "tbl-7",
        ruleType: "8ball",
        meta: { ts: 2000 },
      })
    )

    const latest = seen[seen.length - 1]
    expect(latest).toHaveLength(2)
    const alice = latest.find((u) => u.userId === "alice")!
    expect(alice.tableId).toBe("tbl-7")
    expect(alice.ruleType).toBe("8ball")

    await lobby.leave()
    jest.useRealTimers()
  })
})
