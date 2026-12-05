import * as Waitlist from '../models/waitlist.model.js';
import { aiAvailable } from './groq.service.js';
import { sendEmail, emailConfigured, serviceBackEmail } from './email.service.js';

const BATCH = 200; // Brevo's free plan allows 300 emails a day
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = false;

// If people are waiting and the AI works again, email them once and mark them notified.
export async function notifyWaitlist() {
  if (running) return { skipped: 'already running' };
  running = true;
  try {
    const waiting = await Waitlist.pending(BATCH);
    if (!waiting.length) return { waiting: 0, sent: 0 };
    if (!emailConfigured()) return { waiting: waiting.length, sent: 0, skipped: 'email not configured' };
    if (!(await aiAvailable())) return { waiting: waiting.length, sent: 0, skipped: 'AI still busy' };

    const { subject, html } = serviceBackEmail();
    const sent = [];
    for (const w of waiting) {
      if (await sendEmail({ to: w.email, subject, html })) sent.push(w.id);
      await sleep(150);
    }
    await Waitlist.markNotified(sent);
    return { waiting: waiting.length, sent: sent.length };
  } finally {
    running = false;
  }
}

// Backup for when the server stays awake. On a host that sleeps, call GET /api/waitlist/notify from a cron service too.
export function startWaitlistTimer() {
  const minutes = Number(process.env.WAITLIST_CHECK_MINUTES) || 15;
  const timer = setInterval(() => notifyWaitlist().catch((e) => console.error('Waitlist check failed:', e.message)), minutes * 60 * 1000);
  timer.unref?.();
}