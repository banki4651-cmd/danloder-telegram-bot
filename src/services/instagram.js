/**
 * Instagram video/reel/post extractor using multiple fallback strategies.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

/**
 * Extract Instagram shortcode from a post/reel/tv URL.
 * @param {string} url
 * @returns {string|null}
 */
function extractShortcode(url) {
  const match = url.match(/instagram\.com\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
  return match ? match[1] : null;
}

/**
 * Strategy 1: Instagram embed page scraping (works for most public reels/posts).
 */
async function fetchFromEmbed(shortcode) {
  const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
  const res = await fetch(embedUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) return null;
  const html = await res.text();

  // Look for video_url in embedded JSON or <video> tag
  const videoJsonMatch = html.match(/"video_url"\s*:\s*"([^"]+)"/);
  const videoSrcMatch = html.match(/<video[^>]+src="([^"]+)"/i);
  const rawVideoUrl = videoJsonMatch?.[1] || videoSrcMatch?.[1];

  if (!rawVideoUrl) return null;

  const videoUrl = rawVideoUrl
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');

  const titleMatch = html.match(/<div class="Caption">([\s\S]*?)<\/div>/i);
  const rawTitle = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, ' ').trim() : '';

  const thumbMatch = html.match(/class="EmbeddedMediaImage"[^>]+src="([^"]+)"/i);

  return {
    platform: 'instagram',
    title: rawTitle ? rawTitle.slice(0, 120) : 'Instagram Video',
    author: 'Instagram',
    duration: 0,
    thumbnail: thumbMatch?.[1]?.replace(/&amp;/g, '&') || null,
    formats: [
      {
        id: 'hd',
        label: '🎬 دانلود ویدیو (کیفیت اصلی)',
        type: 'video',
        url: videoUrl,
        size: 0,
      },
    ],
  };
}

/**
 * Strategy 2: Instagram GraphQL public endpoint fallback.
 */
async function fetchFromGraphQL(shortcode) {
  const variables = encodeURIComponent(JSON.stringify({ shortcode }));
  const url = `https://www.instagram.com/graphql/query/?query_hash=b3055c01b4b222b8a47dc12b090e4e64&variables=${variables}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
  });
  if (!res.ok) return null;
  const json = await res.json();
  const media = json?.data?.shortcode_media;
  if (!media) return null;

  const formats = [];
  if (media.video_url) {
    formats.push({
      id: 'hd',
      label: '🎬 دانلود ویدیو (کیفیت اصلی)',
      type: 'video',
      url: media.video_url,
      size: 0,
    });
  } else if (media.edge_sidecar_to_children?.edges?.length) {
    let idx = 1;
    for (const edge of media.edge_sidecar_to_children.edges) {
      if (edge.node?.video_url) {
        formats.push({
          id: `v${idx}`,
          label: `🎬 ویدیو ${idx} (کیفیت اصلی)`,
          type: 'video',
          url: edge.node.video_url,
          size: 0,
        });
        idx++;
      }
    }
  }

  if (!formats.length) return null;

  const caption = media.edge_media_to_caption?.edges?.[0]?.node?.text || 'Instagram Video';
  return {
    platform: 'instagram',
    title: caption.slice(0, 120),
    author: media.owner?.username || 'Instagram',
    duration: media.video_duration || 0,
    thumbnail: media.display_url || null,
    formats,
  };
}

/**
 * Get Instagram media info & download URLs.
 * @param {string} url
 */
export async function getInstagramInfo(url) {
  const shortcode = extractShortcode(url);
  if (!shortcode) {
    throw new Error('لینک اینستاگرام معتبر نیست. لطفاً لینک پست یا ریلز ارسال کنید.');
  }

  const fromEmbed = await fetchFromEmbed(shortcode).catch(() => null);
  if (fromEmbed) return fromEmbed;

  const fromGraph = await fetchFromGraphQL(shortcode).catch(() => null);
  if (fromGraph) return fromGraph;

  throw new Error('امکان دریافت این پست اینستاگرام وجود ندارد (ممکن است پیج خصوصی باشد یا محدودیت موقت رخ داده باشد).');
}
