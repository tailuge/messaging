import {
  test as base,
  expect,
  APIRequestContext,
  Frame,
  Page,
} from "@playwright/test";

const PRESENCE_LEAVE_URL = "http://localhost/publish/presence/lobby";
const PRESENCE_SNAPSHOT_URL = "http://localhost/api/online/presence";

/**
 * Find the userId a frame is connected as. The URL carries it for lobby and
 * game pages; the test harness also sets the iframe name to the id, which
 * survives a redirect that drops the query (e.g. the accept handoff). Pages
 * with an invalid forced id fall back to the id the lobby selected for them.
 */
async function userIdFromFrame(frame: Frame): Promise<string | null> {
  const url = frame.url();
  if (url.startsWith("http")) {
    const fromUrl = new URL(url).searchParams.get("userId");
    if (fromUrl && fromUrl.trim().length > 2) return fromUrl.trim();
  }
  const name = frame.name();
  if (name && name.includes("-")) return name;
  try {
    return await frame.evaluate(() => {
      const app = document.querySelector("lobby-app");
      const list = app?.shadowRoot
        ?.querySelector("lobby-session")
        ?.querySelector("online-users")
        ?.shadowRoot?.querySelector("user-list");
      const id = list?.getAttribute("myId");
      return typeof id === "string" && id.trim().length > 2 ? id.trim() : null;
    });
  } catch {
    return null;
  }
}

async function collectUserIds(page: Page): Promise<string[]> {
  const userIds = new Set<string>();
  for (const frame of page.frames()) {
    try {
      const id = await userIdFromFrame(frame);
      if (id) userIds.add(id);
    } catch {
      // The frame can navigate while we read it; skip it.
    }
  }
  return [...userIds];
}

/**
 * Publish a leave for every given user and wait until the server's online
 * list no longer shows them. The server holds a leave for a 5 s reconnect
 * grace before it hides the user, so a leave sent at teardown is still visible
 * to a test that starts straight away. Closing the page first stops its
 * heartbeat from cancelling the pending leave during that wait.
 */
export async function leavePlayers(
  page: Page,
  request: APIRequestContext,
): Promise<void> {
  if (page.isClosed()) return;
  const userIds = await collectUserIds(page);
  await page.close().catch(() => {});
  if (userIds.length === 0) return;

  await Promise.all(
    userIds.map((userId) =>
      request
        .post(PRESENCE_LEAVE_URL, {
          data: { messageType: "presence", type: "leave", userId },
        })
        .catch(() => {}),
    ),
  );

  const ids = new Set(userIds);
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const res = await request.get(PRESENCE_SNAPSHOT_URL).catch(() => null);
    if (res?.ok()) {
      const body = (await res.json()) as {
        users?: { userId?: string; u?: string }[];
      };
      const present = (body.users ?? []).some((u) =>
        ids.has(u.userId ?? u.u ?? ""),
      );
      if (!present) return;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

/** test with presence cleanup after every test that uses the page fixture. */
export const test = base.extend({
  page: async ({ page, request }, use) => {
    try {
      await use(page);
    } finally {
      await leavePlayers(page, request);
    }
  },
});

export { expect };
