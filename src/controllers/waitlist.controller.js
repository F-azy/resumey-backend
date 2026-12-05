import * as Waitlist from '../models/waitlist.model.js';
import { notifyWaitlist } from '../services/waitlist.service.js';
import { httpError } from '../utils/httpError.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// "Book your resume": saves only the email. The person redoes the upload when we write to them.
export async function join(req, res, next) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (email.length > 254 || !EMAIL.test(email)) throw httpError(400, 'Enter a valid email address');
    await Waitlist.add({ email, userId: req.user?.id });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
}

// For a cron service: GET or POST /api/waitlist/notify with the header x-cron-secret (or ?secret=) equal to CRON_SECRET
export async function notify(req, res, next) {
  try {
    const secret = process.env.CRON_SECRET;
    const given = req.get('x-cron-secret') || req.query.secret;
    if (!secret || given !== secret) throw httpError(401, 'Not allowed');
    res.json(await notifyWaitlist());
  } catch (err) {
    next(err);
  }
}