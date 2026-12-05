import app from './app.js';
import { env } from './config/env.js';
import { initDb } from './config/initDb.js';
import { startWaitlistTimer } from './services/waitlist.service.js';


async function start() {
  try {
    await initDb();
    startWaitlistTimer();
    app.listen(env.port, () => console.log(`APi`));
  } catch (err) {
    console.error('Failed to start:', err.message);
    process.exit(1);
  }
}

start();
