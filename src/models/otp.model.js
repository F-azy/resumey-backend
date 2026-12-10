import { query } from '../config/db.js';

// One pending "change my email" code per account. Only a hash of the code is stored.
export const createTable = () =>
  query(`
    CREATE TABLE IF NOT EXISTS email_otps (
      user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      new_email    VARCHAR(255) NOT NULL,
      otp_hash     TEXT NOT NULL,
      expires_at   TIMESTAMPTZ NOT NULL,
      attempts     INTEGER NOT NULL DEFAULT 0,
      last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      window_count INTEGER NOT NULL DEFAULT 1
    )
  `);

export const get = async (userId) => {
  const { rows } = await query('SELECT * FROM email_otps WHERE user_id = $1', [userId]);
  return rows[0];
};

// A new code replaces the old one and resets the wrong-attempt counter. window_* counts codes sent in the last hour.
export const save = (userId, { email, hash, expiresAt }) =>
  query(
    `INSERT INTO email_otps (user_id, new_email, otp_hash, expires_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET
       new_email = EXCLUDED.new_email,
       otp_hash = EXCLUDED.otp_hash,
       expires_at = EXCLUDED.expires_at,
       attempts = 0,
       last_sent_at = NOW(),
       window_start = CASE WHEN email_otps.window_start > NOW() - INTERVAL '1 hour' THEN email_otps.window_start ELSE NOW() END,
       window_count = CASE WHEN email_otps.window_start > NOW() - INTERVAL '1 hour' THEN email_otps.window_count + 1 ELSE 1 END`,
    [userId, email, hash, expiresAt]
  );

export const addAttempt = async (userId) => {
  const { rows } = await query('UPDATE email_otps SET attempts = attempts + 1 WHERE user_id = $1 RETURNING attempts', [userId]);
  return rows[0]?.attempts ?? 0;
};

export const remove = (userId) => query('DELETE FROM email_otps WHERE user_id = $1', [userId]);