import { createWriteStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { uploadMp3 } from './cloudinary.service.js';
import { extractYouTubeVideoId, fetchYouTubeMetadata } from './youtubeMetadata.services.js';
import env from '../config/env.js';

const cutterKoEndpoint = env.cutterKoEndpoint;
// const cutterKoEndpoint = 'https://cutter-ko-a071.onrender.com/mp3';

export const downloadMp3 = async (youtubeUrl, options = {}) => {
  const videoId = extractYouTubeVideoId(youtubeUrl);
  if (!videoId) {
    const error = new Error('A supported YouTube URL or video ID is required.');
    error.statusCode = 400;
    throw error;
  }

  const metadata = await fetchYouTubeMetadata(youtubeUrl);
  console.info('[mp3-cutter-ko] Starting media preparation', { videoId });
  const downloadUrl = new URL(cutterKoEndpoint);
  const requestId = randomUUID();
  console.info('[mp3-cutter-ko] Request started', { requestId, videoId });
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'nightwrapup-mp3-'));
  let cloudinaryUploadCompleted = false;

  try {
    const { filename, size, targetPath } = await downloadFile(
      downloadUrl.href,
      temporaryDirectory,
      videoId,
      requestId,
      `https://www.youtube.com/watch?v=${videoId}`,
    );
    console.info('[mp3-cutter-ko] MP3 saved temporarily', {
      videoId,
      filename,
      targetPath,
      size,
    });

    const cloudinaryAsset = await uploadMp3(
      targetPath,
      `nightwrapup/mp3/${filename.replace(/\.mp3$/i, '')}`,
    );
    console.info('[mp3-cutter-ko] MP3 uploaded to Cloudinary', {
      videoId,
      filename,
      publicId: cloudinaryAsset.public_id,
      secureUrl: cloudinaryAsset.secure_url,
    });
    cloudinaryUploadCompleted = true;

    let localPath;
    if (options.localDirectory) {
      await mkdir(options.localDirectory, { recursive: true });
      localPath = join(options.localDirectory, filename);
      await copyFile(targetPath, localPath);
      console.info('[mp3-cutter-ko] MP3 copied to local testing folder', {
        requestId,
        videoId,
        filename,
        localPath,
      });
    }

    return {
      filename,
      title: metadata.title || filename.replace(/\.mp3$/i, ''),
      quality: 'mp3',
      size,
      duration: metadata.duration,
      metadata,
      url: cloudinaryAsset.secure_url,
      cloudinaryPublicId: cloudinaryAsset.public_id,
      localPath,
    };
  } finally {
    try {
      await rm(temporaryDirectory, { recursive: true, force: true });
      console.info('[mp3-cutter-ko] Temporary MP3 removed', {
        videoId,
        cloudinaryUploadCompleted,
      });
    } catch (error) {
      console.warn('[mp3-cutter-ko] Temporary MP3 cleanup failed', {
        videoId,
        cloudinaryUploadCompleted,
        message: error.message,
      });
    }
  }
};

async function downloadFile(url, targetDirectory, videoId, requestId, youtubeUrl) {
  const startedAt = Date.now();
  if (!env.cutterKoApiKey) {
    throw serviceError(
      'CutterKo API key is not configured.',
      500,
      requestId,
    );
  }

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-nightwrap-request-id': requestId,
      },
      body: JSON.stringify({
        url: youtubeUrl,
        api_key: env.cutterKoApiKey,
      }),
      signal: AbortSignal.timeout(300000),
    });
  } catch (error) {
    console.error('[mp3-cutter-ko] Request failed before response', {
      requestId,
      videoId,
      elapsedMs: Date.now() - startedAt,
      errorName: error.name,
      message: error.message,
    });
    throw serviceError(`CutterKo request failed: ${error.message}`, 502, requestId);
  }

  console.info('[mp3-cutter-ko] Response received', {
    requestId,
    status: response.status,
    elapsedMs: Date.now() - startedAt,
    contentType: response.headers.get('content-type'),
    contentDisposition: response.headers.get('content-disposition'),
  });
  if (!response.ok || !response.body) {
    const responseText = await response.text().catch(() => '');
    let message = `CutterKo returned HTTP ${response.status}.`;
    try {
      const errorBody = JSON.parse(responseText);
      if (typeof errorBody.error === 'string' && errorBody.error.trim()) {
        message = errorBody.error.trim();
      }
    } catch {
      if (responseText.trim()) message = responseText.trim().slice(0, 1000);
    }
    console.error('[mp3-cutter-ko] Upstream error response', {
      requestId,
      videoId,
      status: response.status,
      elapsedMs: Date.now() - startedAt,
      body: responseText.slice(0, 2000),
    });
    throw serviceError(
      message,
      response.status >= 400 && response.status < 500 ? 422 : 502,
      requestId,
    );
  }

  const filename = getResponseFilename(response.headers.get('content-disposition'), videoId);
  const targetPath = join(targetDirectory, filename);
  const temporaryPath = `${targetPath}.part`;
  console.info('[mp3-cutter-ko] Saving MP3', { filename, targetPath });
  await pipeline(
    response.body,
    createWriteStream(temporaryPath),
  );
  await rename(temporaryPath, targetPath);
  return {
    filename,
    size: Number(response.headers.get('content-length')) || undefined,
    targetPath,
  };
}

function getResponseFilename(contentDisposition, videoId) {
  const encodedMatch = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i);
  const plainMatch = contentDisposition?.match(/filename="?([^";]+)"?/i);
  let filename = encodedMatch?.[1] || plainMatch?.[1];

  if (filename) {
    try {
      filename = decodeURIComponent(filename);
    } catch {
      filename = null;
    }
  }

  return `${sanitizeFilename(filename?.replace(/\.mp3$/i, '') || videoId)}.mp3`;
}

function sanitizeFilename(value) {
  return basename(value)
    .replace(/[<>:"/\\|?*#%&\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100) || 'audio';
}

function serviceError(message, statusCode, requestId) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (requestId) error.requestId = requestId;
  return error;
}
