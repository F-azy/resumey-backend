import { query } from '../config/db.js';

export const createTable = () =>
  query(`
    CREATE TABLE IF NOT EXISTS purchases (
      id                  SERIAL PRIMARY KEY,
      user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id             VARCHAR(30) NOT NULL,
      amount_paise        INTEGER NOT NULL,
      resumes_allowed     INTEGER NOT NULL,
      credits_used        INTEGER NOT NULL DEFAULT 0,
      status              VARCHAR(20) NOT NULL DEFAULT 'created',
      razorpay_order_id   VARCHAR(64) NOT NULL UNIQUE,
      razorpay_payment_id VARCHAR(64),
      created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at             TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases(user_id);
  `);

export const create = async ({ userId, planId, amountPaise, resumesAllowed, orderId }) => {
  const { rows } = await query(
    `INSERT INTO purchases (user_id, plan_id, amount_paise, resumes_allowed, razorpay_order_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [userId, planId, amountPaise, resumesAllowed, orderId]
  );
  return rows[0];
};

export const findByOrder = async (orderId) => {
  const { rows } = await query('SELECT * FROM purchases WHERE razorpay_order_id = $1', [orderId]);
  return rows[0];
};

// Safe to call repeatedly (verify endpoint and webhook can both arrive): the credits belong to the row.
export const markPaid = async (orderId, paymentId) => {
  const { rows } = await query(
    `UPDATE purchases SET status = 'paid',
       razorpay_payment_id = COALESCE(razorpay_payment_id, $2),
       paid_at = COALESCE(paid_at, NOW())
     WHERE razorpay_order_id = $1 RETURNING *`,
    [orderId, paymentId]
  );
  return rows[0];
};

export const credits = async (userId) => {
  const { rows } = await query(
    `SELECT COALESCE(SUM(resumes_allowed - credits_used), 0)::int AS remaining,
            COUNT(*)::int AS purchases
     FROM purchases WHERE user_id = $1 AND status = 'paid'`,
    [userId]
  );
  return rows[0];
};

// Spends one credit and unlocks the resume in a single statement. Nothing is spent if the resume
// is already unlocked, is not the user's, or no credit is left. Deleting a resume never refunds a credit.
export const unlockResume = async (userId, resumeId) => {
  const { rows } = await query(
    `WITH pick AS (
       SELECT id FROM purchases
       WHERE user_id = $1 AND status = 'paid' AND credits_used < resumes_allowed
         AND EXISTS (SELECT 1 FROM resumes WHERE id = $2 AND user_id = $1 AND unlocked_at IS NULL)
       ORDER BY id LIMIT 1 FOR UPDATE
     ), bump AS (
       UPDATE purchases p SET credits_used = p.credits_used + 1 FROM pick WHERE p.id = pick.id RETURNING p.id
     )
     UPDATE resumes r SET unlocked_at = NOW(), purchase_id = (SELECT id FROM bump)
     WHERE r.id = $2 AND r.user_id = $1 AND r.unlocked_at IS NULL AND EXISTS (SELECT 1 FROM bump)
     RETURNING r.id, r.unlocked_at`,
    [userId, resumeId]
  );
  return rows[0];
};