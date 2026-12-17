import { NchanClient } from "../src/nchanclient"

/**
 * The transport keeps the `id:` Nchan sends with each ws+meta frame and sends
 * it back as `last_event_id` on a reconnect, so the server replays only the
 * gap. These tests drive a fake socket: no container needed.
 */
class FakeWebSocket {
  static OPEN = 1
  static instances: FakeWebSocket[] = []

  readyState = 0
  protocol = "ws+meta.nchan"
  onmessage: any = null
  onopen: any = null
  onclose: any = null
  onerror: any = null

  constructor(public url: string) {
    FakeWebSocket.instances.push(this)
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  receive(data: string): void {
    this.onmessage?.({ data })
  }

  drop(): void {
    this.readyState = 3
    this.onclose?.({})
  }

  close(): void {
    this.readyState = 3
  }
}

describe("NchanClient - table resume cursor", () => {
  const originalWebSocket = (globalThis as any).WebSocket

  beforeEach(() => {
    jest.useFakeTimers()
    ;(globalThis as any).WebSocket = FakeWebSocket
    FakeWebSocket.instances = []
  })

  afterEach(() => {
    jest.useRealTimers()
    ;(globalThis as any).WebSocket = originalWebSocket
  })

  const subscribe = (onMessage: (data: string) => void = () => {}) =>
    new NchanClient("https://nchan.example").subscribeTable(
      "table-1",
      "user-1",
      onMessage
    )

  it("sends no cursor on the first connection", () => {
    subscribe()

    const url = new URL(FakeWebSocket.instances[0].url)
    expect(url.searchParams.has("last_event_id")).toBe(false)
    expect(url.searchParams.get("uid")).toBe("user-1")
  })

  it("keeps the id from the ws+meta header block", () => {
    const subscription = subscribe()
    FakeWebSocket.instances[0].open()
    FakeWebSocket.instances[0].receive(
      'id: 1796549244:0\ncontent-type: text/plain;charset=UTF-8\n\n{"type":"HIT","senderId":"Luke-54xd"}'
    )

    expect(subscription.lastEventId).toBe("1796549244:0")
  })

  it("still delivers the body and keeps the id when there is no content-type line", () => {
    const received: string[] = []
    subscribe((data) => received.push(data))
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.receive('id: 42:7\n\n{"type":"AIM"}')

    expect(JSON.parse(received[0])).toEqual({ type: "AIM" })
    expect(FakeWebSocket.instances[0].protocol).toBe("ws+meta.nchan")
  })

  it("rebuilds meta.ts from the frame id when the wire meta has only msgId", () => {
    const received: string[] = []
    subscribe((data) => received.push(data))
    const socket = FakeWebSocket.instances[0]
    socket.open()
    socket.receive(
      'id: 1796549244:3\ncontent-type: text/plain;charset=UTF-8\n\n{"type":"MOVE","senderId":"Luke-54xd","meta":{"i":"abc"}}'
    )

    expect(JSON.parse(received[0])).toEqual({
      type: "MOVE",
      senderId: "Luke-54xd",
      meta: { ts: 1796549244030, msgId: "abc" },
    })
  })

  it("resumes from the last id after a dropped connection", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {})
    const subscription = subscribe()
    const first = FakeWebSocket.instances[0]
    first.open()
    first.receive('id: 1796549244:0\n\n{"type":"HIT"}')

    first.drop()
    jest.advanceTimersByTime(8000)

    expect(FakeWebSocket.instances).toHaveLength(2)
    const url = new URL(FakeWebSocket.instances[1].url)
    expect(url.searchParams.get("last_event_id")).toBe("1796549244:0")
    expect(url.searchParams.get("uid")).toBe("user-1")
    expect(log).toHaveBeenCalledWith("reconnecting at 1796549244:0")
    subscription.stop()
    log.mockRestore()
  })

  it("sends no cursor after a drop that never delivered a frame", () => {
    const subscription = subscribe()
    const first = FakeWebSocket.instances[0]
    first.open()

    first.drop()
    jest.advanceTimersByTime(8000)

    expect(FakeWebSocket.instances).toHaveLength(2)
    expect(
      new URL(FakeWebSocket.instances[1].url).searchParams.has("last_event_id")
    ).toBe(false)
    subscription.stop()
  })
})
