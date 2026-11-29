import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadMp3 } from '../services/my.mp3download.reder.js';

const testingMp3Directory = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../testing/mp3',
);

export const createTestingMp3 = async (request, response, next) => {
  const youtubeUrl = request.body?.youtubeUrl || request.body?.url || request.query?.url;
  console.info('[testing-mp3] Download requested', {
    hasYoutubeUrl: Boolean(youtubeUrl),
    userId: request.user?.id,
  });

  try {
    const result = await downloadMp3(youtubeUrl, {
      localDirectory: testingMp3Directory,
    });
    const localDownloadUrl =
      `${request.protocol}://${request.get('host')}/testing/mp3/${encodeURIComponent(result.filename)}`;

    console.info('[testing-mp3] Download completed', {
      userId: request.user?.id,
      filename: result.filename,
      localDownloadUrl,
      cloudinaryPublicId: result.cloudinaryPublicId,
    });

    response.status(200).json({
      success: true,
      message: 'Testing MP3 downloaded and saved locally.',
      data: {
        filename: result.filename,
        title: result.title,
        size: result.size,
        localPath: result.localPath,
        localDownloadUrl,
        cloudinaryUrl: result.url,
        cloudinaryPublicId: result.cloudinaryPublicId,
      },
    });
  } catch (error) {
    console.error('[testing-mp3] Download failed', {
      userId: request.user?.id,
      message: error.message,
      requestId: error.requestId,
    });
    next(error);
  }
};
