import { Router } from 'express';
import { createLibrary, renameLibrarySong } from '../controllers/library.controller.js';
import {
  createSongAudioUpload,
  deleteSong,
  replaceSongAudio,
} from '../controllers/song.controller.js';
import {
  completeMobileSongUpload,
  prepareMobileSongUpload,
} from '../controllers/mobile-song-upload.controller.js';
import requireAuth from '../middlewares/auth.js';

const router = Router();

router.use(requireAuth);
router.post('/libraries', createLibrary);
router.patch('/libraries/:libraryId/songs/:songId', renameLibrarySong);
router.post('/libraries/:libraryId/songs/upload', prepareMobileSongUpload);
router.post('/songs/:songId/audio-upload/complete', completeMobileSongUpload);

// Delete song routes
// 1. DELETE /api/mobile/songs/:songId (songId in URL path parameter)
// 2. DELETE /api/mobile/songs (songId in JSON body)
// 3. DELETE /api/mobile/libraries/:libraryId/songs/:songId (scoped by libraryId)
// 4. POST /api/mobile/songs/delete (fallback for clients where DELETE body is restricted)
router.delete('/songs/:songId', deleteSong);
router.delete('/songs', deleteSong);
router.delete('/libraries/:libraryId/songs/:songId', deleteSong);
router.post('/songs/delete', deleteSong);
router.post('/songs/:songId/audio-upload', createSongAudioUpload);
router.put('/songs/:songId/audio', replaceSongAudio);

export default router;
