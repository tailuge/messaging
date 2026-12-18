import {
  startContainer,
  stopContainer,
  waitUntil,
  cleanupClients,
} from "./utils"
import WebSocket from "ws"
import { NchanClient } from "../src/nchanclient"

/**
 * Helper to verify meta enrichment in a parsed message.
 * Asserts that meta exists, ts is a valid ISO date,
 * and country is present.
 */
/** Splits a ws+meta.nchan frame into its `id:` header and body. */
function splitFrame(raw: string): { id?: string; body: string } {
  const headerEnd = raw.indexOf("\n\n")
  if (headerEnd === -1) return { body: raw }
  const headers = raw.slice(0, headerEnd)
  const idLine = headers.split("\n").find((line) => line.startsWith("id:"))
  return { id: idLine?.slice(3).trim(), body: raw.slice(headerEnd + 2) }
}

function expectMeta(parsed: Record<string, unknown>, expectTs = true) {
  expect(parsed.meta).toBeDefined()
  const meta = parsed.meta as Record<string, unknown>
  if (expectTs) {
    expect(meta.ts).toBeDefined()
    expect(typeof meta.ts).toBe("number")
    expect(meta.ts).toBeGreaterThan(0)
  }
  expect(typeof meta.msgId).toBe("string")
}

describe("NchanClient", () => {
  let port: number
  let server: string

  beforeAll(async () => {
    server = await startContainer()
    port = parseInt(server.split(":")[1], 10)
  }, 20000)

  afterAll(async () => {
    await stopContainer()
  })

  afterEach(async () => {
    await cleanupClients()
  })

  describe("publishPresence", () => {
    it("should publish presence message to nchan ", async () => {
      const client = new NchanClient(server)

      await expect(
        client.publishPresence({
          type: "join",
          userId: "presence-publish-test",
          userName: "PresencePublishTest",
        })
      ).resolves.not.toThrow()
    })
  })

  describe("publishChallenge", () => {
    it("should publish challenge message to nchan ", async () => {
      const client = new NchanClient(server)

      await expect(
        client.publishChallenge({
          type: "offer",
          challengerId: "user1",
          challengerName: "User 1",
          challengeeId: "user2",
          ruleType: "standard",
        })
      ).resolves.not.toThrow()
    })
  })

  describe("publishTable", () => {
    it("should publish table message to nchan ", async () => {
      const client = new NchanClient(server)

      await expect(
        client.publishTable(
          "table99",
          {
            type: "MOVE",
            data: { x: 1, y: 2 },
          },
          "user123"
        )
      ).resolves.not.toThrow()
    })
  })

  describe("subscribePresence", () => {
    it("should subscribe to presence channel and receive messages ", async () => {
      const client = new NchanClient(server)
      const messages: string[] = []
      const targetUserId = "presence-sub-test-" + Date.now()

      const subscription = client.subscribePresence(targetUserId, (data) => {
        messages.push(data)
      })

      await subscription.ready

      await client.publishPresence({
        type: "join",
        userId: targetUserId,
        userName: "PresenceSubTest",
      })

      await waitUntil(() =>
        messages.some((m) => JSON.parse(m).userId === targetUserId)
      )

      subscription.stop()

      const recentMessage = messages.reverse().find((m) => {
        const parsed = JSON.parse(m)
        return parsed.userId === targetUserId
      })
      expect(recentMessage).toBeDefined()
      const parsed = JSON.parse(recentMessage!)
      expect(parsed.messageType).toBe("presence")
      expect(parsed.type).toBe("join")
      expect(parsed.userId).toBe(targetUserId)

      // Presence frames carry no msgId; only table messages do.
      expect(parsed.meta).toBeDefined()
      expect((parsed.meta as Record<string, unknown>).msgId).toBeUndefined()
    })

    it("should receive challenge messages on presence channel", async () => {
      const client = new NchanClient(server)
      const messages: string[] = []
      const challengeeId = "recipient-" + Date.now()

      const subscription = client.subscribePresence(challengeeId, (data) => {
        messages.push(data)
      })

      await subscription.ready

      await client.publishChallenge({
        type: "offer",
        challengerId: "challenger1",
        challengerName: "Challenger 1",
        challengeeId,
        ruleType: "standard",
      })

      await waitUntil(() =>
        messages.some((m) => JSON.parse(m).challengeeId === challengeeId)
      )

      subscription.stop()

      const recentMessage = messages.reverse().find((m) => {
        const parsed = JSON.parse(m)
        return parsed.challengeeId === challengeeId
      })
      expect(recentMessage).toBeDefined()
      const parsed = JSON.parse(recentMessage!)
      expect(parsed.messageType).toBe("challenge")
      expect(parsed.type).toBe("offer")
    })
  })

  describe("subscribeTable", () => {
    it("should subscribe to table channel and receive messages ", async () => {
      const client = new NchanClient(server)
      const messages: string[] = []
      const tableId = "testtable" + Date.now()

      const subscription = client.subscribeTable(tableId, "user123", (data) => {
        messages.push(data)
      })

      await subscription.ready

      await client.publishTable(
        tableId,
        {
          type: "MOVE",
          data: { x: 10, y: 20 },
        },
        "user456"
      )

      await waitUntil(() =>
        messages.some((m) => JSON.parse(m).senderId === "user456")
      )

      // The resume cursor comes from the ws+meta `id:` header, not from meta.
      expect(subscription.lastEventId).toMatch(/^\d+:\d+$/)

      subscription.stop()

      expect(messages.length).toBeGreaterThan(0)
      const parsed = JSON.parse(messages[0])
      expect(parsed.type).toBe("MOVE")
      expect(parsed.senderId).toBe("user456")
      expect(parsed.data.x).toBe(10)
      expectMeta(parsed)
      const [seconds, tag] = subscription.lastEventId!.split(":").map(Number)
      expect(parsed.meta.ts).toBe(seconds * 1000 + tag * 10)
    })

    it("should auto-publish table:leave message on WebSocket disconnect", async () => {
      const clientA = new NchanClient(server)
      const clientB = new NchanClient(server)
      const messagesB: string[] = []
      const tableId = "testtable-leave-" + Date.now()

      // Client B subscribes to the table to listen for messages
      const subB = clientB.subscribeTable(tableId, "userB", (data) => {
        messagesB.push(data)
      })
      await subB.ready

      // Client A subscribes to the table
      const subA = clientA.subscribeTable(tableId, "userA", (_data) => {})
      await subA.ready

      // Now Client A disconnects (unsubscribes)
      subA.stop()

      // Verify that Client B receives a table:leave message for Client A
      await waitUntil(
        () =>
          messagesB.some((m) => {
            const parsed = JSON.parse(m)
            return parsed.type === "table:leave" && parsed.senderId === "userA"
          }),
        4000
      )

      subB.stop()

      const leaveMessage = messagesB.find((m) => {
        const parsed = JSON.parse(m)
        return parsed.type === "table:leave" && parsed.senderId === "userA"
      })
      expect(leaveMessage).toBeDefined()
      const parsed = JSON.parse(leaveMessage!)
      expect(parsed.type).toBe("table:leave")
      expect(parsed.senderId).toBe("userA")
      expectMeta(parsed)
    })

    it("should tag auto-leave with isSpectator when subscribed as spectator", async () => {
      const clientA = new NchanClient(server)
      const clientB = new NchanClient(server)
      const messagesB: string[] = []
      const tableId = "testtable-spectator-leave-" + Date.now()

      const subB = clientB.subscribeTable(tableId, "userB", (data) => {
        messagesB.push(data)
      })
      await subB.ready

      const subA = clientA.subscribeTable(tableId, "userA", (_data) => {}, {
        isSpectator: true,
      })
      await subA.ready

      subA.stop()

      await waitUntil(
        () =>
          messagesB.some((m) => {
            const parsed = JSON.parse(m)
            return parsed.type === "table:leave" && parsed.senderId === "userA"
          }),
        4000
      )

      subB.stop()

      const leaveMessage = messagesB.find((m) => {
        const parsed = JSON.parse(m)
        return parsed.type === "table:leave" && parsed.senderId === "userA"
      })
      expect(leaveMessage).toBeDefined()
      const parsed = JSON.parse(leaveMessage!)
      expect(parsed.data.isSpectator).toBe(true)
    })

    it("should replay only messages after last_event_id, not the whole buffer", async () => {
      const tableId = "testtable-resume-" + Date.now()
      const url = `ws://localhost:${port}/subscribe/table/${tableId}`
      const first: { id?: string; body: string }[] = []

      const socketA = new WebSocket(`${url}?uid=userA`, "ws+meta.nchan")
      socketA.on("message", (data) => first.push(splitFrame(data.toString())))
      await new Promise<void>((resolve) => socketA.on("open", () => resolve()))

      const client = new NchanClient(server)
      await client.publishTable(tableId, { type: "M1", data: {} }, "userA")
      await client.publishTable(tableId, { type: "M2", data: {} }, "userA")
      await waitUntil(() => first.some((f) => f.body.includes('"M2"')), 4000)

      const cursor = first.find((f) => f.body.includes('"M2"'))!.id
      expect(cursor).toBeDefined()
      socketA.close()
      await new Promise((r) => setTimeout(r, 200))
      await client.publishTable(tableId, { type: "M3", data: {} }, "userA")

      const resumed: { id?: string; body: string }[] = []
      const socketB = new WebSocket(
        `${url}?uid=userB&last_event_id=${encodeURIComponent(cursor!)}`,
        "ws+meta.nchan"
      )
      socketB.on("message", (data) => resumed.push(splitFrame(data.toString())))
      await new Promise<void>((resolve) => socketB.on("open", () => resolve()))
      await waitUntil(() => resumed.some((f) => f.body.includes('"M3"')), 4000)
      socketB.close()

      const resumedTypes = resumed.map((f) => {
        const parsed = JSON.parse(f.body) as { type?: string; t?: string }
        return parsed.type ?? parsed.t
      })
      expect(resumedTypes).not.toContain("M1")
      expect(resumedTypes).not.toContain("M2")
      expect(resumedTypes).toContain("M3")
    })

    it("should NOT generate spurious leave event for Client A when Client B joins", async () => {
      const clientA = new NchanClient(server)
      const clientB = new NchanClient(server)
      const messagesA: string[] = []
      const tableId = "testtable-spurious-" + Date.now()

      // Client A subscribes to the table
      const subA = clientA.subscribeTable(tableId, "userA", (data) => {
        messagesA.push(data)
      })
      await subA.ready

      // Client B joins the table
      const subB = clientB.subscribeTable(tableId, "userB", (_data) => {})
      await subB.ready

      // Wait a short duration to see if Client A receives any spurious leave event
      await new Promise((resolve) => setTimeout(resolve, 500))

      // Verify that Client A did NOT receive any table:leave message for userB or userA
      const hasSpuriousLeave = messagesA.some((m) => {
        const parsed = JSON.parse(m)
        return parsed.type === "table:leave"
      })
      expect(hasSpuriousLeave).toBe(false)

      // Clean up
      subA.stop()
      subB.stop()
    })
  })

  describe("WebSocket connection", () => {
    it("should connect to nchan websocket", (done) => {
      const ws = new WebSocket(
        `ws://localhost:${port}/subscribe/presence/lobby`
      )

      ws.on("open", () => {
        expect(ws.readyState).toBe(WebSocket.OPEN)
        ws.close()
        done()
      })

      ws.on("error", (error) => {
        done(error)
      })
    })
  })
})
