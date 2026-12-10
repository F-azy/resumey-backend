import { Router } from 'express';
import { getProfile, updateName, uploadAvatar, deleteAvatar, requestEmailOtp, verifyEmailOtp } from '../controllers/profile.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { uploadImage } from '../middleware/upload.middleware.js';

const router = Router();

router.use(requireAuth);

router.get('/', getProfile);
router.put('/', updateName);
router.post('/avatar', uploadImage, uploadAvatar); // multipart field "image"
router.delete('/avatar', deleteAvatar);
router.post('/email/otp', requestEmailOtp);
router.post('/email/verify', verifyEmailOtp);

export default router;