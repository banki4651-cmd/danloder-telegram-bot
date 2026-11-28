import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import { Bot, InlineKeyboard, InputFile, webhookCallback } from 'grammy';
import {
  extractUrl,
  detectPlatform,
  formatDuration,
  formatBytes,
  sanitizeFilename,
} from './utils/url.js';
import { saveSession, getSession } from './store/session.js';
import { searchYouTube, getYouTubeInfo, downloadYouTubeFormat } from './services/youtube.js';
import { getTikTokInfo, downloadRemoteFile } from './services/tiktok.js';
import { getInstagramInfo } from './services/instagram.js';

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  console.error('Error: BOT_TOKEN is missing in .env');
  process.exit(1);
}

const MAX_TELEGRAM_BYTES = 49 * 1024 * 1024; // 49 MB safe limit below Telegram's 50 MB cap
const bot = new Bot(BOT_TOKEN);

const PLATFORM_NAMES = {
  youtube: 'یوتیوب (YouTube)',
  instagram: 'اینستاگرام (Instagram)',
  tiktok: 'تیک‌تاک (TikTok)',
};

function buildWelcomeText(firstName) {
  return (
    `سلام ${firstName || 'دوست عزیز'}! 👋\n` +
    `به ربات **دانلودر هوشمند** خوش آمدید.\n\n` +
    `✨ **امکانات ربات:**\n` +
    `1️⃣ **دانلود با لینک:** لینک ویدیو از **یوتیوب**، **اینستاگرام** یا **تیک‌تاک** را بفرستید تا با کیفیت دلخواه دانلود کنید.\n` +
    `2️⃣ **جستجو با اسم ویدیو:** فقط اسم ویدیو یا آهنگ را بنویسید تا در یوتیوب جستجو کنم و برایتان دانلود کنم!\n\n` +
    `👇 همین الان یک لینک بفرستید یا اسم ویدیو را تایپ کنید:`
  );
}

function buildHelpText() {
  return (
    `📖 **راهنمای استفاده از ربات:**\n\n` +
    `🔹 **پلتفرم‌های پشتیبانی‌شده:**\n` +
    `• یوتیوب (ویدیو، شورتس، و جستجو با نام)\n` +
    `• اینستاگرام (ریلز و پست‌های ویدیویی عمومی)\n` +
    `• تیک‌تاک (دانلود بدون واترمارک HD/SD و صدا)\n\n` +
    `🔹 **روش کار:**\n` +
    `• لینک را مستقیم ارسال کنید و کیفیت مورد نظر را انتخاب کنید.\n` +
    `• یا نام ویدیو/آهنگ را بنویسید و از لیست نتایج انتخاب کنید.\n\n` +
    `⚠️ **نکته:** به دلیل محدودیت تلگرام، فایل‌های بالای ۵۰ مگابایت به صورت مستقیم قابل ارسال نیستند و می‌توانید کیفیت پایین‌تر را انتخاب کنید.`
  );
}

/**
 * Show quality options for a fetched media info object.
 */
async function sendQualityOptions(ctx, statusMsg, info) {
  if (!info.formats || info.formats.length === 0) {
    await ctx.api.editMessageText(
      ctx.chat.id,
      statusMsg.message_id,
      '❌ هیچ فرمت قابل دانلودی برای این ویدیو پیدا نشد.'
    );
    return;
  }

  const sessionId = saveSession({ info });
  const keyboard = new InlineKeyboard();

  info.formats.forEach((fmt, idx) => {
    const sizeText = fmt.size ? ` (${formatBytes(fmt.size)})` : '';
    keyboard.text(`${fmt.label}${sizeText}`, `dl:${sessionId}:${idx}`).row();
  });
  keyboard.text('❌ لغو', `cancel:${sessionId}`);

  const durationStr = info.duration ? `⏱ مدت: ${formatDuration(info.duration)}\n` : '';
  const caption =
    `🎬 **${info.title}**\n` +
    `👤 ${info.author}\n` +
    `🌐 پلتفرم: ${PLATFORM_NAMES[info.platform] || info.platform}\n` +
    durationStr +
    `\n👇 کیفیت مورد نظر را انتخاب کنید:`;

  await ctx.api.editMessageText(ctx.chat.id, statusMsg.message_id, caption, {
    parse_mode: 'Markdown',
    reply_markup: keyboard,
  });
}

