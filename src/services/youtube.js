import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import ytSearch from 'yt-search';
import { Innertube, UniversalCache } from 'youtubei.js';

const execFileAsync = promisify(execFile);

let innertubePromise = null;

async function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      cache: new UniversalCache(false),
      generate_session_locally: true,
      retrieve_player: false,
    });
  }
  return innertubePromise;
}

/**
 * Download a URL to a local file path.
 */
async function downloadToFile(url, filePath) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)',
    },
  });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} while downloading YouTube stream`);
  }
  const fileStream = fs.createWriteStream(filePath);
  await finished(Readable.fromWeb(res.body).pipe(fileStream));
}

import { formatDuration } from '../utils/url.js';

/**
 * Search YouTube videos by name/query, with Piped API fallback.
 * @param {string} query
 * @param {number} limit
 */
export async function searchYouTube(query, limit = 6) {
  try {
    const res = await ytSearch(query);
    const videos = (res.videos || []).slice(0, limit);
    if (videos.length > 0) {
      return videos.map((v) => ({
        id: v.videoId,
        title: v.title,
        url: v.url,
        duration: v.seconds || 0,
        timestamp: v.timestamp || '0:00',
        author: v.author?.name || 'YouTube',
        thumbnail: v.thumbnail || null,
      }));
    }
  } catch {
    // Fall through to Piped API
  }

  const pipedUrl = `https://api.piped.private.coffee/search?q=${encodeURIComponent(query)}&filter=videos`;
  const pipedRes = await fetch(pipedUrl, { headers: { Accept: 'application/json' } });
  if (!pipedRes.ok) {
    throw new Error(`Search failed with HTTP ${pipedRes.status}`);
  }
  const data = await pipedRes.json();
  const items = (data.items || []).filter((item) => item.type === 'stream').slice(0, limit);
  return items.map((item) => {
    const videoId = item.url?.replace('/watch?v=', '') || '';
    const dur = Number(item.duration || 0);
    return {
      id: videoId,
      title: item.title || 'YouTube Video',
      url: `https://www.youtube.com/watch?v=${videoId}`,
      duration: dur,
      timestamp: formatDuration(dur),
      author: item.uploaderName || 'YouTube',
      thumbnail: item.thumbnail || null,
    };
  });
}

/**
 * Extract YouTube video ID from URL.
 * @param {string} url
 * @returns {string|null}
 */
export function extractYouTubeId(url) {
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1];
  }
  return null;
}

/**
 * Get YouTube video info and available formats using IOS Innertube client.
 * @param {string} url
 */
export async function getYouTubeInfo(url) {
  const videoId = extractYouTubeId(url);
  if (!videoId) {
    throw new Error('لینک یوتیوب معتبر نیست.');
  }

  const yt = await getInnertube();
  const info = await yt.getBasicInfo(videoId, 'IOS');
  const details = info.basic_info;

  const streaming = info.streaming_data;
  const adaptive = streaming?.adaptive_formats || [];

  // Pick best audio-only MP4/M4A stream (itag 140 preferred)
  const audioFormats = adaptive
    .filter((f) => f.has_audio && !f.has_video && f.url && f.mime_type?.includes('audio/mp4'))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  const bestAudio = audioFormats[0] || adaptive.find((f) => f.has_audio && !f.has_video && f.url);
  const audioSize = Number(bestAudio?.content_length || 0);

  const formats = [];
  const seenQualities = new Set();

  // Prefer H.264 (avc1) MP4 streams for maximum Telegram & mobile compatibility
  const videoFormats = adaptive
    .filter((f) => f.has_video && !f.has_audio && f.url && f.mime_type?.includes('video/mp4'))
    .sort((a, b) => {
      const aAvc = a.mime_type?.includes('avc1') ? 1 : 0;
      const bAvc = b.mime_type?.includes('avc1') ? 1 : 0;
      if (aAvc !== bAvc) return bAvc - aAvc;
      return (b.height || 0) - (a.height || 0);
    });

  for (const f of videoFormats) {
    const quality = f.quality_label || (f.height ? `${f.height}p` : null);
    if (!quality || seenQualities.has(quality)) continue;
    // Keep standard qualities (144p..1080p)
    if ((f.height || 0) > 1080) continue;
    seenQualities.add(quality);

    formats.push({
      id: `yt_${f.itag}`,
      itag: f.itag,
      label: `🎬 ویدیو ${quality}`,
      type: 'video',
      quality,
      height: f.height || 0,
      videoUrl: f.url,
      audioUrl: bestAudio?.url || null,
      size: Number(f.content_length || 0) + audioSize,
    });
  }

  // Sort video formats by resolution descending
  formats.sort((a, b) => b.height - a.height);

  if (bestAudio) {
    formats.push({
      id: `yt_${bestAudio.itag}`,
      itag: bestAudio.itag,
      label: '🎵 فقط صدا (M4A)',
      type: 'audio',
      quality: 'audio',
      audioUrl: bestAudio.url,
      size: audioSize,
    });
  }

  const thumbs = details.thumbnail || [];
  const thumbnail = thumbs.length ? thumbs[thumbs.length - 1].url : null;

  return {
    platform: 'youtube',
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: details.title || 'YouTube Video',
    author: details.author || 'YouTube',
    duration: details.duration || 0,
    thumbnail,
    formats,
  };
}

/**
 * Download and (if video) mux YouTube video + audio into an MP4 file.
 * @param {string} videoId
 * @param {object} format
 * @returns {Promise<{filePath: string, size: number}>}
 */
export async function downloadYouTubeFormat(videoId, format) {
  const tmpDir = path.join(os.tmpdir(), 'danloder-bot');
  fs.mkdirSync(tmpDir, { recursive: true });
  const stamp = `${videoId}_${format.itag}_${Date.now()}`;

  if (format.type === 'audio') {
    const audioPath = path.join(tmpDir, `${stamp}.m4a`);
    await downloadToFile(format.audioUrl, audioPath);
    const stats = fs.statSync(audioPath);
    return { filePath: audioPath, size: stats.size };
  }

  const videoPath = path.join(tmpDir, `${stamp}_v.mp4`);
  const audioPath = path.join(tmpDir, `${stamp}_a.m4a`);
  const outPath = path.join(tmpDir, `${stamp}.mp4`);

  try {
    await Promise.all([
      downloadToFile(format.videoUrl, videoPath),
      format.audioUrl ? downloadToFile(format.audioUrl, audioPath) : Promise.resolve(),
    ]);

    if (format.audioUrl && fs.existsSync(audioPath)) {
      try {
        await execFileAsync('ffmpeg', ['-version']);
        await execFileAsync('ffmpeg', [
          '-y',
          '-i',
          videoPath,
          '-i',
          audioPath,
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          outPath,
        ]);
        const stats = fs.statSync(outPath);
        return { filePath: outPath, size: stats.size };
      } catch {
        // ffmpeg not available on this host; fall back to video-only file
      }
    }

    fs.renameSync(videoPath, outPath);
    const stats = fs.statSync(outPath);
    return { filePath: outPath, size: stats.size };
  } finally {
    if (fs.existsSync(videoPath)) fs.unlink(videoPath, () => {});
    if (fs.existsSync(audioPath)) fs.unlink(audioPath, () => {});
  }
}
