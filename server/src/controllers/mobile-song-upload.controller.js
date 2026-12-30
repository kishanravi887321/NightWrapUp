import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import Library from '../models/library.model.js';
import Song from '../models/song.model.js';
import { getDataOfYt } from '../services/getdataOfyt.js';
import {
  createAudioPublicId,
  createSignedAudioUpload,
  getAudioResource,
} from '../services/cloudinary.service.js';

export const prepareMobileSongUpload = async (request, response, next) => {
  try {
    const { libraryId } = request.params;
    const youtubeUrl = request.body?.youtubeUrl;

    if (!mongoose.Types.ObjectId.isValid(libraryId)) {
      const error = new Error('Invalid library ID format.');
      error.statusCode = 400;
      throw error;
    }
    if (typeof youtubeUrl !== 'string' || !youtubeUrl.trim()) {
      const error = new Error('A YouTube URL is required.');
      error.statusCode = 400;
      throw error;
    }

    const library = await Library.findOne({ _id: libraryId, user: request.user.id });
    if (!library) {
      const error = new Error('Library not found.');
      error.statusCode = 404;
      throw error;
    }

    const metadata = await getDataOfYt(youtubeUrl);
    const songFilter = {
      user: request.user.id,
      library: library._id,
      youtubeVideoId: metadata.youtubeVideoId,
    };
    const existingSong = await Song.findOne(songFilter);

    if (existingSong?.audio?.status === 'ready' && existingSong.audio.url) {
      response.status(200).json({
        success: true,
        message: 'Song is already saved in this library.',
        data: {
          song: existingSong,
          alreadySaved: true,
        },
      });
      return;
    }

    const title = metadata.title || `YouTube video ${metadata.youtubeVideoId}`;
    const songId = existingSong?._id || new mongoose.Types.ObjectId();
    const pendingPublicId = createAudioPublicId(
      title,
      `${songId}-mobile-${randomUUID()}`,
    );
    const song = await Song.findOneAndUpdate(
      existingSong ? songFilter : { ...songFilter, _id: songId },
      {
        title,
        youtubeUrl: youtubeUrl.trim(),
        youtubeVideoId: metadata.youtubeVideoId,
        thumbnail: metadata.thumbnail,
        channelName: metadata.channelName,
        audio: {
          publicId: pendingPublicId,
          status: 'pending',
          quality: 'mp3',
          provider: 'cloudinary',
        },
        user: request.user.id,
        library: library._id,
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    const upload = createSignedAudioUpload(pendingPublicId);

    response.status(existingSong ? 200 : 201).json({
      success: true,
      message: 'Song metadata saved. Upload the MP3 to Cloudinary, then confirm the upload.',
      data: {
        songId: song._id,
        metadata: {
          youtubeVideoId: metadata.youtubeVideoId,
          title,
          channelName: metadata.channelName,
          thumbnail: metadata.thumbnail,
        },
        cloudinaryUpload: {
          ...upload,
          resourceType: 'video',
        },
        alreadySaved: false,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const completeMobileSongUpload = async (request, response, next) => {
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
    if (!song.audio?.publicId) {
      const error = new Error('No pending Cloudinary upload exists for this song.');
      error.statusCode = 409;
      throw error;
    }

    let uploadedAudio;
    try {
      uploadedAudio = await getAudioResource(song.audio.publicId);
    } catch (error) {
      error.statusCode = error.http_code === 404 ? 409 : 502;
      error.message = error.http_code === 404
        ? 'The MP3 has not been uploaded to Cloudinary yet.'
        : 'Could not verify the MP3 upload in Cloudinary.';
      throw error;
    }

    if (
      uploadedAudio.public_id !== song.audio.publicId ||
      uploadedAudio.resource_type !== 'video' ||
      uploadedAudio.format?.toLowerCase() !== 'mp3' ||
      !uploadedAudio.secure_url
    ) {
      const error = new Error('The Cloudinary upload is not a valid MP3 file.');
      error.statusCode = 400;
      throw error;
    }

    song.audio = {
      url: uploadedAudio.secure_url,
      publicId: uploadedAudio.public_id,
      status: 'ready',
      quality: 'mp3',
      size: uploadedAudio.bytes == null ? undefined : String(uploadedAudio.bytes),
      duration: uploadedAudio.duration,
      provider: 'cloudinary',
    };
    await song.save();

    response.status(200).json({
      success: true,
      message: 'MP3 upload verified and song saved successfully.',
      data: song,
    });
  } catch (error) {
    next(error);
  }
};
