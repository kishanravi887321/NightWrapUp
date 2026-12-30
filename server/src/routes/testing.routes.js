import { Router } from 'express';
import {
  createTestingMp3,
  createTestingMp3WithoutCloudinary,
} from '../controllers/testing.controller.js';
import requireAuth from '../middlewares/auth.js';

const router = Router();

router.use(requireAuth);
router.post('/mp3', createTestingMp3);
router.get('/mp3', createTestingMp3);
router.post('/not-upload-to-cloudinary', createTestingMp3WithoutCloudinary);
router.get('/not-upload-to-cloudinary', createTestingMp3WithoutCloudinary);

export default router;
