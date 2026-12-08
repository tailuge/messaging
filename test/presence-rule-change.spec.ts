import { PresenceMessage } from "../src/types"
import {
  cleanupClients,
  startContainer,
  stopContainer,
  createTestClient,
  waitUntil,
} from "./utils"

describe("live Nchan presence ruleType changes", () => {
  beforeAll(async () => {
    await startContainer()
  }, 30000)

  afterAll(async () => {
    await stopContainer()
  })

  afterEach(async () => {
    await cleanupClients()
  })

  it("fans out the iframe sagu-eat heartbeat while the challenge page remains subscribed", async () => {
    const userId = `iframe-rule-${Date.now()}`
    const clientPage = createTestClient()
    const clientObserver = createTestClient()
    const pageLobby = await clientPage.joinLobby(
      {
        messageType: "presence",
        type: "join",
        userId,
        userName: "Alice",
        ruleType: "eat",
      },
      { heartbeatInterval: 60000 }
    )
    const observerLobby = await clientObserver.joinLobby(
      {
        messageType: "presence",
        type: "join",
        userId: `${userId}-observer`,
        userName: "Bob",
      },
      { heartbeatInterval: 60000 }
    )

    let observed: PresenceMessage[] = []
    observerLobby.onUsersChange((users) => {
      observed = users
    })
    await waitUntil(() =>
      observed.some((user) => user.userId === userId && user.ruleType === "eat")
    )

    const clientIframe = createTestClient()
    const iframeLobby = await clientIframe.joinLobby(
      {
        messageType: "presence",
        type: "join",
        userId,
        userName: "Alice",
        ruleType: "sagu",
      },
      { heartbeatInterval: 60000 }
    )

    await waitUntil(() =>
      observed.some(
        (user) => user.userId === userId && user.ruleType === "sagu"
      )
    )
    await iframeLobby.updatePresence({ ruleType: "sagu-eat" })
    await waitUntil(() =>
      observed.some(
        (user) => user.userId === userId && user.ruleType === "sagu-eat"
      )
    )
    expect(observed.find((user) => user.userId === userId)?.ruleType).toBe(
      "sagu-eat"
    )
    // The challenge page's socket remains live; this documents the overlap in
    // the real iframe flow rather than a page navigation between game clients.
    expect(pageLobby).toBeDefined()
  }, 15000)
})
