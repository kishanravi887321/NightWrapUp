import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadMp3 } from '../services/my.mp3download.reder.js';

const testingMp3Directory = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../testing/mp3',
);

const handleTestingMp3 = (uploadToCloudinary) => async (request, response, next) => {
  const youtubeUrl = request.body?.youtubeUrl || request.body?.url || request.query?.url;
  const routeName = uploadToCloudinary ? 'testing-mp3' : 'testing-mp3-no-cloudinary';
  console.info('[testing-mp3] Download requested', {
    hasYoutubeUrl: Boolean(youtubeUrl),
    userId: request.user?.id,
    uploadToCloudinary,
  });

  try {
    const result = await downloadMp3(youtubeUrl, {
      localDirectory: testingMp3Directory,
      uploadToCloudinary,
    });
    const localDownloadUrl =
      `${request.protocol}://${request.get('host')}/testing/mp3/${encodeURIComponent(result.filename)}`;

    console.info(`[${routeName}] Download completed`, {
      userId: request.user?.id,
      filename: result.filename,
      localDownloadUrl,
      uploadToCloudinary,
      cloudinaryPublicId: result.cloudinaryPublicId,
    });

    response.status(200).json({
      success: true,
      message: uploadToCloudinary
        ? 'Testing MP3 downloaded, uploaded to Cloudinary, and saved locally.'
        : 'Testing MP3 downloaded and saved locally without uploading to Cloudinary.',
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
    console.error(`[${routeName}] Download failed`, {
      userId: request.user?.id,
      message: error.message,
      requestId: error.requestId,
    });
    next(error);
  }
};

export const createTestingMp3 = handleTestingMp3(true);
export const createTestingMp3WithoutCloudinary = handleTestingMp3(false);
