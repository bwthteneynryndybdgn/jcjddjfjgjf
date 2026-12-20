import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { fileURLToPath } from 'url';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);

const BASE_URL = 'https://www.omdown.site';
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ZASS_UPLOAD_URL = 'https://cdn.zass.in/upload';
const FALLBACK_ACTION_ID = '708399a12b89c0c44316117a83426033874649eaec';
const NEXT_ROUTER_STATE_TREE = '%5B%22%22%2C%7B%22children%22%3A%5B%5B%22locale%22%2C%22id%22%2C%22d%22%2Cnull%5D%2C%7B%22children%22%3A%5B%22__PAGE__%22%2C%7B%7D%2Cnull%2Cnull%2C4096%5D%7D%2Cnull%2Cnull%2C4112%5D%7D%2Cnull%2Cnull%2C4112%5D';
const MAX_BYTES = 100 * 1024 * 1024;

const PLATFORM_RULES = [
  [/(?:^|\.)shortdrama\.tiktok\.com$/i, 'PineDrama'],
  [/(?:^|\.)tiktok\.com$/i, 'TikTok'],
  [/(?:^|\.)(?:douyin\.com|iesdouyin\.com)$/i, 'Douyin'],
  [/(?:^|\.)(?:kuaishou\.com|kwai\.com)$/i, 'Kuaishou'],
  [/(?:^|\.)(?:snackvideo\.com|sck\.io)$/i, 'SnackVideo'],
  [/(?:^|\.)(?:xiaohongshu\.com|rednote\.com|xhslink\.com)$/i, 'RedNote'],
  [/(?:^|\.)(?:youtu\.be|youtube\.com)$/i, 'YouTube'],
  [/(?:^|\.)(?:instagram\.com|instagr\.am|ig\.me)$/i, 'Instagram'],
  [/(?:^|\.)(?:twitter\.com|x\.com|t\.co)$/i, 'X'],
  [/(?:^|\.)(?:facebook\.com|fb\.watch|fb\.com)$/i, 'Facebook'],
  [/(?:^|\.)threads\.(?:net|com)$/i, 'Threads'],
  [/(?:^|\.)(?:bsky\.app|bsky\.social)$/i, 'Bluesky'],
  [/(?:^|\.)(?:reddit\.com|redd\.it)$/i, 'Reddit'],
  [/(?:^|\.)capcut\.com$/i, 'CapCut'],
  [/(?:^|\.)snapchat\.com$/i, 'Snapchat'],
  [/(?:^|\.)twitch\.tv$/i, 'Twitch'],
  [/(?:^|\.)(?:bilibili\.com|bilibili\.tv|b23\.tv|bili\.im)$/i, 'Bilibili'],
  [/(?:^|\.)(?:dailymotion\.com|dai\.ly)$/i, 'Dailymotion'],
  [/(?:^|\.)lahelu\.com$/i, 'Lahelu'],
  [/(?:^|\.)(?:spotify\.com|spoti\.fi)$/i, 'Spotify'],
  [/(?:^|\.)soundcloud\.com$/i, 'SoundCloud'],
  [/(?:^|\.)(?:music\.apple\.com|apple\.co)$/i, 'Apple Music'],
  [/(?:^|\.)(?:pinterest\.(?:com|co\.[a-z]{2}|[a-z]{2,3})|pin\.it)$/i, 'Pinterest'],
  [/(?:^|\.)deviantart\.com$/i, 'DeviantArt'],
  [/(?:^|\.)pixiv\.net$/i, 'Pixiv'],
  [/(?:^|\.)mangadex\.org$/i, 'MangaDex'],
  [/(?:^|\.)imgur\.com$/i, 'Imgur']
];

class OmDownloader {
  constructor(options = {}) {
    this.userAgent = options.userAgent || DEFAULT_USER_AGENT;
    this.cachedCookies = null;
    this.cachedActionId = null;
    this.cookieExpiresAt = 0;
  }

