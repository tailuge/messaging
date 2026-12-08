import {
  PresenceMessage,
  ActiveGame,
  canChallenge,
  canSpectate,
  activeGames,
  userStatus,
} from "../src/types"
import {
  startContainer,
  stopContainer,
  createTestClient,
  waitUntil,
  wait,
  cleanupClients,
} from "./utils"

describe("MessagingClient - Phase 1", () => {
  beforeAll(async () => {
    await startContainer()
  }, 20000)

  afterAll(async () => {
    await stopContainer()
  })

  afterEach(async () => {
    await cleanupClients()
  })

  const createClient = createTestClient

  describe("Lobby & Presence", () => {
    it("should track multiple users in the lobby accurately", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const userA: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-multi-a",
        userName: "Alice",
      }

      const userB: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-multi-b",
        userName: "Bob",
      }

      // 1. Client A joins lobby
      const lobbyA = await clientA.joinLobby(userA)

      // 2. Client A receives list containing only themselves
      let usersA: PresenceMessage[] = []
      lobbyA.onUsersChange((u) => (usersA = u))

      // Wait for propagation
      await waitUntil(() => usersA.some((u) => u.userId === "presence-multi-a"))
      expect(usersA.some((u) => u.userId === "presence-multi-a")).toBe(true)

      // 3. Client B joins lobby
      const lobbyB = await clientB.joinLobby(userB)

      let usersB: PresenceMessage[] = []
      lobbyB.onUsersChange((u) => (usersB = u))

      // 4. Both clients should see both users
      await waitUntil(
        () =>
          ["presence-multi-a", "presence-multi-b"].every((id) =>
            usersA.some((u) => u.userId === id)
          ) &&
          ["presence-multi-a", "presence-multi-b"].every((id) =>
            usersB.some((u) => u.userId === id)
          )
      )

      const userIdsA = usersA
        .map((u) => u.userId)
        .filter((id) => id.startsWith("presence-multi-"))
        .sort()
      const userIdsB = usersB
        .map((u) => u.userId)
        .filter((id) => id.startsWith("presence-multi-"))
        .sort()
      expect(userIdsA).toEqual(["presence-multi-a", "presence-multi-b"])
      expect(userIdsB).toEqual(["presence-multi-a", "presence-multi-b"])

      // 5. Client B leaves explicitly
      await lobbyB.leave()

      // 6. Client A receives list containing only themselves again
      await wait(5100)
      await lobbyA.updatePresence({})
      await waitUntil(
        () => !usersA.some((u) => u.userId === "presence-multi-b")
      )
      expect(usersA.some((u) => u.userId === "presence-multi-a")).toBe(true)
    }, 10000)

    it("should return users sorted alphabetically by userName", async () => {
      const clientA = createClient()
      const clientB = createClient()
      const clientC = createClient()

      // Join in non-alphabetical order: Charlie, Alice, Bob
      const userC: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-sorted-c",
        userName: "Charlie",
      }

      const userA: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-sorted-a",
        userName: "Alice",
      }

      const userB: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-sorted-b",
        userName: "Bob",
      }

      // Join clients in non-alphabetical order
      const lobbyA = await clientA.joinLobby(userA)
      await clientB.joinLobby(userB)
      await clientC.joinLobby(userC)

      let usersA: PresenceMessage[] = []
      lobbyA.onUsersChange((u) => (usersA = u))

      // Wait for all three to see each other
      await waitUntil(() =>
        ["presence-sorted-a", "presence-sorted-b", "presence-sorted-c"].every(
          (id) => usersA.some((u) => u.userId === id)
        )
      )

      // Verify alphabetical sorting by userName
      const userNames = usersA
        .filter((u) => u.userId.startsWith("presence-sorted-"))
        .map((u) => u.userName)
      expect(userNames).toEqual(["Alice", "Bob", "Charlie"])
    })

    it("should show B sees A even when joining after initial heartbeat (presence snapshot)", async () => {
      // The lobby channel has no message buffering (nchan_message_buffer_length 0),
      // so late joiners get existing users from the presence snapshot API, not a replay.
      const clientA = createClient()
      const clientB = createClient()

      const userA: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-late-a",
        userName: "Alice",
      }

      const userB: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-late-b",
        userName: "Bob",
      }

      // 1. Client A joins lobby with long heartbeat (no heartbeats during test)
      const lobbyA = await clientA.joinLobby(userA, {
        heartbeatInterval: 10000,
      })

      let usersA: PresenceMessage[] = []
      lobbyA.onUsersChange((u) => (usersA = u))

      // Wait for A to see themselves
      await waitUntil(() => usersA.some((u) => u.userId === "presence-late-a"))

      // 2. Wait 1 second - no heartbeats will fire
      await wait(1000)

      // 3. Client B joins lobby AFTER A's initial join (but no heartbeat yet)
      const lobbyB = await clientB.joinLobby(userB, {
        heartbeatInterval: 10000,
      })

      let usersB: PresenceMessage[] = []
      lobbyB.onUsersChange((u) => (usersB = u))

      // Wait for B to stabilize - check that B sees themselves and possibly A
      await waitUntil(() => usersB.some((u) => u.userId === "presence-late-b"))

      // BUG: B should see A but doesn't (because A hasn't sent a heartbeat yet)
      const userIdsB = usersB.map((u) => u.userId)

      // This will fail if the bug exists - B should see A but won't
      expect(userIdsB).toContain("presence-late-a")
    }, 10000)

    it("should show A sees B after reconnecting (presence snapshot)", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const userA: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-reconnect-a",
        userName: "Alice",
      }

      const userB: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "presence-reconnect-b",
        userName: "Bob",
      }

      // 1. Client A joins lobby
      const lobbyA = await clientA.joinLobby(userA, {
        heartbeatInterval: 10000,
      })

      let usersA: PresenceMessage[] = []
      lobbyA.onUsersChange((u) => (usersA = u))

      // Wait for A to see themselves
      await waitUntil(() =>
        usersA.some((u) => u.userId === "presence-reconnect-a")
      )

      // 2. Client B joins lobby
      const lobbyB = await clientB.joinLobby(userB, {
        heartbeatInterval: 10000,
      })

      let usersB: PresenceMessage[] = []
      lobbyB.onUsersChange((u) => (usersB = u))

      // Wait for both to see each other
      await waitUntil(
        () =>
          ["presence-reconnect-a", "presence-reconnect-b"].every((id) =>
            usersA.some((u) => u.userId === id)
          ) &&
          ["presence-reconnect-a", "presence-reconnect-b"].every((id) =>
            usersB.some((u) => u.userId === id)
          )
      )

      expect(
        usersA
          .filter((u) => u.userId.startsWith("presence-reconnect-"))
          .map((u) => u.userId)
          .sort()
      ).toEqual(["presence-reconnect-a", "presence-reconnect-b"])
      expect(
        usersB
          .filter((u) => u.userId.startsWith("presence-reconnect-"))
          .map((u) => u.userId)
          .sort()
      ).toEqual(["presence-reconnect-a", "presence-reconnect-b"])

      // 3. A disconnects and reconnects
      await clientA.stop()

      // Wait for B to see A leave. The server defers the leave for a grace
      // period and flushes only one expired leave per presence publish, so a
      // snapshot refresh is the deterministic way to observe it.
      await wait(5100)
      await lobbyB.refreshSnapshot()
      await waitUntil(
        () => !usersB.some((u) => u.userId === "presence-reconnect-a")
      )

      // A reconnects
      await clientA.start()
      const lobbyA2 = await clientA.joinLobby(userA, {
        heartbeatInterval: 10000,
      })

      let usersA2: PresenceMessage[] = []
      lobbyA2.onUsersChange((u) => (usersA2 = u))

      // Wait for A to stabilize after reconnect - should see B
      await waitUntil(() =>
        usersA2.some((u) => u.userId === "presence-reconnect-b")
      )

      // BUG: A should see B but doesn't
      const userIdsA2 = usersA2.map((u) => u.userId)

      // This will fail if the bug exists - A should see B but won't
      expect(userIdsA2).toContain("presence-reconnect-b")
    }, 10000)

    it("should update presence metadata correctly", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const lobbyA = await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "metadata-alice",
        userName: "Alice",
      })

      // Wait for both clients to fully join and see each other before metadata updates
      let usersA: PresenceMessage[] = []
      lobbyA.onUsersChange((u) => (usersA = u))
      await waitUntil(() => usersA.some((u) => u.userId === "metadata-alice"))

      const lobbyB = await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "metadata-bob",
        userName: "Bob",
      })

      let usersB: PresenceMessage[] = []
      lobbyB.onUsersChange((u) => (usersB = u))

      // Both lobbies must be settled and each client must see the other
      await new Promise<void>((r) => lobbyA.onSettled(r))
      await new Promise<void>((r) => lobbyB.onSettled(r))
      await waitUntil(() => usersA.some((u) => u.userId === "metadata-bob"))
      await waitUntil(() => usersB.some((u) => u.userId === "metadata-alice"))

      // Alice updates her username after both clients have fully joined and settled
      await lobbyA.updatePresence({ userName: "Alice Updated" })

      // Wait for update propagation - use longer timeout for real Nchan
      await waitUntil(
        () =>
          usersB.some(
            (u) =>
              u.userId === "metadata-alice" && u.userName === "Alice Updated"
          ),
        8000 // Allow real Nchan a few seconds to propagate under suite load.
      )

      const aliceInB = usersB.find((u) => u.userId === "metadata-alice")
      expect(aliceInB).toBeDefined()
      expect(aliceInB?.userName).toBe("Alice Updated")
    }, 10000)

    it("should allow joining with tableId for games that already know their table", async () => {
      const clientA = createClient() // This is a "game" client that knows it's at a table
      const clientB = createClient() // This is a regular lobby client

      // Client A joins lobby with tableId already set (e.g., launched from game URL)
      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "player1",
        userName: "Player One",
        tableId: "table-123",
      })

      // Client B joins regular lobby
      const lobbyB = await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "player2",
        userName: "Player Two",
      })

      let usersB: PresenceMessage[] = []
      lobbyB.onUsersChange((u) => (usersB = u))

      // Wait for player1 to appear in player2's user list
      await waitUntil(() => usersB.some((u) => u.userId === "player1"))

      const player1InB = usersB.find((u) => u.userId === "player1")
      expect(player1InB).toBeDefined()
      // Verify player1 is shown as at table-123
      expect(player1InB?.tableId).toBe("table-123")
    })

    it("should attach version to metadata when setVersion is used", async () => {
      const clientA = createClient()
      const clientB = createClient()

      clientA.setVersion("v1.2.3")

      // Unique id: other tests reuse "alice", and their leaves would delete this join from the snapshot
      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "alice-version",
        userName: "Alice",
      })

      const lobbyB = await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "bob",
        userName: "Bob",
      })

      let usersB: PresenceMessage[] = []
      lobbyB.onUsersChange((u) => (usersB = u))

      // Wait for Alice to appear in Bob's list
      await waitUntil(() => usersB.some((u) => u.userId === "alice-version"))

      const aliceInB = usersB.find((u) => u.userId === "alice-version")
      expect(aliceInB?.meta?.version).toBe("v1.2.3")
    })
  })

  describe("Challenges & Tables (Phase 2)", () => {
    it("should handle a full challenge/accept flow", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const lobbyA = await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })

      const lobbyB = await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-b",
        userName: "Bob",
      })

      // Wait for settle before sending challenge so it goes direct path
      await new Promise<void>((r) => lobbyB.onSettled(r))

      // 1. Listen for challenges on B
      let receivedChallenge: any = null
      lobbyB.onChallenge((c) => {
        receivedChallenge = c
      })

      // 2. A challenges B
      const tableId = await lobbyA.challenge("user-b", "standard")
      expect(tableId).toBeDefined()

      // Wait for challenge to propagate
      await waitUntil(() => receivedChallenge !== null)
      expect(receivedChallenge.challengerId).toBe("user-a")
      expect(receivedChallenge.tableId).toBe(tableId)

      // 3. B accepts challenge (publishes accept + updates presence)
      await lobbyB.acceptChallenge(
        receivedChallenge.challengerId,
        receivedChallenge.ruleType,
        receivedChallenge.tableId
      )
    })

    it("should handle challenge with options", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const lobbyA = await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })

      const lobbyB = await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-b",
        userName: "Bob",
      })

      // Wait for settle before sending challenge so it goes direct path
      await new Promise<void>((r) => lobbyB.onSettled(r))

      let receivedChallenge: any = null
      lobbyB.onChallenge((c) => {
        receivedChallenge = c
      })

      const options = {
        timeControl: "10+5",
        rated: "true",
        variant: "chess960",
      }

      await lobbyA.challenge("user-b", "standard", options)

      await waitUntil(() => receivedChallenge !== null)
      expect(receivedChallenge.options).toEqual(options)

      // Verify options are preserved through accept flow
      await lobbyB.acceptChallenge(
        receivedChallenge.challengerId,
        receivedChallenge.ruleType,
        receivedChallenge.tableId,
        { customAcceptOption: "value" }
      )
    })

    it("should re-deliver offers sent while the user was disconnected (lostchallenge.md §10)", async () => {
      const clientA = createClient()
      const clientB = createClient()

      // 1. Both users join the lobby
      const lobbyA = await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-aa",
        userName: "Alice",
      })

      const lobbyB = await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-bb",
        userName: "Bob",
      })

      // Wait for settle before sending challenge so it goes direct path
      await new Promise<void>((r) => lobbyB.onSettled(r))

      // 2. B listens for challenges
      let receivedChallenge: any = null
      lobbyB.onChallenge((c) => {
        receivedChallenge = c
      })

      // 3. A challenges B
      const tableId = await lobbyA.challenge("user-bb", "standard")
      expect(tableId).toBeDefined()

      // 4. B should receive the challenge
      await waitUntil(() => receivedChallenge !== null)
      expect(receivedChallenge.challengerId).toBe("user-aa")
      expect(receivedChallenge.type).toBe("offer")

      // 5. B disconnects (leaves lobby without isTeardown to simulate disconnect)
      await lobbyB.leave({ isTeardown: false })

      // 6. B rejoins. The server holds the unanswered offer for 60 s and replays
      //    it on B's join, so the challenge survives B's trip through the lobby.
      const clientB2 = createClient()
      let receivedChallengeAfterReconnect: any = null
      const lobbyB2 = await clientB2.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-bb",
        userName: "Bob",
      })
      await new Promise<void>((r) => lobbyB2.onSettled(r))

      lobbyB2.onChallenge((c) => {
        receivedChallengeAfterReconnect = c
      })

      await waitUntil(() => receivedChallengeAfterReconnect !== null, 5000)
      expect(receivedChallengeAfterReconnect.challengerId).toBe("user-aa")
      expect(receivedChallengeAfterReconnect.type).toBe("offer")
      expect(receivedChallengeAfterReconnect.tableId).toBe(tableId)
    })

    it("should notify when an opponent leaves the table explicitly", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const tableId = "tableId1"

      // 1. Bob joins lobby and table first
      await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-b",
        userName: "Bob",
      })
      const tableB = await clientB.joinTable(tableId, "user-b")

      let opponentLeft = false
      tableB.onOpponentLeft(() => {
        opponentLeft = true
      })

      // 2. Alice joins lobby and table
      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })
      const tableA = await clientA.joinTable(tableId, "user-a")

      // 3. Alice leaves the table
      await tableA.leave()

      // Bob should be notified
      await waitUntil(() => opponentLeft)
      expect(opponentLeft).toBe(true)
    }, 5000)

    it("should NOT trigger onOpponentLeft prematurely when opponent joins the table", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const tableId = "table-premature-test"

      // 1. Bob joins lobby and table first (Bob is at tableId)
      await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-b",
        userName: "Bob",
      })
      const tableB = await clientB.joinTable(tableId, "user-b")

      let opponentLeftCount = 0
      tableB.onOpponentLeft(() => {
        opponentLeftCount++
      })

      // 2. Alice joins lobby (available, tableId is undefined)
      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })

      // Give lobby time to deliver Alice's initial presence (tableId = undefined) to Bob
      await new Promise((r) => setTimeout(r, 400))

      // 3. Alice joins the table (updates presence to tableId = table-premature-test)
      await clientA.joinTable(tableId, "user-a")

      // Give lobby time to process presence update
      await new Promise((r) => setTimeout(r, 400))

      // Bob should NOT have received an onOpponentLeft event when Alice joined!
      expect(opponentLeftCount).toBe(0)
    }, 5000)

    it("should NOT trigger onOpponentLeft prematurely when an opponent joins the table", async () => {
      const clientA = createClient()
      const clientB = createClient()

      const tableId = "table-spurious-test"

      // 1. Bob joins lobby and table first
      await clientB.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-b",
        userName: "Bob",
      })
      const tableB = await clientB.joinTable(tableId, "user-b")

      let opponentLeftCount = 0
      tableB.onOpponentLeft(() => {
        opponentLeftCount++
      })

      // 2. Alice joins lobby (available, tableId: undefined)
      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })

      // Wait for Bob's lobby view to update & settle so Bob sees Alice (tableId: undefined)
      await new Promise((r) => setTimeout(r, 500))

      // 3. Alice joins table (updates presence to tableId)
      await clientA.joinTable(tableId, "user-a")

      // Wait brief moment for lobby presence update
      await new Promise((r) => setTimeout(r, 500))

      // Bob should NOT have received an onOpponentLeft event when Alice joined the table!
      expect(opponentLeftCount).toBe(0)
    }, 5000)

    it("should return existing table when joining same tableId twice", async () => {
      const clientA = createClient()

      const tableId = "shared-table"

      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })

      const tableA = await clientA.joinTable(tableId, "user-a")

      const tableA2 = await clientA.joinTable(tableId, "user-a")

      expect(tableA).toBe(tableA2)
    }, 15000)

    it("should succeed when joining table without prior lobby join", async () => {
      const client = createClient()

      const table = await client.joinTable("some-table", "nonexistent-user")
      expect(table).toBeDefined()
      expect(table.tableId).toBe("some-table")
    })

    it("should deliver table messages to a spectator", async () => {
      const clientA = createClient()
      const clientB = createClient()
      const tableId = "table-spectate-msg-" + Date.now()

      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })
      const tableA = await clientA.joinTable(tableId, "user-a")

      let messageReceived: any = null
      await clientB.spectateTable(tableId, "user-s", {
        onMessage: (m) => {
          messageReceived = m
        },
      })

      await tableA.publish("MOVE", { x: 1, y: 2 })

      await waitUntil(() => messageReceived !== null)
      expect(messageReceived.type).toBe("MOVE")
      expect(messageReceived.data.x).toBe(1)
      expect(messageReceived.senderId).toBe("user-a")
    }, 5000)

    it("should deliver messages between two players on a table", async () => {
      const clientA = createClient()
      const clientB = createClient()
      const tableId = "table-p2p-msg-" + Date.now()

      // 1. A joins the table as a player
      const tableA = await clientA.joinTable(tableId, "user-a")

      // 2. B joins the same table as a player, receiving messages
      let messageReceivedByB: any = null
      await clientB.joinTable(tableId, "user-b", {
        onMessage: (m) => {
          messageReceivedByB = m
        },
      })

      // 3. A publishes a move immediately (possibly before B's socket is live).
      //    The channel replay buffer (nchan_message_buffer_length 3000 / 24h) must
      //    guarantee delivery — no message may be lost.
      await tableA.publish("MOVE", { x: 5, y: 10 })

      await waitUntil(() => messageReceivedByB !== null, 4000)
      expect(messageReceivedByB.type).toBe("MOVE")
      expect(messageReceivedByB.data.x).toBe(5)
      expect(messageReceivedByB.senderId).toBe("user-a")
    }, 5000)

    it("should NOT trigger onOpponentLeft when a spectator leaves explicitly", async () => {
      const clientA = createClient()
      const clientB = createClient()
      const tableId = "table-spectate-leave-" + Date.now()

      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })
      const tableA = await clientA.joinTable(tableId, "user-a")

      let opponentLeft = false
      tableA.onOpponentLeft(() => {
        opponentLeft = true
      })

      const tableSpectator = await clientB.spectateTable(tableId, "user-s")
      await tableSpectator.leave()

      await wait(500)
      expect(opponentLeft).toBe(false)
    }, 5000)

    it("should NOT trigger onOpponentLeft when a spectator disconnects", async () => {
      const clientA = createClient()
      const clientB = createClient()
      const tableId = "table-spectate-disconnect-" + Date.now()

      await clientA.joinLobby({
        messageType: "presence",
        type: "join",
        userId: "user-a",
        userName: "Alice",
      })
      const tableA = await clientA.joinTable(tableId, "user-a")

      let opponentLeft = false
      tableA.onOpponentLeft(() => {
        opponentLeft = true
      })

      const tableSpectator = await clientB.spectateTable(tableId, "user-s")
      await tableSpectator.leave({ isTeardown: true })

      await waitUntil(() =>
        clientA.recordedMessages.some((m) => {
          try {
            const parsed = JSON.parse(m)
            return parsed.type === "table:leave" && parsed.senderId === "user-s"
          } catch {
            return false
          }
        })
      )

      await wait(500)
      expect(opponentLeft).toBe(false)
    }, 5000)
  })

  describe("Helper Functions", () => {
    it("canChallenge: returns false for self", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-1",
        userName: "Alice",
      }
      expect(canChallenge(user, "user-1")).toBe(false)
    })

    it("canChallenge: returns false if target is in a game", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-2",
        userName: "Bob",
        tableId: "table-1",
      }
      expect(canChallenge(user, "user-1")).toBe(false)
    })

    it("canChallenge: returns false if target is seeking", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-2",
        userName: "Bob",
        seek: { tableId: "table-1" },
      }
      expect(canChallenge(user, "user-1")).toBe(false)
    })

    it("canChallenge: returns true for valid target", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-2",
        userName: "Bob",
      }
      expect(canChallenge(user, "user-1")).toBe(true)
    })

    it("canSpectate: returns false if target not in game", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-2",
        userName: "Bob",
      }
      expect(canSpectate(user)).toBe(false)
    })

    it("canSpectate: returns false if target at same table", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-2",
        userName: "Bob",
        tableId: "table-1",
      }
      expect(canSpectate(user, "table-1")).toBe(false)
    })

    it("canSpectate: returns true for different table", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-2",
        userName: "Bob",
        tableId: "table-2",
      }
      expect(canSpectate(user, "table-1")).toBe(true)
    })

    it("canSpectate: returns false if target is a spectator", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "user-2",
        userName: "Bob",
        tableId: "table-2",
        isSpectator: true,
      }
      expect(canSpectate(user, "table-1")).toBe(false)
    })

    it("userStatus: returns available when no tableId", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "u1",
        userName: "A",
      }
      expect(userStatus(user)).toBe("available")
    })

    it("userStatus: returns playing when tableId set and not spectator", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "u1",
        userName: "A",
        tableId: "t1",
      }
      expect(userStatus(user)).toBe("playing")
    })

    it("userStatus: returns spectating when isSpectator is true", () => {
      const user: PresenceMessage = {
        messageType: "presence",
        type: "join",
        userId: "u1",
        userName: "A",
        tableId: "t1",
        isSpectator: true,
      }
      expect(userStatus(user)).toBe("spectating")
    })

    it("activeGames: returns empty for no users in games", () => {
      const users: PresenceMessage[] = [
        { messageType: "presence", type: "join", userId: "u1", userName: "A" },
        { messageType: "presence", type: "join", userId: "u2", userName: "B" },
      ]
      expect(activeGames(users)).toEqual([])
    })

    it("activeGames: returns games grouped by tableId", () => {
      const users: PresenceMessage[] = [
        {
          messageType: "presence",
          type: "join",
          userId: "u1",
          userName: "Alice",
          tableId: "t1",
        },
        {
          messageType: "presence",
          type: "join",
          userId: "u2",
          userName: "Bob",
          tableId: "t1",
        },
        {
          messageType: "presence",
          type: "join",
          userId: "u3",
          userName: "Charlie",
          tableId: "t2",
        },
      ]
      const games = activeGames(users)
      expect(games).toHaveLength(2)

      const t1 = games.find((g: ActiveGame) => g.tableId === "t1")
      expect(t1?.players).toHaveLength(2)
      expect(
        t1?.players.map((p: { id: string; name: string }) => p.name).sort()
      ).toEqual(["Alice", "Bob"])

      const t2 = games.find((g: ActiveGame) => g.tableId === "t2")
      expect(t2?.players).toHaveLength(1)
      expect(t2?.players[0].name).toBe("Charlie")
    })
  })
})
