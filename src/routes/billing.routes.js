import { Router } from 'express';
import { plans, me, createOrder, verify } from '../controllers/billing.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.get('/plans', plans); // public: also used by the Pricing page
router.get('/me', requireAuth, me);
router.post('/orders', requireAuth, createOrder);
router.post('/verify', requireAuth, verify);

export default router;