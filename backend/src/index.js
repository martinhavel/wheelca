import Fastify from 'fastify';
import cors from '@fastify/cors';
import pg from 'pg';
import { runMigrations } from './db/migrate.js';
import { barriersRoutes } from './routes/barriers.js';
import { poisRoutes } from './routes/pois.js';
import { footwaysRoutes } from './routes/footways.js';
import { routeRoutes } from './routes/route.js';
import { importRoutes } from './routes/import.js';
import { exportRoutes } from './routes/export.js';
import { ratingsRoutes } from './routes/ratings.js';
import cookie from '@fastify/cookie';
import { authPlugin } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { profileRoutes } from './routes/profile.js';
import { savedRoutesRoutes } from './routes/saved-routes.js';
import { adminRoutes } from './routes/admin.js';

const { Pool } = pg;

const REQUIRED_ENV = ['DATABASE_URL', 'JWT_SECRET'];
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv.length) {
  console.error(`Missing required env vars: ${missingEnv.join(', ')}`);
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: parseInt(process.env.DB_POOL_MAX || '20', 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

// Trust 1 reverse-proxy hop — that's the local cloudflared tunnel
// container forwarding from Cloudflare. Fastify will then derive
// request.ip from X-Forwarded-For instead of taking the socket peer
// (which is always cloudflared's IP). Direct attackers cannot bypass
// the rate limiter by spoofing X-Forwarded-For — Fastify only honours
// it when the connection came from a trusted hop count.
const app = Fastify({ logger: true, trustProxy: 1 });

await app.register(cors, { origin: ["https://stage-wheelca.mhai.app", "https://wheelca.mhai.app", "http://localhost:3011"], credentials: true });

await app.register(cookie);
authPlugin(app);

app.decorate('db', pool);

app.register(barriersRoutes, { prefix: '/api/barriers' });
app.register(poisRoutes, { prefix: '/api/pois' });
app.register(footwaysRoutes, { prefix: '/api/footways' });
app.register(routeRoutes, { prefix: '/api/route' });
app.register(importRoutes, { prefix: '/api/import' });
app.register(exportRoutes, { prefix: '/api/export' });
app.register(ratingsRoutes, { prefix: '/api/ratings' });
app.register(authRoutes, { prefix: '/api/auth' });
app.register(profileRoutes, { prefix: '/api/profile' });
app.register(savedRoutesRoutes, { prefix: '/api/routes' });
app.register(adminRoutes, { prefix: '/api/admin' });

// Nearest POI endpoint
app.get('/api/pois/nearest', async (req, reply) => {
  const { lat, lng, category, wheelchair, limit } = req.query;
  if (!lat || !lng) { reply.code(400); return { error: 'Missing lat, lng' }; }
  const params = [parseFloat(lng), parseFloat(lat)];
  const conditions = [];
  let idx = 3;
  if (category) { conditions.push('category = $' + idx++); params.push(category); }
  if (wheelchair) { conditions.push('wheelchair = $' + idx++); params.push(wheelchair); }
  params.push(parseInt(limit) || 5);
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const result = await pool.query(
    'SELECT id, osm_id, name, wheelchair, category, ST_AsGeoJSON(geom)::json as geometry, tags, ' +
    'ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) as distance_m ' +
    'FROM pois ' + where + ' ORDER BY geom <-> ST_SetSRID(ST_MakePoint($1, $2), 4326) LIMIT $' + idx,
    params
  );
  return {
    type: 'FeatureCollection',
    features: result.rows.map(r => ({
      type: 'Feature', id: r.id, geometry: r.geometry,
      properties: { osm_id: r.osm_id, name: r.name, wheelchair: r.wheelchair, category: r.category, tags: r.tags, distance_m: Math.round(parseFloat(r.distance_m)) }
    }))
  };
});

// Cheap liveness probe — Docker HEALTHCHECK and Cloudflare hit this every
// few seconds, no need to scan a 2.7k-row table for that.
app.get('/api/health', async () => {
  return { status: 'ok', time: new Date().toISOString() };
});

// Readiness — confirms DB connection works. Use this for 'is the app
// ready to serve traffic' checks; not for liveness loops.
app.get('/api/ready', async () => {
  await pool.query('SELECT 1');
  return { status: 'ready', time: new Date().toISOString() };
});

app.get('/api/stats', async () => {
  const stats = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM pois) as total_pois,
      (SELECT COUNT(*) FROM pois WHERE wheelchair = 'yes') as accessible_pois,
      (SELECT COUNT(*) FROM pois WHERE wheelchair = 'limited') as limited_pois,
      (SELECT COUNT(*) FROM pois WHERE wheelchair = 'no') as inaccessible_pois,
      (SELECT COUNT(*) FROM footways) as total_footways,
      (SELECT COUNT(*) FROM barriers WHERE active = true) as active_barriers,
      (SELECT COUNT(*) FROM pois WHERE category = 'toilets') as total_toilets,
      (SELECT COUNT(*) FROM pois WHERE category = 'toilets' AND wheelchair = 'yes') as accessible_toilets,
      (SELECT COUNT(*) FROM ratings) as total_ratings
  `);
  return stats.rows[0];
});

// Apply pending migrations before opening the listener — failure here
// should keep the container in a CrashLoopBackOff style state, not
// silently serve traffic against a half-migrated schema.
try {
  await runMigrations(pool, app.log);
} catch (err) {
  app.log.error({ err: err.message }, 'migration failed');
  process.exit(1);
}

const port = parseInt(process.env.PORT || '3000');
await app.listen({ port, host: '0.0.0.0' });

// Graceful shutdown: drain in-flight requests, close DB pool, exit clean.
const shutdown = async (signal) => {
  app.log.info({ signal }, 'shutting down');
  try {
    await app.close();
    await pool.end();
  } catch (err) {
    app.log.error({ err }, 'error during shutdown');
  }
  process.exit(0);
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
