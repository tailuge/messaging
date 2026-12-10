// Exit 0 when a WebSocket disconnect publishes a slim auto-leave
// ({"t":"l","u":"<uid>","meta":{"t":...}}) to the lobby channel; exit 1 otherwise.
// No message type (the lobby channel implies presence) and no meta.origin.
// A WebSocket is used because nchan fires nchan_unsubscribe_request (-> presence_unsub)
// on WebSocket close. Presence retention is 0, so the reader must be subscribed
// live before the probe disconnects; it is not replayed afterwards.
const base = "ws://localhost/subscribe/presence/lobby";

const seen = [];
const reader = new WebSocket(`${base}?uid=autoprobe-reader`);
reader.onmessage = (e) => seen.push(String(e.data));
reader.onerror = () => process.exit(1);

reader.onopen = () => {
  const probe = new WebSocket(`${base}?uid=autoprobe`);
  probe.onerror = () => process.exit(1);
  probe.onopen = () => setTimeout(() => probe.close(), 500);
  probe.onclose = () => {
    setTimeout(() => {
      reader.close();
      const hit = seen.some((m) => m.includes('{"t":"l","u":"autoprobe"'));
      // The dead UA label must be gone from presence auto-leaves, and the frame
      // must still carry the server timestamp.
      const slim = seen.every(
        (m) => !m.includes('"u":"nchan-auto-leave"') && !m.includes('"o":"internal"')
      );
      const stamped = seen.every(
        (m) => !m.includes('"u":"autoprobe"') || m.includes('"meta":{"t":')
      );
      process.exit(hit && slim && stamped ? 0 : 1);
    }, 2000);
  };
};
