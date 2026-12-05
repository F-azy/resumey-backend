import { query } from '../config/db.js';

export const createTable = () =>
  query(`
    CREATE TABLE IF NOT EXISTS ai_waitlist (
      id          SERIAL PRIMARY KEY,
      email       VARCHAR(254) NOT NULL UNIQUE,
      user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      notified_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_ai_waitlist_pending ON ai_waitlist(id) WHERE notified_at IS NULL;
  `);

// One row per email. Booking again after being notified puts the person back on the list.
export const add = ({ email, userId }) =>
  query(
    `INSERT INTO ai_waitlist (email, user_id) VALUES ($1, $2)
     ON CONFLICT (email) DO UPDATE SET
       user_id = COALESCE(EXCLUDED.user_id, ai_waitlist.user_id),
       created_at = CASE WHEN ai_waitlist.notified_at IS NULL THEN ai_waitlist.created_at ELSE NOW() END,
       notified_at = NULL`,
    [email, userId || null]
  );

export const pending = async (limit = 200) => {
  const { rows } = await query('SELECT id, email FROM ai_waitlist WHERE notified_at IS NULL ORDER BY id LIMIT $1', [limit]);
  return rows;
};

export const markNotified = (ids) =>
  ids.length ? query('UPDATE ai_waitlist SET notified_at = NOW() WHERE id = ANY($1::int[])', [ids]) : Promise.resolve();