/**
 * Handle a detected media URL.
 */
async function handleMediaUrl(ctx, url, platform) {
  const statusMsg = await ctx.reply(
    `⏳ در حال دریافت اطلاعات از ${PLATFORM_NAMES[platform]}...`
  );

  try {
    let info;
    if (platform === 'youtube') {
      info = await getYouTubeInfo(url);
    } else if (platform === 'tiktok') {
      info = await getTikTokInfo(url);
    } else if (platform === 'instagram') {
      info = await getInstagramInfo(url);
    }

    await sendQualityOptions(ctx, statusMsg, info);
  } catch (err) {
    console.error(`[${platform}] Error:`, err);
    await ctx.api.editMessageText(
      ctx.chat.id,
      statusMsg.message_id,
      `❌ خطا در دریافت اطلاعات:\n${err.message || 'لطفاً دوباره تلاش کنید.'}`
    );
  }
}

/**
 * Handle a text search query on YouTube.
 */
async function handleSearchQuery(ctx, query) {
  const statusMsg = await ctx.reply(`🔍 در حال جستجو برای: **${query}** ...`, {
    parse_mode: 'Markdown',
  });

  try {
    const results = await searchYouTube(query, 6);
    if (!results.length) {
      await ctx.api.editMessageText(
        ctx.chat.id,
        statusMsg.message_id,
        '😕 نتیجه‌ای پیدا نشد! لطفاً عبارت دیگری را امتحان کنید.'
      );
      return;
    }

    const sessionId = saveSession({ results });
    const keyboard = new InlineKeyboard();
    results.forEach((v, idx) => {
      const shortTitle = v.title.length > 42 ? `${v.title.slice(0, 39)}...` : v.title;
      keyboard.text(`🎬 ${shortTitle} (${v.timestamp})`, `pick:${sessionId}:${idx}`).row();
    });
    keyboard.text('❌ بستن', `cancel:${sessionId}`);

    await ctx.api.editMessageText(
      ctx.chat.id,
      statusMsg.message_id,
      `🔎 نتایج جستجو برای **${query}**:\nیکی از ویدیوها را انتخاب کنید:`,
      {
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      }
    );
  } catch (err) {
    console.error('[Search] Error:', err);
    await ctx.api.editMessageText(
      ctx.chat.id,
      statusMsg.message_id,
      '❌ خطا در جستجوی ویدیو. لطفاً چند لحظه دیگر دوباره تلاش کنید.'
    );
  }
}

// Commands
bot.command('start', async (ctx) => {
  const keyboard = new InlineKeyboard()
    .text('🔍 جستجوی ویدیو با نام', 'ui:search_hint')
    .row()
    .text('📖 راهنمای استفاده', 'ui:help');

  await ctx.reply(buildWelcomeText(ctx.from?.first_name), {
    parse_mode: 'Markdown',
    reply_markup: keyboard,
  });
});

bot.command('help', async (ctx) => {
  await ctx.reply(buildHelpText(), { parse_mode: 'Markdown' });
});

