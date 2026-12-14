//---------------------------------------------------------------------------
//           KAMRAN-MD - YTMP3 & YTMP4 DOWNLOADER (XRINA)
//---------------------------------------------------------------------------

import axios from 'axios';
import { cmd } from '../command.js';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);

const MP4_API = 'https://apiii-xrina.my.id/download/ytmp4';
const MP3_API = 'https://apiii-xrina.my.id/download/ytmp3';

const axiosConfig = {
  timeout: 60000,
  headers: {
    'Accept': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  }
};

function cleanName(name = 'media') {
  return String(name)
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function pickUrlFromResponse(resData, isVideo) {
  const d = resData?.data;
  if (!d) return null;

  if (d.download_url && String(d.download_url).startsWith('http')) {
    return {
      url: d.download_url,
      title: d.title || 'YouTube Media',
      thumbnail: d.thumbnail || '',
      quality: d.quality || (isVideo ? 'MP4' : 'MP3'),
      size: d.size || ''
    };
  }

  const formats = Array.isArray(d.formats) ? d.formats : [];
  const matched = isVideo
    ? formats.find(f => f.url && String(f.kind || '').includes('video')) || formats.find(f => f.url)
    : formats.find(f => f.url && String(f.kind || '').includes('audio')) || formats.find(f => f.url);

  if (!matched) return null;

  return {
    url: matched.url,
    title: d.title || 'YouTube Media',
    thumbnail: d.thumbnail || '',
    quality: matched.label || d.quality || (isVideo ? 'MP4' : 'MP3'),
    size: matched.size || d.size || ''
  };
}

cmd({
  pattern: "ytmp477",
  alias: ["ytv", "video", "ytmp377", "yta77", "audio"],
  desc: "Download YouTube audio or video via Xrina API",
  category: "downloader",
  filename: __filename
},
async (conn, mek, m, { from, text, reply, command, socket, sock }) => {
  const client = socket || sock || conn;
  const chatId = from || m.chat;

  const url = text ? text.trim().split(/\s+/)[0] : '';
  if (!url || !/youtube\.com|youtu\.be/i.test(url)) {
    return reply(
      `❌ *YouTube URL dein!*\n\n` +
      `📌 *Video:* \`.ytmp4 https://youtu.be/xxxx\`\n` +
      `📌 *Audio:* \`.ytmp3 https://youtu.be/xxxx\``
    );
  }

  const isVideo = /^(ytmp4|ytv|video)$/i.test(command);
  const endpoint = isVideo ? MP4_API : MP3_API;

  try {
    await client.sendMessage(chatId, { react: { text: '⏳', key: mek.key } });
    await reply(isVideo ? '_⏳ Fetching video..._' : '_⏳ Fetching audio..._');

    const { data } = await axios.get(`${endpoint}?url=${encodeURIComponent(url)}`, axiosConfig);
    if (!data?.status || !data?.data) {
      throw new Error(data?.message || 'API se data nahi mila');
    }

    const picked = pickUrlFromResponse(data, isVideo);
    if (!picked?.url) {
      throw new Error('Download link nahi mila');
    }

    const safeTitle = cleanName(picked.title);

    if (isVideo) {
      await client.sendMessage(chatId, {
        video: { url: picked.url },
        mimetype: 'video/mp4',
        fileName: `${safeTitle}.mp4`,
        caption:
          `🎬 *${picked.title}*\n` +
          `📺 *Quality:* ${picked.quality}\n` +
          (picked.size ? `📦 *Size:* ${picked.size}\n` : '') +
          `\n> *© KAMRAN-MINI-BOT ッ*`
      }, { quoted: mek });
    } else {
      await client.sendMessage(chatId, {
        audio: { url: picked.url },
        mimetype: 'audio/mpeg',
        ptt: false,
        fileName: `${safeTitle}.mp3`
      }, { quoted: mek });
    }

    await client.sendMessage(chatId, { react: { text: '✅', key: mek.key } });
  } catch (err) {
    console.error('[XRINA YT]', err);
    try { await client.sendMessage(chatId, { react: { text: '❌', key: mek.key } }); } catch {}
    return reply(`❌ Error: ${err?.message || err}`);
  }
});
