export const MAX_YOUTUBE_DURATION_SECONDS = 40 * 60;

export async function fetchYouTubeMetadata(youtubeUrl) {
  const metadata = await getYouTubeMetadata(youtubeUrl);
  if (metadata.duration > MAX_YOUTUBE_DURATION_SECONDS) {
    throw serviceError('YouTube videos longer than 40 minutes cannot be downloaded.', 422);
  }
  return metadata;
}

export async function getYouTubeMetadata(youtubeUrl) {
  const videoId = extractYouTubeVideoId(youtubeUrl);
  if (!videoId) {
    throw serviceError('A supported YouTube URL is required.', 400);
  }

  let response;
  try {
    response = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw serviceError(`Unable to retrieve YouTube video metadata: ${error.message}`, 502);
  }

  if (!response.ok) {
    throw serviceError(`YouTube metadata request failed with HTTP ${response.status}.`, 502);
  }

  const html = await response.text();
  let videoDetails = parsePlayerResponse(html)?.videoDetails;
  let duration = Number(videoDetails?.lengthSeconds);

  if (!Number.isFinite(duration) || duration <= 0) {
    videoDetails = (await fetchPlayerMetadata(videoId, html))?.videoDetails;
    duration = Number(videoDetails?.lengthSeconds);
  }

  if (!Number.isFinite(duration) || duration <= 0) {
    throw serviceError('Unable to verify YouTube video duration; download denied.', 422);
  }

  const thumbnails = videoDetails.thumbnail?.thumbnails;
  return {
    videoId,
    title: typeof videoDetails.title === 'string' ? videoDetails.title.trim() : null,
    channelName: typeof videoDetails.author === 'string' ? videoDetails.author.trim() : null,
    thumbnail: thumbnails?.at(-1)?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    duration,
  };
}

async function fetchPlayerMetadata(videoId, html) {
  const apiKey = html.match(/INNERTUBE_API_KEY["']?\s*[:=]\s*["']([^"']+)/)?.[1];
  const clientVersion = html.match(/INNERTUBE_CLIENT_VERSION["']?\s*[:=]\s*["']([^"']+)/)?.[1];
  if (!apiKey || !clientVersion) return null;

  let response;
  try {
    response = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
          'X-YouTube-Client-Name': '1',
          'X-YouTube-Client-Version': clientVersion,
        },
        body: JSON.stringify({
          videoId,
          context: {
            client: {
              clientName: 'WEB',
              clientVersion,
              hl: 'en',
            },
          },
        }),
        signal: AbortSignal.timeout(10000),
      },
    );
  } catch (error) {
    throw serviceError(`Unable to retrieve YouTube player metadata: ${error.message}`, 502);
  }

  if (!response.ok) {
    throw serviceError(`YouTube player metadata request failed with HTTP ${response.status}.`, 502);
  }

  let playerResponse;
  try {
    playerResponse = await response.json();
  } catch (error) {
    throw serviceError(`Unable to read YouTube player metadata: ${error.message}`, 502);
  }
  return playerResponse;
}

export function extractYouTubeVideoId(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const input = value.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;

  try {
    const url = new URL(input);
    let videoId;
    if (url.hostname === 'youtu.be') {
      videoId = url.pathname.split('/').filter(Boolean)[0];
    } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
      if (url.pathname === '/watch') {
        videoId = url.searchParams.get('v');
      } else {
        const pathParts = url.pathname.split('/').filter(Boolean);
        if (['shorts', 'embed'].includes(pathParts[0])) videoId = pathParts[1];
      }
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(videoId || '') ? videoId : null;
  } catch {
    return null;
  }
}

function parsePlayerResponse(html) {
  const marker = /ytInitialPlayerResponse\s*=\s*/.exec(html);
  if (!marker) return null;

  const start = marker.index + marker[0].length;
  if (html[start] !== '{') return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const character = html[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
    } else if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function serviceError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
