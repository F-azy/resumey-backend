import { query } from '../config/db.js';

export const createTable = () =>
  query(`
    CREATE TABLE IF NOT EXISTS users (
      id            SERIAL PRIMARY KEY,
      name          VARCHAR(120) NOT NULL,
      email         VARCHAR(255) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_public_id TEXT;
  `);

export const create = async ({ name, email, passwordHash }) => {
  const { rows } = await query(
    `INSERT INTO users (name, email, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id, name, email, created_at`,
    [name, email, passwordHash]
  );
  return rows[0];
};

export const findByEmail = async (email) => {
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
  return rows[0];
};

export const findById = async (id) => {
  const { rows } = await query('SELECT id, name, email, created_at FROM users WHERE id = $1', [id]);
  return rows[0];
};

/* ---------- profile ---------- */
const PROFILE = 'id, name, email, avatar_url';

export const findProfile = async (id) => {
  const { rows } = await query(`SELECT ${PROFILE} FROM users WHERE id = $1`, [id]);
  return rows[0];
};

export const updateName = async (id, name) => {
  const { rows } = await query(`UPDATE users SET name = $2 WHERE id = $1 RETURNING ${PROFILE}`, [id, name]);
  return rows[0];
};

export const updateEmail = async (id, email) => {
  const { rows } = await query(`UPDATE users SET email = $2 WHERE id = $1 RETURNING ${PROFILE}`, [id, email]);
  return rows[0];
};

export const emailTaken = async (email, exceptId) => {
  const { rows } = await query('SELECT 1 FROM users WHERE email = $1 AND id <> $2', [email, exceptId]);
  return rows.length > 0;
};

// The Cloudinary id of the current profile picture, needed to delete it
export const getAvatarRef = async (id) => {
  const { rows } = await query('SELECT avatar_url, avatar_public_id FROM users WHERE id = $1', [id]);
  return rows[0];
};

export const setAvatar = async (id, { url, publicId }) => {
  const { rows } = await query(
    `UPDATE users SET avatar_url = $2, avatar_public_id = $3 WHERE id = $1 RETURNING ${PROFILE}`,
    [id, url, publicId]
  );
  return rows[0];
};

export const clearAvatar = async (id) => {
  const { rows } = await query(`UPDATE users SET avatar_url = NULL, avatar_public_id = NULL WHERE id = $1 RETURNING ${PROFILE}`, [id]);
  return rows[0];
};