  detectPlatform(inputUrl) {
    try {
      const parsed = new URL(/^https?:\/\//i.test(inputUrl) ? inputUrl : `https://${inputUrl}`);
      for (const [pattern, name] of PLATFORM_RULES) {
        if (pattern.test(parsed.hostname)) return name;
      }
    } catch (_) {}
    return 'TikTok';
  }

  async initSession(forceRefresh = false) {
    if (!forceRefresh && this.cachedCookies && this.cachedActionId && Date.now() < this.cookieExpiresAt) {
      return { cookies: this.cachedCookies, actionId: this.cachedActionId };
    }

    const paths = ['/id', '/en', '/'];
    let res = null;
    let lastStatus = 0;

    for (const p of paths) {
      try {
        const candidate = await fetch(`${BASE_URL}${p}`, {
          redirect: 'follow',
          headers: {
            'User-Agent': this.userAgent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
            'Cache-Control': 'no-cache',
            'Pragma': 'no-cache',
            'Upgrade-Insecure-Requests': '1',
            'Sec-Fetch-Dest': 'document',
            'Sec-Fetch-Mode': 'navigate',
            'Sec-Fetch-Site': 'none',
            'Sec-Fetch-User': '?1'
          }
        });
        lastStatus = candidate.status;
        if (candidate.ok) {
          res = candidate;
          break;
        }
      } catch (_) {}
    }

    if (!res) {
      throw new Error(`Failed to initialize session from omdown.site (Status ${lastStatus || 403})`);
    }

    const setCookieHeaders = res.headers.getSetCookie
      ? res.headers.getSetCookie()
      : (res.headers.get('set-cookie') ? res.headers.get('set-cookie').split(',') : []);

    const cookieMap = new Map();
    for (const header of setCookieHeaders) {
      const match = String(header).match(/^\s*([a-zA-Z0-9_-]+)=([^;]+)/);
      if (match) {
        const key = match[1];
        const val = match[2];
        if (!['Path', 'Expires', 'Max-Age', 'Domain', 'SameSite'].includes(key)) {
          cookieMap.set(key, val);
        }
      }
    }

    this.cachedCookies = Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    this.cookieExpiresAt = Date.now() + 4 * 60 * 60 * 1000;

    const html = await res.text();
    let discoveredActionId = null;
    const scriptMatches = [...html.matchAll(/src=["'](\/_next\/static\/chunks\/[^"']+\.js)["']/g)];
    const scriptUrls = scriptMatches.map((m) => `${BASE_URL}${m[1]}`);

    for (const sUrl of scriptUrls) {
      try {
        const sRes = await fetch(sUrl, { headers: { 'User-Agent': this.userAgent } });
        if (!sRes.ok) continue;
        const js = await sRes.text();
        if (!js.includes('resolveMediaAction')) continue;
        const match =
          js.match(/createServerReference\)?\(["']([a-f0-9]{32,64})["'][^)]*["']resolveMediaAction["']/i) ||
          js.match(/["']([a-f0-9]{32,64})["'][^"']{0,60}resolveMediaAction/i);
        if (match) {
          discoveredActionId = match[1];
          break;
        }
      } catch (_) {}
    }

    this.cachedActionId = discoveredActionId || FALLBACK_ACTION_ID;
    return { cookies: this.cachedCookies, actionId: this.cachedActionId };
  }

  parseFlightStream(raw) {
    const chunks = new Map();
    let pos = 0;
    while (pos < raw.length) {
      while (pos < raw.length && (raw[pos] === '\r' || raw[pos] === '\n')) pos++;
      if (pos >= raw.length) break;
      const colonIdx = raw.indexOf(':', pos);
      if (colonIdx === -1) break;
      const id = raw.slice(pos, colonIdx);
      const nextChar = raw[colonIdx + 1];
      if (nextChar === 'T') {
        const commaIdx = raw.indexOf(',', colonIdx + 1);
        if (commaIdx !== -1) {
          const hexLen = raw.slice(colonIdx + 2, commaIdx);
          const len = parseInt(hexLen, 16);
          const textVal = raw.slice(commaIdx + 1, commaIdx + 1 + len);
          chunks.set(id, textVal);
          pos = commaIdx + 1 + len;
          continue;
        }
      }
      const nextNewline = raw.indexOf('\n', colonIdx + 1);
      const lineEnd = nextNewline !== -1 ? nextNewline : raw.length;
      const content = raw.slice(colonIdx + 1, lineEnd).trim();
      try {
        chunks.set(id, JSON.parse(content));
      } catch {
        chunks.set(id, content);
      }
      pos = lineEnd + 1;
    }
    return chunks;
  }

  resolveReferences(value, chunks) {
    if (value === '$undefined') return null;
    if (typeof value === 'string' && value.startsWith('$')) {
      const refId = value.slice(1);
      if (chunks.has(refId)) return this.resolveReferences(chunks.get(refId), chunks);
    }
    if (Array.isArray(value)) return value.map((v) => this.resolveReferences(v, chunks));
    if (value !== null && typeof value === 'object') {
      const resolved = {};
      for (const [k, v] of Object.entries(value)) resolved[k] = this.resolveReferences(v, chunks);
      return resolved;
    }
    return value;
  }

  async resolve(mediaUrl, options = {}) {
    if (!mediaUrl || typeof mediaUrl !== 'string') {
      throw new Error('mediaUrl must be a non-empty string');
    }
    const platform = options.platform || this.detectPlatform(mediaUrl);
    const locale = options.locale || 'id';
    const { cookies, actionId } = await this.initSession();
    const postBody = JSON.stringify([mediaUrl.trim(), platform, locale]);

    const res = await fetch(`${BASE_URL}/${locale}`, {
      method: 'POST',
      headers: {
        'User-Agent': this.userAgent,
        Accept: 'text/x-component',
        'Content-Type': 'text/plain;charset=UTF-8',
        'Next-Action': actionId,
        'Next-Router-State-Tree': NEXT_ROUTER_STATE_TREE,
        Origin: BASE_URL,
        Referer: `${BASE_URL}/${locale}`,
        Cookie: cookies,
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin'
      },
      body: postBody
    });

    if (!res.ok) throw new Error(`HTTP Error from omdown.site: ${res.status} ${res.statusText}`);

    const raw = await res.text();
    const chunks = this.parseFlightStream(raw);
    const mainPayload = chunks.get('1');
    if (!mainPayload) throw new Error('Invalid response structure: missing main data payload from omdown.');
    if (mainPayload.success === false) throw new Error(mainPayload.error || 'Server rejected media resolution.');

    const mediaData = this.resolveReferences(mainPayload.data, chunks);
    if (!mediaData) throw new Error('Media data empty mila omdown se.');

    const makeAbsolute = (url) => {
      if (!url || typeof url !== 'string') return url;
      if (url.startsWith('http://') || url.startsWith('https://')) return url;
      return `${BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
    };

    if (mediaData.thumbnailUrl) mediaData.thumbnailUrl = makeAbsolute(mediaData.thumbnailUrl);
    if (mediaData.authorAvatar) mediaData.authorAvatar = makeAbsolute(mediaData.authorAvatar);
    if (mediaData.previewUrl) mediaData.previewUrl = makeAbsolute(mediaData.previewUrl);
    if (mediaData.music?.playUrl) mediaData.music.playUrl = makeAbsolute(mediaData.music.playUrl);

    if (Array.isArray(mediaData.formats)) {
      mediaData.formats = mediaData.formats.map((fmt) => {
        let dl = fmt.downloadUrl;
        if (dl && dl !== 'all-playlist' && dl !== 'all-slides') {
          dl = makeAbsolute(dl);
          if (!dl.includes('download=1')) dl += (dl.includes('?') ? '&' : '?') + 'download=1';
        }
        const isDirect = typeof dl === 'string' && dl.startsWith('http');
        return { ...fmt, dl: isDirect ? dl : null, downloadUrl: dl };
      });
    }

    if (Array.isArray(mediaData.slides)) {
      mediaData.slides = mediaData.slides.map((slide) => ({
        ...slide,
        imageUrl: makeAbsolute(slide.imageUrl),
        thumbnailUrl: makeAbsolute(slide.thumbnailUrl),
        downloadUrl: makeAbsolute(slide.downloadUrl)
      }));
    }

    return {
      success: true,
      platform: mediaData.platform || platform,
      title: mediaData.title,
      author: mediaData.author,
      authorAvatar: mediaData.authorAvatar,
      durationLabel: mediaData.durationLabel,
      thumbnailUrl: mediaData.thumbnailUrl,
      previewUrl: mediaData.previewUrl,
      rawUrl: mediaData.rawUrl || mediaUrl,
      isCarousel: Boolean(mediaData.isCarousel),
      stats: mediaData.stats || null,
      music: mediaData.music || null,
      slides: mediaData.slides || null,
      formats: mediaData.formats || [],
      sessionCookies: this.cachedCookies
    };
  }

  async downloadToBuffer(downloadUrl, options = {}) {
    if (!downloadUrl) throw new Error('downloadUrl is required');
    if (!this.cachedCookies) await this.initSession();
    const cookies = options.cookies || this.cachedCookies;
    const res = await fetch(downloadUrl, {
      headers: {
        'User-Agent': this.userAgent,
        Referer: `${BASE_URL}/id`,
        Cookie: cookies,
        Accept: '*/*'
      }
    });
    if (!res.ok) {
      if (res.status === 403) throw new Error('403 Access forbidden — session cookie match nahi hui');
      throw new Error(`Download failed: HTTP ${res.status}`);
    }
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_BYTES) throw new Error('File size 100MB limit se zyada hai');
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length < 512) throw new Error('Buffer bohot chota ya corrupt hai');
    const head = buf.slice(0, 512).toString('utf8').toLowerCase();
    if (head.includes('<!doctype html') || head.includes('<html') || head.includes('<body')) {
      throw new Error('Server ne HTML page return kiya');
    }
    return buf;
  }
}

function omdownToAio(info) {
  const videos = [];
  const audios = [];
  const images = [];
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const slides = Array.isArray(info.slides) ? info.slides : [];

  for (const f of formats) {
    const url = f.dl || f.downloadUrl;
    if (!url || typeof url !== 'string' || !url.startsWith('http')) continue;
    const kind = String(f.kind || '').toLowerCase();
    const label = String(f.label || f.id || '').toLowerCase();
    if (kind === 'audio' || label.includes('mp3') || label.includes('audio')) {
      audios.push({ url, label: f.label || f.id, id: f.id });
    } else if (kind === 'image' || label.includes('image') || label.includes('jpg') || label.includes('png')) {
      images.push({ url, label: f.label || f.id, id: f.id });
    } else {
      videos.push({ url, label: f.label || f.id, id: f.id, quality: f.quality });
    }
  }

  for (const s of slides) {
    const u = s.downloadUrl || s.imageUrl || s.thumbnailUrl;
    if (u) images.push({ url: u });
  }

  if (info.music?.playUrl) {
    audios.push({ url: info.music.playUrl, label: 'music' });
  }

  return {
    title: info.title || 'Media',
    author: { name: info.author || info.platform || 'Unknown' },
    platform: info.platform || null,
    videos,
    audios,
    images,
    session: info.sessionCookies
      ? { cookie: info.sessionCookies, userAgent: DEFAULT_USER_AGENT }
      : null
  };
}

async function fallbackMediaResolve(targetUrl) {
  const endpoints = [
    `https://apiii-xrina.my.id/download/ytmp4?url=${encodeURIComponent(targetUrl)}`,
    `https://api.nexray.eu.cc/downloader/v1/ytmp4?url=${encodeURIComponent(targetUrl)}&resolusi=360`
  ];

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        headers: { 'User-Agent': DEFAULT_USER_AGENT, Accept: 'application/json' }
      });
      if (!res.ok) continue;
      const json = await res.json().catch(() => null);
      const d = json?.result || json?.data || json || {};
      const formats = Array.isArray(d.formats) ? d.formats : [];
      const bestFormatUrl = formats.find((f) => f?.url && !/audio-only/i.test(String(f.kind || '')))?.url;
      const videoUrl = d.download_url || d.downloadUrl || d.url || bestFormatUrl || null;
      if (videoUrl) {
        return {
          title: d.title || 'Media',
          author: { name: d.author || d.channel || 'YouTube' },
          platform: 'YouTube',
          videos: [{ url: videoUrl }],
          audios: [],
          images: [],
          session: null
        };
      }
    } catch (_) {}
  }
  return null;
}

