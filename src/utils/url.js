/**
 * URL detection and formatting utilities.
 */

const URL_REGEX = /(https?:\/\/[^\s]+)/i;

/**
 * Extract the first HTTP(S) URL from text, or null if none.
 * @param {string} text
 * @returns {string|null}
 */
export function extractUrl(text) {
  if (!text) return null;
  const match = text.match(URL_REGEX);
  return match ? match[1].trim() : null;
}

/**
 * Detect supported platform from a URL.
 * @param {string} url
 * @returns {'youtube'|'instagram'|'tiktok'|null}
 */
export function detectPlatform(url) {
  if (!url) return null;
  const lower = url.toLowerCase();
  if (
    lower.includes('youtube.com/') ||
    lower.includes('youtu.be/') ||
    lower.includes('youtube.com/shorts/')
  ) {
    return 'youtube';
  }
  if (lower.includes('instagram.com/') || lower.includes('instagr.am/')) {
    return 'instagram';
  }
  if (lower.includes('tiktok.com/') || lower.includes('vm.tiktok.com/') || lower.includes('vt.tiktok.com/')) {
    return 'tiktok';
  }
  return null;
}

/**
 * Format duration in seconds to MM:SS or HH:MM:SS.
 * @param {number} seconds
 * @returns {string}
 */
export function formatDuration(seconds) {
  if (!seconds || Number.isNaN(seconds)) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

/**
 * Format byte count to human-readable MB/KB string.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!bytes || Number.isNaN(bytes)) return '';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Sanitize filename for temporary file storage.
 * @param {string} name
 * @returns {string}
 */
export function sanitizeFilename(name) {
  return (name || 'video')
    .replace(/[^\w\u0600-\u06FF.-]+/g, '_')
    .slice(0, 60);
}
