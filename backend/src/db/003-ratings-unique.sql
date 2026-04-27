-- One rating per (poi, user). Required for ratings.js ON CONFLICT upsert.
-- Existing 'anonymous' rows would violate this; collapse them first.

-- Keep only the most recent 'anonymous' rating per POI; delete the older ones.
DELETE FROM ratings r
WHERE r.rated_by = 'anonymous'
  AND r.id NOT IN (
    SELECT DISTINCT ON (poi_id) id
      FROM ratings
     WHERE rated_by = 'anonymous'
     ORDER BY poi_id, created_at DESC
  );

-- Now safe to add the constraint.
ALTER TABLE ratings
  ADD CONSTRAINT ratings_poi_user_unique UNIQUE (poi_id, rated_by);

CREATE INDEX IF NOT EXISTS idx_ratings_user ON ratings(rated_by);
