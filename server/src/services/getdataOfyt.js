export const getDataOfYt = async (youtubeUrl) => {
  const youtubeVideoId = extractYouTubeVideoId(youtubeUrl);
  if (!youtubeVideoId) {
    const error = new Error('A supported YouTube URL is required.');
    error.statusCode = 400;
    throw error;
  }

  const fallback = {
    youtubeVideoId,
    title: null,
    channelName: null,
    thumbnail: `https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`,
  };

  try {
    const metadataUrl = new URL('https://www.youtube.com/oembed');
    metadataUrl.searchParams.set('url', youtubeUrl.trim());
    metadataUrl.searchParams.set('format', 'json');

    const response = await fetch(metadataUrl, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.warn('YouTube metadata request failed; using fallback metadata.', {
        youtubeVideoId,
        status: response.status,
      });
      return fallback;
    }

    const data = await response.json();
    return {
      youtubeVideoId,
      title: typeof data.title === 'string' ? data.title.trim() : fallback.title,
      channelName: typeof data.author_name === 'string'
        ? data.author_name.trim()
        : fallback.channelName,
      thumbnail: typeof data.thumbnail_url === 'string'
        ? data.thumbnail_url
        : fallback.thumbnail,
    };
  } catch (error) {
    console.warn('Unable to fetch YouTube metadata; using fallback metadata.', {
      youtubeVideoId,
      message: error.message,
    });
    return fallback;
  }
};

export function extractYouTubeVideoId(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const input = value.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;

  try {
    const url = new URL(input);
    if (url.hostname === 'youtu.be') {
      return url.pathname.split('/').filter(Boolean)[0] || null;
    }
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      return null;
    }
    if (url.pathname === '/watch') return url.searchParams.get('v');
    const pathParts = url.pathname.split('/').filter(Boolean);
    if (pathParts[0] === 'shorts' || pathParts[0] === 'embed') return pathParts[1] || null;
    return null;
  } catch {
    return null;
  }
}
