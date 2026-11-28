import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';

/**
 * Fetch TikTok video metadata and download options via TikWM API.
 * @param {string} url
 */
export async function getTikTokInfo(url) {
  const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`;
  const res = await fetch(apiUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36',
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`TikTok API HTTP ${res.status}`);
  }

  const json = await res.json();
  if (json.code !== 0 || !json.data) {
    throw new Error(json.msg || 'Failed to fetch TikTok video');
  }

  const d = json.data;
  const formats = [];

  if (d.hdplay) {
    formats.push({
      id: 'hd',
      label: '🎬 کیفیت HD (بدون واترمارک)',
      type: 'video',
      url: d.hdplay,
      size: d.hd_size || 0,
    });
  }
  if (d.play) {
    formats.push({
      id: 'sd',
      label: '🎬 کیفیت معمولی (بدون واترمارک)',
      type: 'video',
      url: d.play,
      size: d.size || 0,
    });
  }
  if (d.music) {
    formats.push({
      id: 'audio',
      label: '🎵 فایل صوتی (MP3)',
      type: 'audio',
      url: d.music,
      size: 0,
    });
  }

  return {
    platform: 'tiktok',
    title: d.title || 'TikTok Video',
    author: d.author?.nickname || d.author?.unique_id || 'TikTok',
    duration: d.duration || 0,
    thumbnail: d.cover || d.origin_cover || null,
    formats,
  };
}

/**
 * Download a remote media URL to a temporary file.
 * @param {string} mediaUrl
 * @param {string} ext
 * @returns {Promise<{filePath: string, size: number}>}
 */
export async function downloadRemoteFile(mediaUrl, ext = 'mp4') {
  const res = await fetch(mediaUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36',
    },
  });
  if (!res.ok || !res.body) {
    throw new Error(`Download failed with HTTP ${res.status}`);
  }

  const tmpDir = path.join(os.tmpdir(), 'danloder-bot');
  fs.mkdirSync(tmpDir, { recursive: true });
  const filePath = path.join(tmpDir, `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`);
  const fileStream = fs.createWriteStream(filePath);
  await finished(Readable.fromWeb(res.body).pipe(fileStream));
  const stats = fs.statSync(filePath);
  return { filePath, size: stats.size };
}