// Callback queries
bot.on('callback_query:data', async (ctx) => {
  const data = ctx.callbackQuery.data;

  if (data === 'ui:help') {
    await ctx.answerCallbackQuery();
    await ctx.reply(buildHelpText(), { parse_mode: 'Markdown' });
    return;
  }

  if (data === 'ui:search_hint') {
    await ctx.answerCallbackQuery();
    await ctx.reply('✍️ اسم ویدیو یا آهنگ مورد نظر را بنویسید و ارسال کنید:');
    return;
  }

  if (data.startsWith('cancel:')) {
    await ctx.answerCallbackQuery('لغو شد');
    await ctx.deleteMessage().catch(() => {});
    return;
  }

  if (data.startsWith('pick:')) {
    const [, sessionId, idxStr] = data.split(':');
    const session = getSession(sessionId);
    const video = session?.results?.[Number(idxStr)];

    if (!video) {
      await ctx.answerCallbackQuery({
        text: '⏳ این جستجو منقضی شده است. لطفاً دوباره جستجو کنید.',
        show_alert: true,
      });
      return;
    }

    await ctx.answerCallbackQuery('در حال دریافت کیفیت‌ها...');
    await ctx.editMessageText(`⏳ در حال دریافت کیفیت‌های ویدیو:\n**${video.title}**`, {
      parse_mode: 'Markdown',
    });

    try {
      const info = await getYouTubeInfo(video.url);
      await sendQualityOptions(ctx, ctx.callbackQuery.message, info);
    } catch (err) {
      console.error('[YouTube Pick] Error:', err);
      await ctx.editMessageText(`❌ خطا در دریافت اطلاعات ویدیو:\n${err.message || ''}`);
    }
    return;
  }

  if (data.startsWith('dl:')) {
    const [, sessionId, idxStr] = data.split(':');
    const session = getSession(sessionId);
    const info = session?.info;
    const format = info?.formats?.[Number(idxStr)];

    if (!info || !format) {
      await ctx.answerCallbackQuery({
        text: '⏳ لینک منقضی شده است. لطفاً دوباره ارسال کنید.',
        show_alert: true,
      });
      return;
    }

    if (format.size && format.size > MAX_TELEGRAM_BYTES) {
      await ctx.answerCallbackQuery();
      const directUrl = format.url || format.videoUrl || format.audioUrl;
      const kb = new InlineKeyboard();
      if (directUrl) {
        kb.url('🔗 دانلود مستقیم ویدیو (مرورگر)', directUrl).row();
      }
      if (info.platform === 'youtube' && format.type === 'video' && format.audioUrl) {
        kb.url('🎵 دانلود فایل صوتی جداگانه (M4A)', format.audioUrl).row();
      }

      const smallerFormats = (info.formats || [])
        .filter((f) => f.size && f.size <= MAX_TELEGRAM_BYTES)
        .map((f) => `${f.label} (${formatBytes(f.size)})`);

      const hint = smallerFormats.length
        ? `\n\n💡 برای دریافت مستقیم داخل تلگرام، یکی از کیفیت‌های زیر ۵۰ مگابایت را از پیام قبلی انتخاب کنید:\n• ${smallerFormats.join('\n• ')}`
        : '';

      await ctx.reply(
        `⚠️ حجم این کیفیت (${formatBytes(format.size)}) بیشتر از محدودیت ۵۰ مگابایتی ارسال ربات تلگرام است.${hint}`,
        { reply_markup: directUrl ? kb : undefined }
      );
      return;
    }

    await ctx.answerCallbackQuery('شروع دانلود...');
    const statusMsg = await ctx.reply(`⬇️ در حال دانلود (${format.label})... لطفاً صبر کنید.`);

    let tempFilePath = null;
    try {
      const caption = `🎬 ${info.title}\n🤖 @${ctx.me.username}`;

      if (info.platform === 'youtube') {
        const { filePath, size } = await downloadYouTubeFormat(
          info.videoId,
          format
        );
        tempFilePath = filePath;

        if (size > MAX_TELEGRAM_BYTES) {
          await ctx.api.editMessageText(
            ctx.chat.id,
            statusMsg.message_id,
            `⚠️ حجم فایل دانلودشده (${formatBytes(size)}) بیشتر از محدودیت ۵۰ مگابایتی تلگرام است. لطفاً کیفیت پایین‌تر انتخاب کنید.`
          );
          return;
        }

        await ctx.api.editMessageText(
          ctx.chat.id,
          statusMsg.message_id,
          '📤 در حال ارسال فایل به تلگرام...'
        );

        const safeName = `${sanitizeFilename(info.title)}.${format.type === 'audio' ? 'm4a' : 'mp4'}`;
        if (format.type === 'audio') {
          await ctx.replyWithAudio(new InputFile(filePath, safeName), {
            title: info.title,
            performer: info.author,
            caption,
          });
        } else {
          await ctx.replyWithVideo(new InputFile(filePath, safeName), {
            caption,
            supports_streaming: true,
          });
        }
      } else {
        // TikTok or Instagram: try sending by URL first, fallback to local download + upload
        let sent = false;
        try {
          if (format.type === 'audio') {
            await ctx.replyWithAudio(format.url, {
              title: info.title,
              performer: info.author,
              caption,
            });
          } else {
            await ctx.replyWithVideo(format.url, {
              caption,
              supports_streaming: true,
            });
          }
          sent = true;
        } catch {
          sent = false;
        }

        if (!sent) {
          const ext = format.type === 'audio' ? 'mp3' : 'mp4';
          const { filePath, size } = await downloadRemoteFile(format.url, ext);
          tempFilePath = filePath;

          if (size > MAX_TELEGRAM_BYTES) {
            await ctx.api.editMessageText(
              ctx.chat.id,
              statusMsg.message_id,
              `⚠️ حجم فایل (${formatBytes(size)}) بیشتر از محدودیت ۵۰ مگابایت است.\n🔗 [لینک دانلود مستقیم](${format.url})`,
              { parse_mode: 'Markdown' }
            );
            return;
          }

          await ctx.api.editMessageText(
            ctx.chat.id,
            statusMsg.message_id,
            '📤 در حال ارسال فایل به تلگرام...'
          );

          const safeName = `${sanitizeFilename(info.title)}.${ext}`;
          if (format.type === 'audio') {
            await ctx.replyWithAudio(new InputFile(filePath, safeName), {
              title: info.title,
              performer: info.author,
              caption,
            });
          } else {
            await ctx.replyWithVideo(new InputFile(filePath, safeName), {
              caption,
              supports_streaming: true,
            });
          }
        }
      }

      await ctx.api.deleteMessage(ctx.chat.id, statusMsg.message_id).catch(() => {});
    } catch (err) {
      console.error('[Download] Error:', err);
      await ctx.api.editMessageText(
        ctx.chat.id,
        statusMsg.message_id,
        `❌ خطا در دانلود یا ارسال فایل:\n${err.message || 'لطفاً دوباره تلاش کنید.'}`
      );
    } finally {
      if (tempFilePath && fs.existsSync(tempFilePath)) {
        fs.unlink(tempFilePath, () => {});
      }
    }
  }
});

