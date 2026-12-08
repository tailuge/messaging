import { withLobbyUrl } from "../src/client/challenge/game-url.js"

describe("challenge game URL", () => {
  it("points a local iframe game at the local Nchan origin", () => {
    const gameUrl = withLobbyUrl(
      "http://localhost:8080/index.html?ruletype=sagu&speedrun",
      {
        hostname: "localhost",
        protocol: "http:",
        host: "localhost",
        href: "http://localhost/challenge/",
      } as Location
    )

    const url = new URL(gameUrl)
    expect(url.searchParams.get("lobbyUrl")).toBe("http://localhost")
    expect(url.searchParams.get("ruletype")).toBe("sagu")
    expect(url.searchParams.has("speedrun")).toBe(true)
  })

  it("passes the configured Nchan host through on deployed pages", () => {
    const gameUrl = withLobbyUrl(
      "../index.html?ruletype=sagu&speedrun",
      {
        hostname: "billiards.tailuge.workers.dev",
        protocol: "https:",
        host: "billiards.tailuge.workers.dev",
        href: "https://billiards.tailuge.workers.dev/challenge/",
      } as Location,
      "custom-nchan.example"
    )

    expect(new URL(gameUrl).searchParams.get("lobbyUrl")).toBe(
      "https://custom-nchan.example"
    )
  })
})
