const DEFAULT_TTL_MS = 30_000;
const MAX_ENTRIES = 120;

const store = new Map();

export function getCached(key) {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return undefined;
  }
  // Refresh LRU order on read
  store.delete(key);
  store.set(key, entry);
  return entry.value;
}

export function setCached(key, value, ttlMs = DEFAULT_TTL_MS) {
  if (store.has(key)) store.delete(key);
  while (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

export function invalidateCachePrefix(prefix) {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

export function clearAllCache() {
  store.clear();
}
