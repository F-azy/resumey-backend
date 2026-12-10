import { Router } from 'express';
import authRoutes from './auth.routes.js';
import resumeRoutes from './resume.routes.js';
import templateRoutes from './template.routes.js';
import uploadRoutes from './upload.routes.js';
import billingRoutes from './billing.routes.js';
import waitlistRoutes from './waitlist.routes.js';
import profileRoutes from './profile.routes.js';



const router = Router();

router.get('/health', (_req, res) => res.json({ ok: true }));
router.use('/auth', authRoutes);
router.use('/resume', resumeRoutes);
router.use('/templates', templateRoutes);
router.use('/profile', profileRoutes);
router.use('/upload', uploadRoutes);
router.use('/billing', billingRoutes);
router.use('/waitlist', waitlistRoutes);

export default router;