import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import Library from '../models/library.model.js';
import Song from '../models/song.model.js';
import {
  extractYouTubeVideoId,
  getDataOfYt,
} from '../services/getdataOfyt.js';
import { downloadMp3 } from '../services/my.mp3download.reder.js';
import {
  createAudioPublicId,
  createSignedAudioUpload,
  deleteMp3,
  extractCloudinaryPublicId,
  getAudioResource,
} from '../services/cloudinary.service.js';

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
  const metadata = await getDataOfYt(youtubeUrl);
  console.info(`[${source}] YouTube metadata ready`, {
    youtubeVideoId,
    title: metadata.title,
    channelName: metadata.channelName,
  });

  const songTitle =
    songInput.title || metadata.title || existingSong?.title || `YouTube video ${youtubeVideoId}`;
  const generatedAudio = await downloadMp3(youtubeUrl, {
    cloudinaryTitle: songTitle,
  });
  console.info(`[${source}] MP3 generated and uploaded`, {
    youtubeVideoId,
    cloudinaryPublicId: generatedAudio.cloudinaryPublicId,
    size: generatedAudio.size,
  });

  const song = await Song.findOneAndUpdate(
    { user: userId, library: library._id, youtubeVideoId },
    {
      title: songTitle,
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

export const createSongAudioUpload = async (request, response, next) => {
  try {
    const { songId } = request.params;
    if (!mongoose.Types.ObjectId.isValid(songId)) {
      const error = new Error('Invalid song ID format.');
      error.statusCode = 400;
      throw error;
    }

    const song = await Song.findOne({ _id: songId, user: request.user.id });
    if (!song) {
      const error = new Error('Song not found or unauthorized.');
      error.statusCode = 404;
      throw error;
    }

    const publicId = createAudioPublicId(
      song.title,
      `${song._id}-trimmed-${randomUUID()}`,
    );
    response.status(200).json({
      success: true,
      data: createSignedAudioUpload(publicId, 'm4a'),
    });
  } catch (error) {
    next(error);
  }
};

export const replaceSongAudio = async (request, response, next) => {
  let uploadedPublicId;
  let audioCommitted = false;

  try {
    const { songId } = request.params;
    if (!mongoose.Types.ObjectId.isValid(songId)) {
      const error = new Error('Invalid song ID format.');
      error.statusCode = 400;
      throw error;
    }
    const song = await Song.findOne({ _id: songId, user: request.user.id });
    if (!song) {
      const error = new Error('Song not found or unauthorized.');
      error.statusCode = 404;
      throw error;
    }

    const publicId = request.body?.publicId;
    const publicIdPrefix = 'nightwrapup/mp3/';
    const legacyUploadPrefix = `${publicIdPrefix}${song._id}-trimmed-`;
    const uploadMarker = `-${song._id}-trimmed-`;
    const markerIndex = typeof publicId === 'string'
      ? publicId.lastIndexOf(uploadMarker)
      : -1;
    const uploadId = typeof publicId === 'string' && publicId.startsWith(legacyUploadPrefix)
      ? publicId.slice(legacyUploadPrefix.length)
      : typeof publicId === 'string' &&
        publicId.startsWith(publicIdPrefix) &&
        markerIndex > publicIdPrefix.length
        ? publicId.slice(markerIndex + uploadMarker.length)
        : '';
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(uploadId)) {
      const error = new Error('Invalid trimmed audio upload ID.');
      error.statusCode = 400;
      throw error;
    }

    const oldPublicId = song.audio?.publicId || extractCloudinaryPublicId(song.audio?.url);
    uploadedPublicId = publicId;
    let uploadedAudio;
    try {
      uploadedAudio = await getAudioResource(uploadedPublicId);
    } catch (error) {
      error.statusCode = error.http_code === 404 ? 400 : 502;
      error.message = error.http_code === 404
        ? 'The trimmed audio upload was not found in Cloudinary.'
        : 'Could not verify the trimmed audio in Cloudinary.';
      throw error;
    }
    if (
      uploadedAudio.public_id !== publicId ||
      uploadedAudio.resource_type !== 'video' ||
      uploadedAudio.format?.toLowerCase() !== 'm4a' ||
      !uploadedAudio.secure_url
    ) {
      const error = new Error('The Cloudinary upload is not a valid M4A audio file.');
      error.statusCode = 400;
      throw error;
    }

    const requestedDuration = Number(request.body?.duration);
    const duration = Number.isFinite(requestedDuration) && requestedDuration > 0
      ? requestedDuration
      : uploadedAudio.duration;

    song.audio = {
      url: uploadedAudio.secure_url,
      publicId: uploadedAudio.public_id,
      status: 'ready',
      quality: 'm4a',
      size: String(uploadedAudio.bytes),
      duration,
      provider: 'cloudinary',
    };
    await song.save();
    audioCommitted = true;

    if (oldPublicId && oldPublicId !== uploadedAudio.public_id) {
      try {
        await deleteMp3(oldPublicId);
      } catch (deleteError) {
        console.error('[song-audio-replace] Previous Cloudinary asset could not be deleted.', {
          songId: song._id.toString(),
          publicId: oldPublicId,
          error: deleteError.message,
        });
      }
    }

    response.status(200).json({
      success: true,
      message: 'Song audio replaced successfully.',
      data: song,
    });
  } catch (error) {
    if (uploadedPublicId && !audioCommitted) {
      try {
        await deleteMp3(uploadedPublicId);
      } catch (cleanupError) {
        console.error('[song-audio-replace] Failed to clean up the new Cloudinary asset.', {
          publicId: uploadedPublicId,
          error: cleanupError.message,
        });
      }
    }
    next(error);
  }
};