const omClient = new OmDownloader();

cmd({
  pattern: 'aio',
  alias: ['alldl'],
  use: '.aio <url>',
  desc: 'Download media from TikTok, Instagram, Facebook, YouTube, X, Pinterest, CapCut, etc.',
  category: 'downloader',
  react: '📥',
  filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
  const targetUrl = String(text || '').trim();
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return reply(
      '📥 *KAMRAN-MD AIO DOWNLOADER*\n\n' +
      '*Usage:*\n• .aio <link>\n' +
      '*Example:*\n• .aio https://vt.tiktok.com/xxxx'
    );
  }

  try { await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }); } catch (_) {}

  let waitMsg = null;
  try {
    waitMsg = await conn.sendMessage(
      from,
      { text: '> *KAMRAN-MD AIO* 📥\n\n_Media link analyze ho raha hai, intezar karein..._' },
      { quoted: mek }
    );
  } catch (_) {}

  try {
    let data = null;
    try {
      const resolved = await omClient.resolve(targetUrl);
      data = omdownToAio(resolved);
    } catch (omErr) {
      data = await fallbackMediaResolve(targetUrl);
      if (!data) throw omErr;
    }

    const cookie = data.session?.cookie || null;
    const videoUrl = data.videos?.[0]?.url || null;
    const audioUrl = data.audios?.[0]?.url || null;
    const images = (data.images || []).map((i) => i?.url || i).filter(Boolean);

    if (!videoUrl && images.length === 0 && !audioUrl) {
      throw new Error('Is link se koyi media nahi mila.');
    }

    if (waitMsg?.key?.id) {
      try { await conn.sendMessage(from, { delete: waitMsg.key }); } catch (_) {}
    }

    const caption =
      `📥 *KAMRAN-MD AIO DOWNLOADER*\n\n` +
      `🌐 *Platform:* ${data.platform || '-'}\n` +
      `👤 *Author:* ${data.author?.name || 'Unknown'}\n` +
      `📝 *Title:* ${data.title || '-'}\n` +
      `✨ *Request:* ${m.pushName || 'User'}`;

    if (videoUrl) {
      try {
        const buf = await omClient.downloadToBuffer(videoUrl, { cookies: cookie });
        await conn.sendMessage(from, { video: buf, mimetype: 'video/mp4', caption }, { quoted: mek });
      } catch (_) {
        await conn.sendMessage(from, {
          video: { url: videoUrl },
          mimetype: 'video/mp4',
          caption
        }, { quoted: mek });
      }
    } else if (images.length > 0) {
      for (let i = 0; i < images.length; i++) {
        try {
          const buf = await omClient.downloadToBuffer(images[i], { cookies: cookie });
          await conn.sendMessage(from, {
            image: buf,
            caption: i === 0 ? `${caption}\n\n📸 1/${images.length}` : `📸 ${i + 1}/${images.length}`
          }, { quoted: i === 0 ? mek : undefined });
        } catch (_) {}
      }
    } else if (audioUrl) {
      const buf = await omClient.downloadToBuffer(audioUrl, { cookies: cookie });
      await conn.sendMessage(from, {
        audio: buf,
        mimetype: 'audio/mpeg',
        ptt: false,
        fileName: `aio_${Date.now()}.mp3`
      }, { quoted: mek });
    }

    try { await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }); } catch (_) {}
  } catch (err) {
    if (waitMsg?.key?.id) {
      try { await conn.sendMessage(from, { delete: waitMsg.key }); } catch (_) {}
    }
    try { await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }); } catch (_) {}
    return reply(`❌ *AIO FAILED*\n\n${err.message || err}`);
  }
});
