// plugins/convert/audiosticker.js
import { fileURLToPath } from 'url';
import { randomBytes } from 'node:crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import os from 'os';
import * as baileys from 'baileys';
import sharp from 'sharp';
import webpmux from 'node-webpmux';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);
const execFileAsync = promisify(execFile);
const { prepareWAMessageMedia, normalizeMessageContent, downloadMediaMessage } = baileys;
const { Image: WebpImage } = webpmux;

const savedAudio = new Map();
const albums = new Map();
const childToParent = new Map();
const hookedConns = new WeakSet();

const ALBUM_TTL = 6 * 60 * 60 * 1000;
const ALBUM_MAX = 200;
const SEND_DELAY = 1000;

let cachedFfmpegPath = null;

async function getFfmpegPath() {
  if (cachedFfmpegPath) return cachedFfmpegPath;

  for (const modName of ['ffmpeg-static', '@ffmpeg-installer/ffmpeg']) {
    try {
      const mod = await import(modName);
      const bin = mod?.default?.path || mod?.path || (typeof mod?.default === 'string' ? mod.default : null);
      if (bin && fs.existsSync(bin)) {
        cachedFfmpegPath = bin;
        return bin;
      }
    } catch {}
  }

  cachedFfmpegPath = 'ffmpeg';
  return cachedFfmpegPath;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = (prefix, ext) =>
  path.join(
    os.tmpdir(),
    `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`
  );

async function runFfmpeg(args) {
  const bin = await getFfmpegPath();
  try {
    await execFileAsync(bin, args, { maxBuffer: 67108864 });
  } catch (err) {
    if (err?.code === 'ENOENT' || /not found/i.test(String(err?.message || ''))) {
      throw new Error('ffmpeg not found. Install ffmpeg or add ffmpeg-static dependency.');
    }
    throw err;
  }
}

function rm(...files) {
  for (const f of files) {
    try {
      if (f && fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  }
}

async function setExif(webp, packname, author) {
  try {
    if (!packname && !author) return webp;
    const img = new WebpImage();
    await img.load(webp);
    const meta = {
      'sticker-pack-id': 'com.kamranmd.audiosticker.' + Date.now(),
      'sticker-pack-name': packname || 'KAMRAN-MD',
      'sticker-pack-publisher': author || 'Dr. Kamran',
      emojis: ['🎵'],
    };
    const head = Buffer.from([
      73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 65, 87, 7, 0, 0, 0, 0, 0, 22, 0, 0, 0,
    ]);
    const json = Buffer.from(JSON.stringify(meta), 'utf-8');
    const exif = Buffer.concat([head, json]);
    exif.writeUIntLE(json.length, 14, 4);
    img.exif = exif;
    return await img.save(null);
  } catch {
    return webp;
  }
}

async function extractAudio(videoBuffer) {
  const input = tmp('ast_audio_in', 'mp4');
  const output = tmp('ast_audio_out', 'ogg');
  try {
    fs.writeFileSync(input, videoBuffer);
    await runFfmpeg(['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-t', '30', '-vn', '-c:a', 'libopus', '-b:a', '48k', output]);
    return fs.readFileSync(output);
  } finally {
    rm(input, output);
  }
}

async function videoToWebp(buffer, mode = 'square') {
  const input = tmp('ast_in', 'mp4');
  fs.writeFileSync(input, buffer);
  const tiers = [
    { size: 512, fps: 10, quality: 50 },
    { size: 512, fps: 8, quality: 40 },
    { size: 448, fps: 8, quality: 35 },
    { size: 384, fps: 7, quality: 30 },
    { size: 320, fps: 6, quality: 25 },
  ];
  try {
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      const out = tmp(`ast_out_${i}`, 'webp');
      const vf =
        mode === 'full'
          ? `scale=${t.size}:${t.size}:force_original_aspect_ratio=decrease,pad=${t.size}:${t.size}:(ow-iw)/2:(oh-ih)/2:color=black@0,fps=${t.fps}`
          : `scale=${t.size}:${t.size}:force_original_aspect_ratio=increase,crop=${t.size}:${t.size},fps=${t.fps}`;
      try {
        await runFfmpeg([
          '-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-t', '30',
          '-vf', vf, '-an', '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(t.quality),
          '-compression_level', '6', '-pix_fmt', 'yuva420p', '-loop', '0', '-vsync', '0', out
        ]);
        if (!fs.existsSync(out)) throw new Error('Output WebP not found.');
        const data = fs.readFileSync(out);
        rm(out);
        if (data.length <= 512e3 || i === tiers.length - 1) return data;
      } catch (err) {
        rm(out);
        if (i === tiers.length - 1) throw err;
      }
    }
  } finally {
    rm(input);
  }
  throw new Error('Failed to generate animated WebP.');
}

async function imageToWebp(buffer, mode, ai, prem, packname, author) {
  let img = sharp(buffer);
  if (mode === 'full') {
    img = img.resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
  } else if (mode === 'circle') {
    const mask = Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><circle cx="256" cy="256" r="256" fill="white"/></svg>');
    img = img.resize(512, 512, { fit: 'cover' }).composite([{ input: mask, blend: 'dest-in' }]);
  } else {
    img = img.resize(512, 512, { fit: 'cover' });
  }

  const overlays = [];
  if (ai) {
    overlays.push({ input: Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect x="430" y="16" width="66" height="36" rx="8" fill="#ff3b30"/><text x="463" y="42" font-size="22" fill="white" font-family="sans-serif" text-anchor="middle" font-weight="bold">AI</text></svg>') });
  }
  if (prem) {
    overlays.push({ input: Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect x="16" y="16" width="118" height="36" rx="8" fill="#ffd700"/><text x="75" y="42" font-size="18" fill="black" font-family="sans-serif" text-anchor="middle" font-weight="bold">PREMIUM</text></svg>') });
  }
  if (overlays.length) img = img.composite(overlays);

  const webp = await img.ensureAlpha().webp({ quality: 80 }).toBuffer();
  return await setExif(webp, packname, author);
}

async function sendAudioSticker(chatJid, conn, audio, mimetype, sticker, isAvatar) {
  const up = { upload: conn.waUploadToServer, logger: conn.logger };
  const ptt = mimetype.includes('ogg') || mimetype.includes('opus');

  const [aud, stk] = await Promise.all([
    prepareWAMessageMedia({ audio, mimetype, ptt }, up),
    prepareWAMessageMedia({ sticker }, up),
  ]);
  if (isAvatar && stk.stickerMessage) stk.stickerMessage.isAvatar = true;

  const msg = stk;
  const Msg = msg.constructor;
  const original = {
    msg: Msg.encode,
    sticker: Msg.StickerMessage.encode,
    future: Msg.FutureProofMessage.encode,
  };

  const patches = [
    [Msg, 'audioStickerMessage', 1074, Msg.FutureProofMessage],
    [Msg.StickerMessage, 'audioMessage', 210, Msg.AudioMessage],
  ];

  try {
    for (const [cls, field, tag, inner] of patches) {
      const origEncode = cls.encode;
      cls.encode = function (e, w) {
        return e[field]
          ? inner.encode(e[field], origEncode(e, w).uint32(tag).fork()).ldelim()
          : origEncode(e, w);
      };
    }
    if (!msg.stickerMessage) throw new Error('Failed to prepare sticker media.');
    msg.stickerMessage.audioMessage = aud.audioMessage;

    await conn.relayMessage(
      chatJid,
      {
        __proto__: msg,
        audioStickerMessage: { message: msg },
        messageContextInfo: { messageSecret: randomBytes(32) },
      },
      {}
    );
  } finally {
    Msg.encode = original.msg;
    Msg.StickerMessage.encode = original.sticker;
    Msg.FutureProofMessage.encode = original.future;
  }
}

function unwrap(msg) {
  try {
    return normalizeMessageContent?.(msg?.message) || msg?.message || {};
  } catch {
    return msg?.message || {};
  }
}

function albumParentId(msg) {
  const c = unwrap(msg);
  const info = msg?.message?.messageContextInfo || c.messageContextInfo;
  const assoc = info?.messageAssociation;
  if (!assoc?.parentMessageKey?.id) return null;
  const t = assoc.associationType;
  return t === 1 || t === 'MEDIA_ALBUM' ? assoc.parentMessageKey.id : null;
}

function ensureAlbum(id, chat) {
  let entry = albums.get(id);
  if (!entry) {
    entry = { chat, items: [], ts: Date.now() };
    albums.set(id, entry);
  }
  return entry;
}

function pruneAlbums() {
  const now = Date.now();
  for (const [id, a] of albums) {
    if (now - a.ts > ALBUM_TTL) {
      for (const it of a.items) childToParent.delete(it.key?.id);
      albums.delete(id);
    }
  }
  while (albums.size > ALBUM_MAX) {
    const oldest = albums.keys().next().value;
    const a = albums.get(oldest);
    for (const it of a?.items || []) childToParent.delete(it.key?.id);
    albums.delete(oldest);
  }
}

function recordMessage(msg) {
  const id = msg?.key?.id;
  if (!id || !msg.message) return;
  const c = unwrap(msg);
  if (c.albumMessage) return void ensureAlbum(id, msg.key.remoteJid);
  if (!c.imageMessage && !c.videoMessage) return;
  const parent = albumParentId(msg);
  if (!parent) return;
  const entry = ensureAlbum(parent, msg.key.remoteJid);
  if (entry.items.some((x) => x.key?.id === id)) return;
  entry.items.push(msg);
  childToParent.set(id, parent);
  pruneAlbums();
}

function hookAlbum(conn) {
  if (!conn?.ev || hookedConns.has(conn)) return;
  hookedConns.add(conn);
  conn.ev.on('messages.upsert', ({ messages }) => {
    for (const msg of messages || []) {
      try { recordMessage(msg); } catch {}
    }
  });
}

async function fetchSocialVideo(url) {
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
  };
  const fetchVideoBuf = async (mediaUrl) => {
    const res = await fetch(mediaUrl, { headers, redirect: 'follow' });
    if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) throw new Error('Empty video file.');
    return buf;
  };

  if (/tiktok\.com/i.test(url)) {
    const res = await fetch('https://aji-coder.vercel.app/download', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
    const data = await res.json();
    if (!data?.status || !data.nowm) throw new Error('Failed to fetch TikTok video.');
    return fetchVideoBuf(data.nowm);
  }
  throw new Error('Unsupported social link.');
}

cmd({
  pattern: 'audiosticker',
  alias: ['asticker', 'astc'],
  desc: 'Create audio sticker from TikTok link, video, audio, image, or album',
  category: 'convert',
  react: '🎵',
  filename: __filename,
},
async (conn, mek, m, { from, text, reply }) => {
  try {
    hookAlbum(conn);
    const chatJid = from || m?.chat || mek?.key?.remoteJid;
    const sender = mek?.sender || mek?.key?.participant || m?.sender || chatJid;
    const rawText = String(text || '').trim();
    const socialUrl = rawText.match(/https?:\/\/[^\s]+/i)?.[0];

    const packname = 'KAMRAN-MD';
    const author = 'Dr. Kamran';

    if (socialUrl && /tiktok\.com/i.test(socialUrl)) {
      await conn.sendMessage(chatJid, { react: { text: '⏳', key: mek.key } }).catch(() => {});
      const vidBuf = await fetchSocialVideo(socialUrl);
      const audio = await extractAudio(vidBuf);
      const webp = await setExif(await videoToWebp(vidBuf, 'square'), packname, author);
      await sendAudioSticker(chatJid, conn, audio, 'audio/ogg; codecs=opus', webp, false);
      await conn.sendMessage(chatJid, { react: { text: '✅', key: mek.key } }).catch(() => {});
      return reply('✅ Audio Sticker created from TikTok link!');
    }

    const q = m?.quoted;
    if (!q) return reply('Reply to Voice Note / Audio / Video / Image with `.asticker` or pass a TikTok link.');

    const mime = q.mime || q.mimetype || '';
    const isAudio = /audio/i.test(mime) || q.message?.audioMessage;
    const isVideo = /video/i.test(mime) || q.message?.videoMessage;
    const isImage = /image|sticker|webp/i.test(mime) || q.message?.stickerMessage || q.message?.imageMessage;

    if (isVideo) {
      await conn.sendMessage(chatJid, { react: { text: '⏳', key: mek.key } }).catch(() => {});
      const buf = await q.download();
      const audio = await extractAudio(buf);
      const webp = await setExif(await videoToWebp(buf, 'square'), packname, author);
      await sendAudioSticker(chatJid, conn, audio, 'audio/ogg; codecs=opus', webp, false);
      await conn.sendMessage(chatJid, { react: { text: '✅', key: mek.key } }).catch(() => {});
      return reply('✅ Audio Sticker Video created!');
    }

    if (isAudio) {
      const buffer = await q.download();
      savedAudio.set(sender, { buffer, mimetype: q.message?.audioMessage?.mimetype || mime || 'audio/mp4' });
      return reply('✅ Audio saved! Now reply to a Sticker or Image with `.asticker`.');
    }

    if (isImage) {
      const stored = savedAudio.get(sender);
      if (!stored) return reply('❌ Save audio first by replying to Voice Note / Audio with `.asticker`.');
      await conn.sendMessage(chatJid, { react: { text: '⏳', key: mek.key } }).catch(() => {});
      const buf = await q.download();
      const webp = await imageToWebp(buf, 'square', false, false, packname, author);
      await sendAudioSticker(chatJid, conn, stored.buffer, stored.mimetype, webp, false);
      savedAudio.delete(sender);
      await conn.sendMessage(chatJid, { react: { text: '✅', key: mek.key } }).catch(() => {});
      return;
    }

    return reply('Unsupported media.');
  } catch (err) {
    console.error('[AUDIOSTICKER]', err);
    await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
    return reply(`❌ ${err?.message || err}`);
  }
});
