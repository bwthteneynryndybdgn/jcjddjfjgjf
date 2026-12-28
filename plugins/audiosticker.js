// plugins/convert/audiosticker.js
import { fileURLToPath } from 'url';
import { randomBytes } from 'node:crypto';
import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import * as baileys from 'baileys';
import sharp from 'sharp';
import webpmux from 'node-webpmux';
import { cmd } from '../../command.js';

const __filename = fileURLToPath(import.meta.url);
const { prepareWAMessageMedia, normalizeMessageContent, downloadMediaMessage } = baileys;
const { Image } = webpmux;

const audioCache = new Map();
const albumCache = new Map();
const itemToAlbum = new Map();
const boundSockets = new WeakSet();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tmpFile = (prefix, ext) => path.join(os.tmpdir(), `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`);

function runCmd(command) {
    return new Promise((resolve, reject) => {
        exec(command, { maxBuffer: 67108864 }, (err, stdout, stderr) => {
            if (err) reject(new Error(stderr || err.message));
            else resolve(stdout);
        });
    });
}

function cleanup(...files) {
    for (const f of files) {
        try {
            if (f && fs.existsSync(f)) fs.unlinkSync(f);
        } catch {}
    }
}

function getBotJid(conn) {
    const raw = conn?.user?.id || '';
    if (!raw) return '';
    return raw.includes(':') ? `${raw.split(':')[0]}@s.whatsapp.net` : raw;
}

