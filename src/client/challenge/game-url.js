// The game normally defaults to production Nchan. Pass the same endpoint the
// challenge page uses so local and custom Nchan deployments stay in sync.
export function withLobbyUrl(
  gameUrl,
  pageLocation = window.location,
  nchanBase = "billiards-network.onrender.com"
) {
  const isLocal =
    pageLocation.hostname === "localhost" ||
    pageLocation.hostname === "127.0.0.1"
  const lobbyUrl = isLocal
    ? `${pageLocation.protocol}//${pageLocation.host}`
    : `https://${nchanBase}`
  const url = new URL(gameUrl, pageLocation.href)
  url.searchParams.set("lobbyUrl", lobbyUrl)
  return url.toString()
}
