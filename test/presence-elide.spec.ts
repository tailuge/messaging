import { Lobby } from "../src/lobby"
import { PresenceMessage } from "../src/types"

describe("Lobby - elided presence frames (tune.md)", () => {
  const mockNchan: any = {
    subscribePresence: jest.fn().mockReturnValue({
      ready: Promise.resolve(),
      stop: jest.fn(),
    }),
    publishPresence: jest.fn().mockResolvedValue(undefined),
  }

  const currentUser: PresenceMessage = {
    messageType: "presence",
    type: "join",
    userId: "me",
    userName: "Me",
  }

  // A diffed frame only guarantees the required fields plus meta.ts; everything
  // else is absent when unchanged and null when cleared.
  const elided = (fields: Record<string, unknown> = {}) =>
    JSON.stringify({
      messageType: "presence",
      type: "heartbeat",
      userId: "peer",
      userName: "Peer",
      meta: { ts: 2000 },
      ...fields,
    })

  const full = JSON.stringify({
    messageType: "presence",
    type: "join",
    userId: "peer",
    userName: "Peer",
    ruleType: "eightball",
    tableId: "table-1",
    isSpectator: true,
    meta: {
      ts: 1000,
      ua: "browser",
      country: "GB",
      origin: "https://example.test",
    },
  })

  const receive = (lobby: Lobby, raw: string) =>
    (lobby as any).handleIncomingMessage(raw)

  it("keeps fields the diffed frame omits", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    receive(lobby, full)
    receive(lobby, elided())

    const peer = lobby.getUsers()[0]
    expect(peer).toMatchObject({
      userId: "peer",
      userName: "Peer",
      ruleType: "eightball",
      tableId: "table-1",
      isSpectator: true,
    })
    // meta advances locally and the unchanged keys survive
    expect(peer.meta).toMatchObject({ ua: "browser", country: "GB" })
    expect(typeof peer.meta?.ts).toBe("number")
  })

  it("deletes a field the publisher cleared with null", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    const listener = jest.fn()
    receive(lobby, full)
    lobby.onUsersChange(listener)
    expect(listener).toHaveBeenCalledTimes(1)

    receive(lobby, elided({ tableId: null, isSpectator: null }))

    const peer = lobby.getUsers()[0]
    expect(peer.tableId).toBeUndefined()
    expect(peer.isSpectator).toBeUndefined()
    expect("tableId" in peer).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("does not notify when the diffed frame changes nothing meaningful", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    const listener = jest.fn()
    receive(lobby, full)
    lobby.onUsersChange(listener)

    receive(lobby, elided())
    expect(listener).toHaveBeenCalledTimes(1)

    receive(lobby, elided({ userName: "Renamed" }))
    expect(listener).toHaveBeenCalledTimes(2)
    expect(lobby.getUsers()[0].userName).toBe("Renamed")
  })

  it("uses a diffed frame as-is when the user was not seen before", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    receive(lobby, elided({ tableId: "table-1" }))

    expect(lobby.getUsers()[0]).toMatchObject({
      userId: "peer",
      userName: "Peer",
      tableId: "table-1",
    })
  })

  it("treats an absent origin as the own-site /", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    receive(lobby, full)
    receive(lobby, elided())

    const peer = lobby.getUsers()[0]
    expect(peer.meta?.origin).toBe("/")
    expect(peer.meta?.country).toBe("GB")
  })

  it("keeps a non-default origin when the frame carries it", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    receive(lobby, full)
    receive(
      lobby,
      elided({ meta: { ts: 2000, origin: "https://example.test" } })
    )

    expect(lobby.getUsers()[0].meta?.origin).toBe("https://example.test")
  })

  it("defaults origin to / for a first frame without one", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    receive(lobby, elided({ tableId: "table-1" }))

    expect(lobby.getUsers()[0].meta?.origin).toBe("/")
  })

  it("defaults origin to / for snapshot users without one", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    ;(lobby as any).setUsers([
      { userId: "snap", userName: "Snap", meta: {} },
      {
        userId: "external",
        userName: "External",
        meta: { origin: "https://example.test" },
      },
    ])

    const byId = new Map(lobby.getUsers().map((u) => [u.userId, u]))
    expect(byId.get("snap")?.meta?.origin).toBe("/")
    expect(byId.get("external")?.meta?.origin).toBe("https://example.test")
  })

  it("notifies when only isSpectator changes", () => {
    const lobby = new Lobby(mockNchan, currentUser)
    receive(lobby, full)
    const listener = jest.fn()
    lobby.onUsersChange(listener)

    receive(lobby, elided({ isSpectator: null }))
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
