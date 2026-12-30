import { Router } from 'express';
import {
  createLibrary,
  deleteLibrary,
  deleteLibrarySong,
  listLibraries,
  listLibrarySongs,
  recordSongPlay,
  renameLibrarySong,
} from '../controllers/library.controller.js';
import { saveSong } from '../controllers/song.controller.js';
import requireAuth from '../middlewares/auth.js';

const router = Router();

router.use(requireAuth);
router.post('/', createLibrary);
router.get('/', listLibraries);
router.get('/:libraryId/songs', listLibrarySongs);
router.put('/:libraryId/songs', saveSong);
router.patch('/:libraryId/songs/:songId', renameLibrarySong);
router.post('/:libraryId/songs/:songId/play', recordSongPlay);
router.delete('/:libraryId/songs/:songId', deleteLibrarySong);
router.delete('/:libraryId', deleteLibrary);

export default router;
