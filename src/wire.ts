/**
 * Compact wire codec for lobby messages (payload.md, phases P1 + P2a).
 *
 * P1: top-level, `seek` and `meta` keys are renamed to short codes.
 * P2a: `messageType` and the `type` values of presence/challenge messages are
 * coded, as is the `sagu-eat` `ruleType` value (`E`). Keys and values with no
 * table entry pass through unchanged, so canonical frames from older
 * publishers, server auto-leaves and table-channel frames all decode to
 * themselves.
 *
 * `encodeWire` is applied to lobby and table publishes. `decodeWire` is applied
 * to every inbound frame.
 */

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v)

const invert = (m: Map<string, string>): Map<string, string> =>
  new Map([...m].map(([a, b]) => [b, a]))

/** Context-free top-level keys, canonical -> wire. `meta` is deliberately not renamed. */
const TOP_ENCODE = new Map<string, string>([
  ["messageType", "m"],
  ["type", "t"],
  ["ruleType", "r"],
  ["tableId", "T"],
  ["arenaId", "A"],
  ["options", "o"],
  ["custom", "z"],
  ["seek", "s"],
  ["isSpectator", "S"],
  ["isLeaving", "L"],
  ["nextTurnId", "w"],
  ["text", "b"],
  ["senderId", "u"],
  ["data", "D"],
])
const TOP_DECODE = invert(TOP_ENCODE)

/** Role keys: the wire code is shared, the canonical name depends on messageType. */
const ROLE_ENCODE = new Map<string, string>([
  ["userId", "u"],
  ["challengerId", "u"],
  ["senderId", "u"],
  ["userName", "n"],
  ["challengerName", "n"],
  ["challengeeId", "e"],
  ["opponentId", "e"],
  ["recipientId", "e"],
])
const ROLE_DECODE = new Map<string, Map<string, string>>([
  [
    "presence",
    new Map([
      ["u", "userId"],
      ["n", "userName"],
      ["e", "opponentId"],
    ]),
  ],
  [
    "challenge",
    new Map([
      ["u", "challengerId"],
      ["n", "challengerName"],
      ["e", "challengeeId"],
    ]),
  ],
  [
    "chat",
    new Map([
      ["u", "senderId"],
      ["e", "recipientId"],
    ]),
  ],
])

/** Values of `messageType` (wire key `m`). */
const MESSAGE_TYPE_ENCODE = new Map<string, string>([
  ["presence", "p"],
  ["challenge", "c"],
  ["chat", "m"],
])
const MESSAGE_TYPE_DECODE = invert(MESSAGE_TYPE_ENCODE)

/** Values of `type` (wire key `t`), coded per messageType context. */
const TYPE_ENCODE = new Map<string, Map<string, string>>([
  [
    "presence",
    new Map([
      ["join", "j"],
      ["heartbeat", "h"],
      ["leave", "l"],
    ]),
  ],
  [
    "challenge",
    new Map([
      ["offer", "o"],
      ["accept", "a"],
      ["decline", "d"],
      ["cancel", "x"],
    ]),
  ],
])
const TYPE_DECODE = new Map<string, Map<string, string>>(
  [...TYPE_ENCODE].map(([mt, codes]) => [mt, invert(codes)])
)

/** Values of `ruleType` (wire key `r`), canonical -> wire. */
const RULE_TYPE_ENCODE = new Map<string, string>([["sagu-eat", "E"]])
const RULE_TYPE_DECODE = invert(RULE_TYPE_ENCODE)

/** Keys inside `meta` (server-stamped and client-stamped alike). */
const META_ENCODE = new Map<string, string>([
  ["ts", "t"],
  ["msgId", "i"],
  ["ua", "u"],
  ["origin", "o"],
  ["country", "c"],
  ["city", "y"],
  ["version", "v"],
])
const META_DECODE = invert(META_ENCODE)

/** Keys inside the nested `seek` object. */
const SEEK_ENCODE = new Map<string, string>([
  ["tableId", "T"],
  ["ruleType", "r"],
])
const SEEK_DECODE = invert(SEEK_ENCODE)

/** Renames keys via `map`; unmapped keys are kept. Uses fromEntries so `__proto__` stays a plain key. */
function mapKeys(obj: Obj, map: Map<string, string>): Obj {
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [map.get(k) ?? k, v])
  )
}

function mapIfObj(v: unknown, map: Map<string, string>): unknown {
  return isObj(v) ? mapKeys(v, map) : v
}

function mapRuleType(v: unknown, map: Map<string, string>): unknown {
  return typeof v === "string" ? (map.get(v) ?? v) : v
}

