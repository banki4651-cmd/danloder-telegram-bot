/**
 * In-memory TTL store for short callback_data IDs (Telegram limit: 64 bytes).
 */

const store = new Map();
const TTL_MS = 30 * 60 * 1000; // 30 minutes
let counter = 1;

/**
 * Save arbitrary payload and return a short unique key.
 * @param {object} data
 * @returns {string}
 */
export function saveSession(data) {
  const id = (counter++).toString(36);
  store.set(id, { data, expiresAt: Date.now() + TTL_MS });
  return id;
}

/**
 * Retrieve payload by short key, or null if missing/expired.
 * @param {string} id
 * @returns {object|null}
 */
export function getSession(id) {
  const entry = store.get(id);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(id);
    return null;
  }
  return entry.data;
}

// Periodic cleanup every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (now > entry.expiresAt) {
      store.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();