// Text messages (links or video search queries)
bot.on('message:text', async (ctx) => {
  const text = ctx.message.text.trim();
  if (!text || text.startsWith('/')) return;

  const url = extractUrl(text);
  if (url) {
    const platform = detectPlatform(url);
    if (!platform) {
      await ctx.reply(
        '⚠️ این لینک پشتیبانی نمی‌شود.\nلطفاً لینک **یوتیوب**، **اینستاگرام** یا **تیک‌تاک** ارسال کنید، یا نام ویدیو را برای جستجو بنویسید.',
        { parse_mode: 'Markdown' }
      );
      return;
    }
    await handleMediaUrl(ctx, url, platform);
    return;
  }

  await handleSearchQuery(ctx, text);
});

bot.catch((err) => {
  console.error('Bot error:', err);
});

async function main() {
  await bot.api.setMyCommands([
    { command: 'start', description: 'شروع کار با ربات' },
    { command: 'help', description: 'راهنمای دانلود و جستجو' },
  ]);

  const webhookUrl = process.env.WEBHOOK_URL;
  const port = Number(process.env.PORT || 3000);

  if (webhookUrl) {
    await bot.api.setWebhook(webhookUrl);
    const handleUpdate = webhookCallback(bot, 'http');
    const server = http.createServer((req, res) => {
      if (req.method === 'POST') {
        return handleUpdate(req, res);
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('Danloder Bot is running.');
    });
    server.listen(port, () => {
      console.log(`Bot webhook server listening on port ${port}`);
    });
  } else {
    // Remove any old/broken webhook before starting long polling
    await bot.api.deleteWebhook({ drop_pending_updates: true });
    const me = await bot.api.getMe();
    console.log(`Bot @${me.username} started in long-polling mode.`);
    await bot.start();
  }
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
