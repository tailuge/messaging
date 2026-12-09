import { Table } from "../src/table"
import { NchanClient } from "../src/nchanclient"

describe("Table Rejoin Detection (Option A)", () => {
  let mockNchan: jest.Mocked<NchanClient>
  let table: Table

  beforeEach(() => {
    mockNchan = {
      subscribeTable: jest.fn().mockReturnValue({
        stop: jest.fn(),
        ready: Promise.resolve(),
      }),
      publishTable: jest.fn().mockResolvedValue(undefined),
    } as any

    table = new Table(mockNchan, "test-table", "user-a")
  })

  it("should trigger onOpponentRejoined and reset opponentLeft when opponent sends a joined message after leaving", async () => {
    let opponentLeftCalled = 0
    let opponentRejoinedCalled = 0

    table.onOpponentLeft(() => {
      opponentLeftCalled++
    })

    table.onOpponentRejoined(() => {
      opponentRejoinedCalled++
    })

    await table.join()

    // Symmetrical join flow
    // First, user-a joined
    // Simulate user-a sending their joined message
    const handleMessage = (table as any).handleIncomingMessage.bind(table)

    handleMessage(
      JSON.stringify({
        type: "joined",
        senderId: "user-a",
        data: { id: "user-a" },
      })
    )

    // Now simulate user-b (opponent) joining for the first time
    handleMessage(
      JSON.stringify({
        type: "joined",
        senderId: "user-b",
        data: { id: "user-b" },
      })
    )

    // bothJoined should resolve and bothJoinedResolved should be true
    expect((table as any).bothJoinedResolved).toBe(true)
    expect(table.opponentLeft).toBe(false)

    // Now simulate opponent leaving
    handleMessage(
      JSON.stringify({
        type: "table:leave",
        senderId: "user-b",
        data: {},
      })
    )

    expect(table.opponentLeft).toBe(true)
    expect(opponentLeftCalled).toBe(1)
    expect(opponentRejoinedCalled).toBe(0)

    // Simulate opponent rejoining
    handleMessage(
      JSON.stringify({
        type: "joined",
        senderId: "user-b",
        data: { id: "user-b" },
      })
    )

    expect(table.opponentLeft).toBe(false)
    expect(opponentLeftCalled).toBe(1)
    expect(opponentRejoinedCalled).toBe(1)
  })

  function joined(senderId: string, msgId: string, ts: number): string {
    return JSON.stringify({
      type: "joined",
      senderId,
      data: { id: senderId },
      meta: { ts, msgId },
    })
  }

  function autoLeave(senderId: string, msgId: string, ts: number): string {
    return JSON.stringify({
      type: "table:leave",
      senderId,
      data: {},
      meta: { ts, msgId, origin: "internal", ua: "nchan-auto-table-leave" },
    })
  }

  it("ignores the auto-leave for the connection a refresh replaced", async () => {
    const handleMessage = (table as any).handleIncomingMessage.bind(table)
    let opponentLeftCalled = 0
    table.onOpponentLeft(() => opponentLeftCalled++)

    await table.join()

    // Both players announce, as on the first page load.
    handleMessage(joined("user-a", "1vt", 1796828544640))
    handleMessage(joined("user-b", "1vs", 1796828544600))
    expect(table.opponentLeft).toBe(false)

    // Refresh: the new page's join is published 1 ms before the old socket's
    // unsubscribe is noticed, so the auto-leave for the closed connection
    // arrives *after* the join that supersedes it.
    handleMessage(joined("user-b", "1vt", 1796828544641))
    handleMessage(autoLeave("user-b", "1vu", 1796828544642))

    expect(opponentLeftCalled).toBe(0)
    expect(table.opponentLeft).toBe(false)
  })

  it("still reports an auto-leave that follows a much older join", async () => {
    const handleMessage = (table as any).handleIncomingMessage.bind(table)
    let opponentLeftCalled = 0
    table.onOpponentLeft(() => opponentLeftCalled++)

    await table.join()
    handleMessage(joined("user-a", "2a", 1000))
    handleMessage(joined("user-b", "2b", 2000))

    // Genuine departure, long after the opponent's last announcement.
    handleMessage(autoLeave("user-b", "2c", 60000))

    expect(opponentLeftCalled).toBe(1)
    expect(table.opponentLeft).toBe(true)
  })

  it("never ignores an explicit leave, even right after a join", async () => {
    const handleMessage = (table as any).handleIncomingMessage.bind(table)
    let opponentLeftCalled = 0
    table.onOpponentLeft(() => opponentLeftCalled++)

    await table.join()
    handleMessage(joined("user-a", "3a", 1000))
    handleMessage(joined("user-b", "3b", 1100))

    // An explicit leave carries no `origin`, so it is treated as real.
    handleMessage(
      JSON.stringify({
        type: "table:leave",
        senderId: "user-b",
        data: {},
        meta: { ts: 1101, msgId: "3c" },
      })
    )

    expect(opponentLeftCalled).toBe(1)
    expect(table.opponentLeft).toBe(true)
  })

  it("should filter table:leave messages from onMessage listeners", async () => {
    const onMessage = jest.fn()
    const t = new Table(
      mockNchan,
      "test-table",
      "user-a",
      undefined,
      false,
      onMessage
    )
    await t.join()

    const handleMessage = (t as any).handleIncomingMessage.bind(t)
    handleMessage(
      JSON.stringify({
        type: "joined",
        senderId: "user-a",
        data: { id: "user-a" },
      })
    )
    handleMessage(
      JSON.stringify({
        type: "joined",
        senderId: "user-b",
        data: { id: "user-b" },
      })
    )
    handleMessage(
      JSON.stringify({ type: "table:leave", senderId: "user-b", data: {} })
    )

    // Internal departure detection still fires...
    expect(t.opponentLeft).toBe(true)
    // ...but the system message never reaches application listeners.
    expect(onMessage).not.toHaveBeenCalled()
  })
})