/** Renames and value-codes the nested `seek` object. Canonical keys pass through. */
function encodeSeek(v: unknown): unknown {
  if (!isObj(v)) return v
  return Object.fromEntries(
    Object.entries(v).map(([k, val]) => {
      const key = SEEK_ENCODE.get(k) ?? k
      return [key, key === "r" ? mapRuleType(val, RULE_TYPE_ENCODE) : val]
    })
  )
}

/** Decodes compact `seek` keys and `r` values; canonical keys pass through. */
function decodeSeek(v: unknown): unknown {
  if (!isObj(v)) return v
  return Object.fromEntries(
    Object.entries(v).map(([k, val]) => {
      const value = k === "r" ? mapRuleType(val, RULE_TYPE_DECODE) : val
      return [SEEK_DECODE.get(k) ?? k, value]
    })
  )
}

/** Canonical lobby message -> compact JSON string. */
export function encodeWire(msg: Obj): string {
  const messageType =
    typeof msg.messageType === "string" ? msg.messageType : undefined
  const typeCodes =
    messageType !== undefined ? TYPE_ENCODE.get(messageType) : undefined

  const out = Object.fromEntries(
    Object.entries(msg).map(([k, v]) => {
      const key = ROLE_ENCODE.get(k) ?? TOP_ENCODE.get(k) ?? k
      let value: unknown = v
      if (k === "meta") value = mapIfObj(v, META_ENCODE)
      else if (k === "seek") value = encodeSeek(v)
      else if (k === "messageType")
        value = MESSAGE_TYPE_ENCODE.get(v as string) ?? v
      else if (k === "type") value = typeCodes?.get(v as string) ?? v
      else if (k === "ruleType") value = mapRuleType(v, RULE_TYPE_ENCODE)
      return [key, value]
    })
  )
  return JSON.stringify(out)
}

/**
 * Compact or canonical parsed frame -> canonical plain object. Non-objects pass
 * through unchanged.
 */
export function decodeWireValue(parsed: unknown): unknown {
  if (!isObj(parsed)) return parsed

  // Expand the messageType value first: it selects the role and type tables.
  // Canonical words pass through because they are not codes.
  const rawMessageType = parsed.m
  const messageType =
    typeof rawMessageType === "string"
      ? (MESSAGE_TYPE_DECODE.get(rawMessageType) ?? rawMessageType)
      : parsed.messageType
  const roles =
    typeof messageType === "string" ? ROLE_DECODE.get(messageType) : undefined
  const typeCodes =
    typeof messageType === "string" ? TYPE_DECODE.get(messageType) : undefined

  return Object.fromEntries(
    Object.entries(parsed).map(([k, v]) => {
      const key = roles?.get(k) ?? TOP_DECODE.get(k) ?? k
      let value: unknown = v
      if (k === "meta") value = mapIfObj(v, META_DECODE)
      else if (k === "s") value = decodeSeek(v)
      else if (k === "m")
        value = typeof rawMessageType === "string" ? messageType : v
      else if (k === "t") value = typeCodes?.get(v as string) ?? v
      else if (k === "r") value = mapRuleType(v, RULE_TYPE_DECODE)
      return [key, value]
    })
  )
}

/**
 * Approximate epoch milliseconds for an Nchan message id (`<unix seconds>:<tag>`).
 * The tag is a per-second counter, so *10 keeps messages in order up to 100 per
 * second.
 */
export function tsFromNchanId(id: string): number | undefined {
  const match = /^(\d+):(\d+)$/.exec(id)
  if (!match) return undefined
  return Number(match[1]) * 1000 + Number(match[2]) * 10
}

/**
 * Compact or canonical frame -> canonical JSON string. Anything not in a table
 * passes through unchanged. Non-JSON input is returned as-is.
 *
 * `assumePresence` is set by the presence subscription only: the lobby fanout
 * drops the coded `m` from presence frames, so a frame carrying neither `m` nor
 * `messageType` is one. Table subscriptions leave it off.
 *
 * `messageId` is the Nchan `id:` header of a table frame. The server strips
 * `meta.t` from table frames, so when the decoded meta has no `ts`, it is
 * rebuilt from the id.
 */
export function decodeWire(
  raw: string,
  assumePresence = false,
  messageId?: string
): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return raw
  }
  if (!isObj(parsed)) return raw
  if (
    assumePresence &&
    parsed.m === undefined &&
    parsed.messageType === undefined
  ) {
    parsed = { ...parsed, messageType: "presence" }
  }
  let decoded = decodeWireValue(parsed)
  if (messageId !== undefined && isObj(decoded) && isObj(decoded.meta)) {
    const ts = tsFromNchanId(messageId)
    if (ts !== undefined && decoded.meta.ts === undefined) {
      decoded = { ...decoded, meta: { ...decoded.meta, ts } }
    }
  }
  return JSON.stringify(decoded)
}
