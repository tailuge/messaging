// 4 random base36 characters, the same shape as the player id suffix.
export function getUID() {
  return Math.random().toString(36).slice(2, 6)
}