async function addStickerExif(webpBuffer, packname, author) {
    try {
        if (!packname && !author) return webpBuffer;
        const img = new Image();
        await img.load(webpBuffer);
        const exifJson = {
            'sticker-pack-id': 'com.kamranmd.audiosticker.' + Date.now(),
            'sticker-pack-name': packname || 'KAMRAN-MD',
            'sticker-pack-publisher': author || 'Dr. Kamran',
            emojis: ['🎵']
        };
        const header = Buffer.from([73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 65, 87, 7, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
        const jsonBuf = Buffer.from(JSON.stringify(exifJson), 'utf-8');
        const exif = Buffer.concat([header, jsonBuf]);
        exif.writeUIntLE(jsonBuf.length, 14, 4);
        img.exif = exif;
        return await img.save(null);
    } catch {
        return webpBuffer;
    }
}

async function mediaToOpus(buffer) {
    const input = tmpFile('ast_audio_in', 'mp4');
    const output = tmpFile('ast_audio_out', 'ogg');
    try {
        fs.writeFileSync(input, buffer);
        await runCmd(`ffmpeg -hide_banner -loglevel error -y -i "${input}" -t 60 -vn -c:a libopus -b:a 48k "${output}"`);
        return fs.readFileSync(output);
    } finally {
        cleanup(input, output);
    }
}

async function videoToWebp(buffer, cropMode = 'square', meta = {}) {
    const input = tmpFile('ast_in', 'mp4');
    fs.writeFileSync(input, buffer);
    try {
        let duration = 30;
        try {
            const out = await runCmd(`ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "${input}"`);
            const parsed = parseFloat(String(out).trim());
            if (Number.isFinite(parsed) && parsed > 0) duration = parsed;
        } catch {}
        meta.duration = duration;

        const tiers = Math.min(duration, 60) > 30
            ? [
                { size: 320, fps: 6, quality: 28, level: 4 },
                { size: 256, fps: 5, quality: 22, level: 4 },
                { size: 224, fps: 4, quality: 18, level: 4 },
                { size: 192, fps: 4, quality: 12, level: 4 }
            ]
            : [
                { size: 512, fps: 10, quality: 50, level: 6 },
                { size: 512, fps: 8, quality: 40, level: 6 },
                { size: 448, fps: 8, quality: 35, level: 6 },
                { size: 384, fps: 7, quality: 30, level: 6 },
                { size: 320, fps: 6, quality: 25, level: 6 }
            ];

        for (let i = 0; i < tiers.length; i++) {
            const t = tiers[i];
            const out = tmpFile(`ast_out_${i}`, 'webp');
            const vf = cropMode === 'full'
                ? `scale=${t.size}:${t.size}:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=${t.fps}`
                : `scale=${t.size}:${t.size}:force_original_aspect_ratio=increase,crop=${t.size}:${t.size},fps=${t.fps}`;
            try {
                await runCmd(`ffmpeg -hide_banner -loglevel error -y -i "${input}" -t 60 -vf "${vf}" -an -c:v libwebp -lossless 0 -q:v ${t.quality} -compression_level ${t.level} -pix_fmt yuva420p -loop 0 -vsync 0 "${out}"`);
                if (!fs.existsSync(out)) throw new Error('Output WebP not found.');
                const webpBuf = fs.readFileSync(out);
                cleanup(out);
                if (webpBuf.length <= 512000) return webpBuf;
                if (i === tiers.length - 1) {
                    if (webpBuf.length > 2000000) throw new Error(`WebP too large (${(webpBuf.length / 1e6).toFixed(1)}MB).`);
                    return webpBuf;
                }
            } catch (err) {
                cleanup(out);
                if (i === tiers.length - 1) throw err;
            }
        }
    } finally {
        cleanup(input);
    }
    throw new Error('Failed to create animated WebP.');
}

async function imageToStickerWebp(buffer, cropMode, aiBadge, premBadge, packname, author) {
    let img = sharp(buffer);
    if (cropMode === 'full') {
        img = img.resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
    } else if (cropMode === 'circle') {
        const circleMask = Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><circle cx="256" cy="256" r="256" fill="white"/></svg>');
        img = img.resize(512, 512, { fit: 'cover' }).composite([{ input: circleMask, blend: 'dest-in' }]);
    } else {
        img = img.resize(512, 512, { fit: 'cover' });
    }

    const overlays = [];
    if (aiBadge) {
        overlays.push({
            input: Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect x="430" y="16" width="66" height="36" rx="8" fill="#ff3b30"/><text x="463" y="42" font-size="22" fill="white" font-family="sans-serif" text-anchor="middle" font-weight="bold">AI</text></svg>')
        });
    }
    if (premBadge) {
        overlays.push({
            input: Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect x="16" y="16" width="118" height="36" rx="8" fill="#ffd700"/><text x="75" y="42" font-size="18" fill="black" font-family="sans-serif" text-anchor="middle" font-weight="bold">PREMIUM</text></svg>')
        });
    }
    if (overlays.length) img = img.composite(overlays);

    const webp = await img.ensureAlpha().webp({ quality: 80 }).toBuffer();
    return addStickerExif(webp, packname, author);
}

async function sendAudioSticker(chatJid, conn, audioBuffer, mime, stickerBuffer, isAvatar) {
    const uploadOpts = { upload: conn.waUploadToServer, logger: conn.logger };
    const isPtt = mime.includes('ogg') || mime.includes('opus');

    const [audioMedia, stickerMedia] = await Promise.all([
        prepareWAMessageMedia({ audio: audioBuffer, mimetype: mime, ptt: isPtt }, uploadOpts),
        prepareWAMessageMedia({ sticker: stickerBuffer }, uploadOpts)
    ]);

    if (isAvatar && stickerMedia.stickerMessage) {
        stickerMedia.stickerMessage.isAvatar = true;
    }

    const stickerMsg = stickerMedia;
    const MsgCtor = stickerMsg.constructor;
    const origEnc = {
        msg: MsgCtor.encode,
        sticker: MsgCtor.StickerMessage.encode,
        future: MsgCtor.FutureProofMessage.encode
    };

    const patches = [
        [MsgCtor, 'audioStickerMessage', 1074, MsgCtor.FutureProofMessage],
        [MsgCtor.StickerMessage, 'audioMessage', 210, MsgCtor.AudioMessage]
    ];

    try {
        for (const [target, field, tag, codec] of patches) {
            const orig = target.encode;
            target.encode = function (msg, writer) {
                return msg[field]
                    ? codec.encode(msg[field], orig(msg, writer).uint32(tag).fork()).ldelim()
                    : orig(msg, writer);
            };
        }
        if (!stickerMsg.stickerMessage) throw new Error('Failed to prepare sticker media.');
        stickerMsg.stickerMessage.audioMessage = audioMedia.audioMessage;

        await conn.relayMessage(chatJid, {
            __proto__: stickerMsg,
            audioStickerMessage: { message: stickerMsg },
            messageContextInfo: { messageSecret: randomBytes(32) }
        }, {});
    } finally {
        MsgCtor.encode = origEnc.msg;
        MsgCtor.StickerMessage.encode = origEnc.sticker;
        MsgCtor.FutureProofMessage.encode = origEnc.future;
    }
}

function normMsg(msg) {
    try {
        return normalizeMessageContent?.(msg?.message) || msg?.message || {};
    } catch {
        return msg?.message || {};
    }
}

function getAlbumParentId(msg) {
    const content = normMsg(msg);
    const assoc = (msg?.message?.messageContextInfo || content.messageContextInfo)?.messageAssociation;
    if (!assoc?.parentMessageKey?.id) return null;
    const t = assoc.associationType;
    return t === 1 || t === 'MEDIA_ALBUM' ? assoc.parentMessageKey.id : null;
}

function ensureAlbum(id, chat) {
    let entry = albumCache.get(id);
    if (!entry) {
        entry = { chat, items: [], ts: Date.now() };
        albumCache.set(id, entry);
    }
    return entry;
}

function recordAlbumItem(msg) {
    const id = msg?.key?.id;
    if (!id || !msg.message) return;
    const content = normMsg(msg);
    if (content.albumMessage) {
        ensureAlbum(id, msg.key.remoteJid);
        return;
    }
    if (!content.imageMessage && !content.videoMessage) return;
    const parentId = getAlbumParentId(msg);
    if (!parentId) return;
    const album = ensureAlbum(parentId, msg.key.remoteJid);
    if (!album.items.some((x) => x.key?.id === id)) {
        album.items.push(msg);
        itemToAlbum.set(id, parentId);
    }
}

function bindSocket(conn) {
    if (conn?.ev && !boundSockets.has(conn)) {
        boundSockets.add(conn);
        conn.ev.on('messages.upsert', ({ messages }) => {
            for (const msg of messages || []) {
                try { recordAlbumItem(msg); } catch {}
            }
        });
    }
}

async function fetchSocialVideo(url) {
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
    };
    const fetchVideoBuf = async (mediaUrl) => {
        const res = await fetch(mediaUrl, { headers, redirect: 'follow' });
        if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}).`);
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('video') && !ct.includes('octet-stream')) {
            throw new Error('Link did not return a video file.');
        }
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

    if (/facebook\.com|fb\.watch/i.test(url)) {
        const base = 'https://instatiktok.com/';
        const res = await fetch(base + 'api', {
            method: 'POST',
            headers: {
                ...headers,
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                Origin: base,
                Referer: base,
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: new URLSearchParams({ url, platform: 'facebook', siteurl: base })
        });
        const data = await res.json();
        const links = [...(data?.html || '').matchAll(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>/gi)].map((m) => m[1]);
        const target = links.at(-1);
        if (data?.status !== 'success' || !target) throw new Error('Failed to fetch Facebook video.');
        return fetchVideoBuf(target);
    }

    if (/instagram\.com/i.test(url)) {
        const pageRes = await fetch('https://indown.ai/en', { headers });
        const html = await pageRes.text();
        const kExp = html.match(/k_exp="([^"]+)"/)?.[1];
        const kToken = html.match(/k_token="([^"]+)"/)?.[1];
        if (!kExp || !kToken) throw new Error('Instagram downloader unavailable.');
        const res = await fetch('https://indown.ai/api/ajaxSearch', {
            method: 'POST',
            headers: {
                ...headers,
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                Origin: 'https://indown.ai',
                Referer: 'https://indown.ai/en',
                'X-Requested-With': 'XMLHttpRequest'
            },
            body: new URLSearchParams({ k_exp: kExp, k_token: kToken, q: url, t: 'media', lang: 'en', v: 'v2' })
        });
        const data = await res.json();
        const htmlData = data?.data || '';
        const dlUrl = [...htmlData.matchAll(/href=["']([^"']+)["']/gi)]
            .map((m) => m[1].replace(/&amp;/g, '&'))
            .find((u) => /snapcdn\.app\/get/i.test(u));
        if (data?.status !== 'ok' || !dlUrl) throw new Error('Failed to fetch Instagram video.');
        return fetchVideoBuf(dlUrl);
    }

    throw new Error('Unsupported social link.');
}

cmd({
    pattern: 'audiosticker',
    alias: ['asticker', 'astc'],
    desc: 'Create audio sticker from TikTok/FB/IG link, video, audio, image, or album',
    category: 'convert',
    react: '🎵',
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        bindSocket(conn);
        const sender = mek.sender || mek.key?.participant || from;
        const rawText = String(text || '').trim();
        const socialUrl = rawText.match(/https?:\/\/[^\s]+/i)?.[0];

        const packname = 'KAMRAN-MD';
        const author = 'Dr. Kamran';

        if (socialUrl && /(tiktok\.com|facebook\.com|fb\.watch|instagram\.com)/i.test(socialUrl)) {
            await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
            const vidBuf = await fetchSocialVideo(socialUrl);
            const meta = {};
            const opusBuf = await mediaToOpus(vidBuf);
            const webpBuf = await addStickerExif(await videoToWebp(vidBuf, 'square', meta), packname, author);
            await sendAudioSticker(from, conn, opusBuf, 'audio/ogg; codecs=opus', webpBuf, false);
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return reply('✅ Audio Sticker created from link!' + (meta.duration > 60.5 ? '\n(Trimmed to 60s)' : ''));
        }

        const quoted = m?.quoted;
        if (!quoted) {
            return reply('Reply to Voice Note / Audio / Video / Image with `.asticker` or pass a TikTok/FB/IG link.');
        }

        const mime = quoted.mime || quoted.mimetype || '';
        const isAudio = /audio/i.test(mime) || Boolean(quoted.message?.audioMessage || quoted.message?.documentMessage?.mimetype?.includes('audio'));
        const isVideo = /video/i.test(mime) || Boolean(quoted.message?.videoMessage);
        const isImageOrSticker = /image|sticker|webp/i.test(mime) || Boolean(quoted.message?.stickerMessage || quoted.message?.imageMessage);

        const isAvatar = rawText.includes('-avatar');
        const isAi = rawText.includes('-ai');
        const isPrem = rawText.includes('-prem');
        const isOne = rawText.includes('-one');
        const cropMode = rawText.includes('-full') ? 'full' : rawText.includes('-circle') ? 'circle' : 'square';

        const isAlbum = Boolean(quoted.message?.albumMessage || normMsg(quoted).albumMessage || /album/i.test(quoted.mtype || ''));
        if (!isOne && !isAudio && isAlbum) {
            const ids = [quoted.key?.id, quoted.id, quoted.stanzaId].filter(Boolean);
            const albumKey = ids.map((id) => (albumCache.has(id) ? id : itemToAlbum.get(id))).find(Boolean);
            const album = albumKey ? albumCache.get(albumKey) : null;
            if (!album?.items?.length) {
                return reply('Album not cached yet. Resend the album and reply again.');
            }

            const savedAudio = audioCache.get(sender);
            let done = 0;
            for (const item of album.items) {
                const content = normMsg(item);
                const itemIsVideo = Boolean(content.videoMessage);
                if (!itemIsVideo && !savedAudio) continue;
                const buf = await downloadMediaMessage({ ...item, message: content }, 'buffer', {}, {
                    logger: conn.logger,
                    reuploadRequest: conn.updateMediaMessage
                });
                if (itemIsVideo) {
                    const opusBuf = await mediaToOpus(buf);
                    const webpBuf = await addStickerExif(await videoToWebp(buf, cropMode, {}), packname, author);
                    await sendAudioSticker(from, conn, opusBuf, 'audio/ogg; codecs=opus', webpBuf, isAvatar);
                } else {
                    const webpBuf = await imageToStickerWebp(buf, cropMode, isAi, isPrem, packname, author);
                    await sendAudioSticker(from, conn, savedAudio.buffer, savedAudio.mimetype, webpBuf, isAvatar);
                }
                done++;
                await sleep(1000);
            }
            if (savedAudio) audioCache.delete(sender);
            return reply(`✅ Album finished: ${done}/${album.items.length}`);
        }

        if (isVideo) {
            await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
            const vidBuf = await quoted.download();
            const meta = {};
            const opusBuf = await mediaToOpus(vidBuf);
            const webpBuf = await addStickerExif(await videoToWebp(vidBuf, cropMode, meta), packname, author);
            await sendAudioSticker(from, conn, opusBuf, 'audio/ogg; codecs=opus', webpBuf, isAvatar);
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return reply('✅ Audio Sticker created!' + (meta.duration > 60.5 ? '\n(Trimmed to 60s)' : ''));
        }

        if (isAudio) {
            const audioBuf = await quoted.download();
            const audioMime = quoted.message?.audioMessage?.mimetype || quoted.mimetype || 'audio/mp4';
            audioCache.set(sender, { buffer: audioBuf, mimetype: audioMime });
            return reply('✅ Audio saved! Now reply to a Sticker or Image with `.asticker`.');
        }

        if (isImageOrSticker) {
            const saved = audioCache.get(sender);
            if (!saved) return reply('❌ Save audio first by replying to Voice Note / Audio with `.asticker`.');
            await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
            const imgBuf = await quoted.download();
            const webpBuf = !/webp/i.test(mime) || cropMode !== 'square' || isAi || isPrem
                ? await imageToStickerWebp(imgBuf, cropMode, isAi, isPrem, packname, author)
                : await addStickerExif(imgBuf, packname, author);
            await sendAudioSticker(from, conn, saved.buffer, saved.mimetype, webpBuf, isAvatar);
            audioCache.delete(sender);
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return;
        }

        return reply('Unsupported media.');
    } catch (err) {
        console.error('[AUDIOSTICKER]', err);
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
        return reply(`❌ ${err?.message || err}`);
    }
});
