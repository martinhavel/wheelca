import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error(
    'JWT_SECRET env var is required and must be at least 32 chars. ' +
    'Generate with: openssl rand -base64 48'
  );
}

const CSRF_SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
}

export function authPlugin(app) {
  app.decorateRequest('user', null);

  app.decorate('authenticate', async (request, reply) => {
    // Bearer header still accepted for non-browser clients (curl, scripts).
    // Cookie auth only for browser; cookie auth requires CSRF token to match.
    const bearer = request.headers.authorization?.replace('Bearer ', '');
    const cookieToken = request.cookies?.wc_token;
    const token = bearer || cookieToken;
    if (!token) return reply.code(401).send({ error: 'Nepřihlášen' });

    // CSRF protection: any state-changing request authenticated by cookie
    // must echo the wc_csrf cookie in the X-CSRF-Token header (double-submit).
    // Bearer-token requests are exempt (CSRF is a browser-cookie problem).
    if (!bearer && !CSRF_SAFE_METHODS.has(request.method)) {
      const cookieCsrf = request.cookies?.wc_csrf;
      const headerCsrf = request.headers['x-csrf-token'];
      if (!cookieCsrf || !headerCsrf || cookieCsrf !== headerCsrf) {
        return reply.code(403).send({ error: 'Neplatný CSRF token' });
      }
    }

    try {
      const payload = jwt.verify(token, JWT_SECRET);
      const result = await app.db.query(
        'SELECT id, email, display_name, role FROM users WHERE id = $1 AND deleted_at IS NULL',
        [payload.sub]
      );
      if (!result.rows[0]) return reply.code(401).send({ error: 'Uživatel nenalezen' });
      if (result.rows[0].role === 'banned') return reply.code(403).send({ error: 'Účet zablokován' });
      request.user = result.rows[0];
    } catch {
      return reply.code(401).send({ error: 'Neplatné přihlášení' });
    }
  });

  app.decorate('requireAdmin', async (request, reply) => {
    await app.authenticate(request, reply);
    if (reply.sent) return;
    if (request.user?.role !== 'admin') return reply.code(403).send({ error: 'Vyžadováno oprávnění správce' });
  });
}
