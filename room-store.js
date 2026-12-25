/** Shared rooms use Redis on Vercel; local development can use memory. */
export class StoreError extends Error {
  constructor(message = 'Online rooms are temporarily unavailable.') {
    super(message);
    this.status = 503;
    this.code = 'ROOMS_UNAVAILABLE';
  }
}

export function createMemoryStore() {
  const rooms = new Map();
  const limits = new Map();
  return {
    kind: 'memory',
    async read(code) {
      const entry = rooms.get(code);
      if (!entry || entry.expiresAt <= Date.now()) { rooms.delete(code); return null; }
      return { raw: entry.raw, room: JSON.parse(entry.raw) };
    },
    async compareAndSet(code, expectedRaw, room) {
      const current = rooms.get(code);
      const raw = current && current.expiresAt > Date.now() ? current.raw : null;
      if (raw !== expectedRaw) return false;
      rooms.set(code, { raw: JSON.stringify(room), expiresAt: room.expiresAt });
      return true;
    },
    async consumeRateLimit(key, limit, seconds) {
      const now = Date.now();
      for (const [k,v] of limits) if (v.resetAt <= now) limits.delete(k);
      let counter = limits.get(key);
      if (!counter) { counter = { count: 0, resetAt: now + seconds * 1000 }; limits.set(key, counter); }
      counter.count += 1;
      return counter.count <= limit;
    },
  };
}

const CAS_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if ARGV[1] == '__missing__' then
  if current then return 0 end
elseif current ~= ARGV[1] then
  return 0
end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1`;
const LIMIT_SCRIPT = `
local value = redis.call('INCR', KEYS[1])
if value == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return value`;

export function createRedisStore({ url, token, fetch: fetcher = globalThis.fetch }) {
  let endpoint;
  try { endpoint = new URL(url); } catch { throw new StoreError(); }
  if (endpoint.protocol !== 'https:' || !token) throw new StoreError();
  async function command(args) {
    let response;
    try {
      response = await fetcher(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error('Storage request failed');
      const result = await response.json();
      if (result.error || !Object.hasOwn(result, 'result')) throw new Error('Storage rejected command');
      return result.result;
    } catch { throw new StoreError(); }
  }
  return {
    kind: 'redis',
    async read(code) {
      const raw = await command(['GET', `rare-rivals:room:${code}`]);
      if (raw === null) return null;
      try { return { raw, room: JSON.parse(raw) }; } catch { throw new StoreError(); }
    },
    async compareAndSet(code, expectedRaw, room) {
      const ttl = Math.max(1, Math.ceil((room.expiresAt - Date.now()) / 1000));
      const result = await command(['EVAL', CAS_SCRIPT, '1', `rare-rivals:room:${code}`, expectedRaw ?? '__missing__', JSON.stringify(room), String(ttl)]);
      return result === 1;
    },
    async consumeRateLimit(key, limit, seconds) {
      const value = await command(['EVAL', LIMIT_SCRIPT, '1', `rare-rivals:limit:${key}`, String(seconds)]);
      return value <= limit;
    },
  };
}

let singleton;
export function getRoomStore() {
  if (singleton) return singleton;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) singleton = createRedisStore({ url, token });
  else if (process.env.VERCEL || process.env.NODE_ENV === 'production' || url || token) throw new StoreError('Online rooms are being set up. Please try again soon.');
  else singleton = createMemoryStore();
  return singleton;
}
