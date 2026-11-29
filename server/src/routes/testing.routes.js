import { Router } from 'express';
import {
  createTestingMp3,
  inspectTestingYouTubeMetadata,
} from '../controllers/testing.controller.js';
import requireAuth from '../middlewares/auth.js';

const router = Router();

router.use(requireAuth);
router.post('/youtube-metadata', inspectTestingYouTubeMetadata);
router.post('/mp3', createTestingMp3);
router.get('/mp3', createTestingMp3);

export default router;
