import mongoose from 'mongoose';
import Library from '../models/library.model.js';
import Song from '../models/song.model.js';
import { downloadMp3 } from '../services/my.mp3download.reder.js';
import { deleteMp3, extractCloudinaryPublicId } from '../services/cloudinary.service.js';
import { extractYouTubeVideoId } from '../services/youtubeMetadata.services.js';

export const saveSong = async (request, response, next) => {
  try {
    const song = await saveSongNow({
      libraryId: request.params.libraryId,
      userId: request.user.id,
      youtubeUrl: request.body?.youtubeUrl,
      songInput: request.body,
      source: 'extension-save',
    });
    response.status(200).json({
      success: true,
      message: 'Song saved successfully.',
      data: song,
    });
  } catch (error) {
    next(error);
  }
};

export const saveSongNow = async ({
  libraryId,
  userId,
  youtubeUrl,
  songInput = {},
  source = 'song-save',
}) => {
  if (typeof libraryId !== 'string' || !libraryId.trim()) {
    const error = new Error('Library ID is required.');
    error.statusCode = 400;
    throw error;
  }
  if (typeof youtubeUrl !== 'string' || !youtubeUrl.trim()) {
    const error = new Error('A YouTube URL is required.');
    error.statusCode = 400;
    throw error;
  }

  const library = await Library.findOne({ _id: libraryId, user: userId });
  if (!library) {
    const error = new Error('Library not found.');
    error.statusCode = 404;
    throw error;
  }
  console.info(`[${source}] Library verified`, { libraryId, userId });

  const youtubeVideoId = extractYouTubeVideoId(youtubeUrl);
  if (!youtubeVideoId) {
    const error = new Error('A supported YouTube URL is required.');
    error.statusCode = 400;
    throw error;
  }
  console.info(`[${source}] YouTube URL validated`, { youtubeVideoId });

  const existingSong = await Song.findOne({ user: userId, library: library._id, youtubeVideoId });
  if (existingSong?.audio?.status === 'ready' && existingSong.audio.url) {
    console.info(`[${source}] Existing ready song reused`, {
      songId: existingSong._id.toString(),
      libraryId,
      youtubeVideoId,
    });
    return existingSong;
  }
  const generatedAudio = await downloadMp3(youtubeUrl);
  const metadata = generatedAudio.metadata;
  console.info(`[${source}] YouTube metadata ready`, {
    youtubeVideoId,
    title: metadata.title,
    channelName: metadata.channelName,
    duration: metadata.duration,
  });
  console.info(`[${source}] MP3 generated and uploaded`, {
    youtubeVideoId,
    cloudinaryPublicId: generatedAudio.cloudinaryPublicId,
    size: generatedAudio.size,
  });

  const song = await Song.findOneAndUpdate(
    { user: userId, library: library._id, youtubeVideoId },
    {
      title: songInput.title || metadata.title || existingSong?.title || `YouTube video ${youtubeVideoId}`,
      youtubeUrl,
      youtubeVideoId,
      thumbnail: songInput.thumbnail || metadata.thumbnail || existingSong?.thumbnail,
      channelName: songInput.channelName || metadata.channelName || existingSong?.channelName,
      audio: {
        url: generatedAudio.url,
        publicId: generatedAudio.cloudinaryPublicId,
        status: 'ready',
        quality: generatedAudio.quality,
        size: generatedAudio.size,
        duration: generatedAudio.duration,
        provider: 'cloudinary',
      },
      user: userId,
      library: library._id,
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  console.info(`[${source}] Song saved`, {
    songId: song._id.toString(),
    libraryId,
    youtubeVideoId,
    audioStatus: song.audio?.status,
  });

  return song;
};

export const deleteSong = async (request, response, next) => {
  try {
    const songId = request.params.songId || request.body?.songId || request.query?.songId;
    const libraryId = request.params.libraryId || request.body?.libraryId || request.query?.libraryId;

    if (!songId) {
      const error = new Error('Song ID is required.');
      error.statusCode = 400;
      throw error;
    }

    if (!mongoose.Types.ObjectId.isValid(songId)) {
      const error = new Error('Invalid song ID format.');
      error.statusCode = 400;
      throw error;
    }

    const query = {
      _id: songId,
      user: request.user.id,
    };

    if (libraryId) {
      if (!mongoose.Types.ObjectId.isValid(libraryId)) {
        const error = new Error('Invalid library ID format.');
        error.statusCode = 400;
        throw error;
      }
      query.library = libraryId;
    }

    const song = await Song.findOneAndDelete(query);
    if (!song) {
      const error = new Error('Song not found or unauthorized.');
      error.statusCode = 404;
      throw error;
    }

    const publicId = song.audio?.publicId || extractCloudinaryPublicId(song.audio?.url);
    let cloudinaryDeleted = false;

    if (publicId) {
      try {
        await deleteMp3(publicId);
        cloudinaryDeleted = true;
        console.info('[song-delete] Cloudinary asset deleted', {
          songId: song._id.toString(),
          publicId,
        });
      } catch (cloudinaryError) {
        console.error('[song-delete] Failed to delete Cloudinary asset', {
          songId: song._id.toString(),
          publicId,
          error: cloudinaryError.message,
        });
      }
    }

    response.status(200).json({
      success: true,
      message: 'Song deleted successfully.',
      data: {
        songId: song._id,
        libraryId: song.library,
        title: song.title,
        cloudinaryDeleted,
      },
    });
  } catch (error) {
    next(error);
  }
};
