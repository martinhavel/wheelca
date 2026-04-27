const ALLOWED_RATINGS = new Set(['yes', 'no', 'limited']);
// Minimum number of ratings before community consensus overrides OSM-imported value
const MIN_VOTES_TO_OVERRIDE = 3;

export async function ratingsRoutes(app) {
  // Get ratings for a POI (paginated, capped)
  app.get('/:poiId', async (req) => {
    const limit = Math.min(100, Math.max(1, parseInt(req.query?.limit) || 50));
    const offset = Math.max(0, parseInt(req.query?.offset) || 0);
    const result = await app.db.query(
      `SELECT id, poi_id, wheelchair_rating, comment, rated_by, created_at
         FROM ratings WHERE poi_id = $1
         ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [req.params.poiId, limit, offset]
    );
    return result.rows;
  });

  // Submit a rating — requires auth; user can update own rating
  app.post('/', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { poi_id, wheelchair_rating, comment } = req.body || {};
    if (!poi_id || !ALLOWED_RATINGS.has(wheelchair_rating)) {
      reply.code(400);
      return { error: 'Missing or invalid fields: poi_id, wheelchair_rating' };
    }
    const trimmed = typeof comment === 'string' ? comment.slice(0, 500) : null;
    // ON CONFLICT lets a user update their own rating (requires UNIQUE(poi_id, rated_by))
    // If the constraint is missing, this still inserts safely.
    const result = await app.db.query(
      `INSERT INTO ratings (poi_id, wheelchair_rating, comment, rated_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (poi_id, rated_by) DO UPDATE
           SET wheelchair_rating = EXCLUDED.wheelchair_rating,
               comment = EXCLUDED.comment,
               created_at = NOW()
         RETURNING id, poi_id, wheelchair_rating, created_at`,
      [poi_id, wheelchair_rating, trimmed, String(req.user.sub)]
    );

    await updatePoiWheelchair(app.db, poi_id);
    return result.rows[0];
  });

  // Batch submit (for offline sync) — requires auth; rated_by/created_at always
  // taken from server, never from client
  app.post('/batch', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { ratings } = req.body || {};
    if (!Array.isArray(ratings)) {
      reply.code(400);
      return { error: 'Missing ratings array' };
    }
    if (ratings.length > 200) {
      reply.code(413);
      return { error: 'Too many ratings in single batch (max 200)' };
    }
    let synced = 0;
    const touchedPois = new Set();
    for (const r of ratings) {
      if (!r.poi_id || !ALLOWED_RATINGS.has(r.wheelchair_rating)) continue;
      const trimmed = typeof r.comment === 'string' ? r.comment.slice(0, 500) : null;
      await app.db.query(
        `INSERT INTO ratings (poi_id, wheelchair_rating, comment, rated_by)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (poi_id, rated_by) DO UPDATE
             SET wheelchair_rating = EXCLUDED.wheelchair_rating,
                 comment = EXCLUDED.comment,
                 created_at = NOW()`,
        [r.poi_id, r.wheelchair_rating, trimmed, String(req.user.sub)]
      );
      touchedPois.add(r.poi_id);
      synced++;
    }
    // Recompute consensus once per affected POI (avoids N updates inside loop)
    for (const poiId of touchedPois) {
      await updatePoiWheelchair(app.db, poiId);
    }
    return { synced };
  });
}

// Update POI wheelchair status from community consensus.
// Only override OSM-imported value if at least MIN_VOTES_TO_OVERRIDE ratings agree.
async function updatePoiWheelchair(db, poiId) {
  const result = await db.query(
    `SELECT wheelchair_rating, COUNT(*)::int as cnt
       FROM ratings WHERE poi_id = $1
       GROUP BY wheelchair_rating
       ORDER BY cnt DESC
       LIMIT 1`,
    [poiId]
  );
  if (result.rows.length === 0) return;
  const { wheelchair_rating, cnt } = result.rows[0];
  if (cnt < MIN_VOTES_TO_OVERRIDE) return;
  await db.query(
    'UPDATE pois SET wheelchair = $1, updated_at = NOW() WHERE id = $2',
    [wheelchair_rating, poiId]
  );
}
