// In-memory token bucket per (IP, endpoint). Single-process by design —
// for multi-instance deploys, swap this for Redis (one INCR + EXPIRE per
// request). Today the backend is a single container, so the in-memory
// version is fine; this file is the single point to change later.

const limits = new Map();

function getKey(ip, endpoint) { return `${ip}:${endpoint}`; }

function cleanup() {
  const now = Date.now();
  for (const [key, val] of limits) {
    if (now > val.resetAt) limits.delete(key);
  }
}

// Run cleanup every 5 minutes
setInterval(cleanup, 5 * 60 * 1000);

export function rateLimit(endpoint, maxRequests, windowMs) {
  return async (request, reply) => {
    // request.ip is derived by Fastify from X-Forwarded-For only when the
    // request came from a trusted proxy (configured via trustProxy in
    // index.js). Direct attackers connecting through a non-trusted hop
    // get the socket peer address and cannot spoof a fake IP to dodge
    // the limit.
    const ip = request.ip;
    const key = getKey(ip, endpoint);
    const now = Date.now();

    let entry = limits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      limits.set(key, entry);
    }

    entry.count++;
    if (entry.count > maxRequests) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      reply.header('Retry-After', retryAfter);
      return reply.code(429).send({ error: 'Příliš mnoho požadavků', retryAfter });
    }
  };
}
