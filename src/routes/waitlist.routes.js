import { Router } from 'express';
import { join, notify } from '../controllers/waitlist.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

// Called by a cron service with a secret, so it sits before requireAuth
router.route('/notify').get(notify).post(notify);
router.post('/', requireAuth, join);

export default router;