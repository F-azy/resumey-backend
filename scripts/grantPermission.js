// TEST TOOL: gives an existing account premium access without a real payment.
// Run it by hand from the backend folder. It is not an API route and must never become one.
//
//   node scripts/grantPremium.js                       10 resume credits for faseen1@gmail.com
//   node scripts/grantPremium.js other@mail.com        another account
//   node scripts/grantPremium.js --credits 3           a different number of credits
//   node scripts/grantPremium.js --unlock-all          also unlock every resume the account already has
//   node scripts/grantPremium.js --revoke              remove the test access and re-lock those resumes
//
// It writes the same rows a real payment would (a paid purchase, then unlocked resumes), so the app
// behaves exactly as it does for a paying user. Test purchases are marked TEST-GRANT-... with amount 0.
import { pathToFileURL } from 'url';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';

const DEFAULT_EMAIL = 'faseen1@gmail.com';
const MARK = 'TEST-GRANT-';

function parseArgs(argv) {
  const flag = (name) => argv.includes(`--${name}`);
  const at = argv.indexOf('--credits');
  const credits = at >= 0 ? Number(argv[at + 1]) : 10;
  const email = (argv.find((a) => a.includes('@')) || DEFAULT_EMAIL).replace(/["']/g, '').trim().toLowerCase();
  if (!Number.isInteger(credits) || credits < 1 || credits > 1000) throw new Error('--credits must be a whole number from 1 to 1000');
  return { email, credits, unlockAll: flag('unlock-all'), revoke: flag('revoke') };
}

function describeDatabase() {
  if (env.databaseUrl) {
    const u = new URL(env.databaseUrl);
    return `${u.host}${u.pathname}`;
  }
  return `${env.db.host}:${env.db.port}/${env.db.database}`;
}

async function status(userId) {
  const { rows: c } = await pool.query(
    `SELECT COALESCE(SUM(resumes_allowed - credits_used), 0)::int AS remaining
     FROM purchases WHERE user_id = $1 AND status = 'paid'`,
    [userId]
  );
  const { rows: r } = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE unlocked_at IS NOT NULL)::int AS unlocked,
            COUNT(*) FILTER (WHERE unlocked_at IS NULL)::int AS locked
     FROM resumes WHERE user_id = $1`,
    [userId]
  );
  return { creditsRemaining: c[0].remaining, unlockedResumes: r[0].unlocked, lockedResumes: r[0].locked };
}

export async function run(argv, log = console.log) {
  const { email, credits, unlockAll, revoke } = parseArgs(argv);
  log(`Database: ${describeDatabase()}`);

  const { rows: users } = await pool.query('SELECT id, name, email FROM users WHERE email = $1', [email]);
  if (!users.length) throw new Error(`No account with the email ${email}. Register it in the app first.`);
  const user = users[0];
  log(`Account:  ${user.email} (id ${user.id})`);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (revoke) {
      const { rows: grants } = await client.query(
        `SELECT id FROM purchases WHERE user_id = $1 AND razorpay_order_id LIKE $2`,
        [user.id, `${MARK}%`]
      );
      const ids = grants.map((g) => g.id);
      // Re-lock first: deleting a purchase would otherwise just clear the link and leave the resume unlocked
      const { rowCount: relocked } = await client.query(
        `UPDATE resumes SET unlocked_at = NULL, purchase_id = NULL WHERE user_id = $1 AND purchase_id = ANY($2::int[])`,
        [user.id, ids]
      );
      await client.query('DELETE FROM purchases WHERE id = ANY($1::int[])', [ids]);
      await client.query('COMMIT');
      log(`Removed ${ids.length} test purchase(s) and re-locked ${relocked} resume(s).`);
    } else {
      const stamp = Date.now();
      const { rows } = await client.query(
        `INSERT INTO purchases (user_id, plan_id, amount_paise, resumes_allowed, status, razorpay_order_id, razorpay_payment_id, paid_at)
         VALUES ($1, 'test-grant', 0, $2, 'paid', $3, $4, NOW()) RETURNING id`,
        [user.id, credits, `${MARK}${stamp}`, `TEST-PAY-${stamp}`]
      );
      let unlocked = 0;
      if (unlockAll) {
        // Linked to the test purchase so --revoke can re-lock exactly these resumes
        ({ rowCount: unlocked } = await client.query(
          `UPDATE resumes SET unlocked_at = NOW(), purchase_id = $2 WHERE user_id = $1 AND unlocked_at IS NULL`,
          [user.id, rows[0].id]
        ));
      }
      await client.query('COMMIT');
      log(`Granted ${credits} resume credit(s)${unlockAll ? ` and unlocked ${unlocked} existing resume(s)` : ''}.`);
    }
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const s = await status(user.id);
  log(`Now:      ${s.creditsRemaining} credit(s) left, ${s.unlockedResumes} resume(s) unlocked, ${s.lockedResumes} still locked.`);
  if (!revoke && !unlockAll && s.lockedResumes) {
    log('Next:     open a resume, press Unlock PDF and confirm. It uses one credit, then Download gives the clean PDF.');
  }
  return s;
}

// Only run when started from the command line (so tests can import run())
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2))
    .catch((err) => {
      console.error(`Failed: ${err.message}`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}