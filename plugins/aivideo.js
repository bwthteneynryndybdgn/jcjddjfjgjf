// plugins/ytdl2.js
import { fileURLToPath } from 'url';
import axios from 'axios';
import yts from 'yt-search';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);
const API_BASE = 'https://api.omegatech.app/api/download/YouTube';

function parseArgs(input = '') {
    const parts = String(input || '').trim().split(/\s+/).filter(Boolean);
    const url = parts.find((p) => /^https?:\/\//i.test(p)) || '';
    const isAudio = parts.some((p) => /^(audio|mp3|m4a)$/i.test(p));
    const qualityToken = parts.find((p) => /^(144|240|360|480|720|1080)p?$/i.test(p)) || '';
    const quality = qualityToken ? qualityToken.replace(/p$/i, '') : '720';
    const type = isAudio ? 'audio' : 'video';

    const queryParts = parts.filter(
        (p) =>
            p !== url &&
            !/^(audio|mp3|m4a)$/i.test(p) &&
            p !== qualityToken
    );
    const query = queryParts.join(' ').trim();

    return { url, query, quality, type };
}

function pickVideoUrl(data, quality) {
    const formats = Array.isArray(data?.videoFormats) ? data.videoFormats : [];
    const exact = formats.find(
        (f) => String(f?.quality || f?.height || '') === String(quality) && typeof f?.downloadUrl === 'string' && f.downloadUrl
    );
    if (exact) return { url: exact.downloadUrl, label: exact.label || `${quality}p` };

    if (data?.video?.downloadUrl) {
        return { url: data.video.downloadUrl, label: data.video.label || '720p' };
    }

    const fallback = formats.find((f) => typeof f?.downloadUrl === 'string' && f.downloadUrl);
    if (fallback) return { url: fallback.downloadUrl, label: fallback.label || 'MP4' };

    return { url: null, label: null };
}

async function fetchBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const buf = Buffer.from(res.data);
    return buf.length > 0 ? buf : null;
}

async function fetchOmegaVideo(targetUrl, quality = '480') {
    const res = await axios.get(API_BASE, {
        params: {
            action: 'download',
            url: targetUrl,
            quality,
            type: 'video',
            bitrate: 128
        },
        timeout: 45000,
        headers: { 'Accept': 'application/json' }
    });

    const data = res?.data?.data;
    if (!res?.data?.success || !data) {
        throw new Error('Invalid API response');
    }

    const picked = pickVideoUrl(data, quality);
    if (!picked.url) throw new Error('Video downloadUrl not found');

    const buf = await fetchBuffer(picked.url).catch(() => null);
    return {
        data,
        picked,
        source: buf || { url: picked.url }
    };
}

async function sendPhotoThenDocument(conn, mek, from, query, label, minSeconds = 0, quality = '480') {
    const search = await yts(query);
    const videos = search?.videos || [];
    if (!videos.length) {
        throw new Error(`No ${label} result found for that search`);
    }

    const filtered = minSeconds > 0
        ? videos.filter((v) => (v.seconds || 0) >= minSeconds)
        : videos;
    const target = filtered[0] || videos[0];

    const title = target.title || `${label} Video`;
    const channel = target.author?.name || 'Unknown';
    const duration = target.timestamp || 'N/A';
    const views = target.views ? target.views.toLocaleString() : 'N/A';
    const thumbUrl = target.thumbnail || target.image || '';

    // 1. Pehle photo (thumbnail) + details card
    const infoCaption =
        `> *KAMRAN-MD ${label.toUpperCase()}* 📺\n\n` +
        `📌 *Title:* ${title}\n` +
        `👤 *Channel:* ${channel}\n` +
        `⏱️ *Duration:* ${duration}\n` +
        `👁️ *Views:* ${views}\n\n` +
        `_Document download ho raha hai, intezar karein..._`;

    let thumbBuf = null;
    if (thumbUrl) {
        thumbBuf = await fetchBuffer(thumbUrl).catch(() => null);
        try {
            await conn.sendMessage(
                from,
                { image: thumbBuf || { url: thumbUrl }, caption: infoCaption },
                { quoted: mek }
            );
        } catch (_) {
            await conn.sendMessage(from, { text: infoCaption }, { quoted: mek });
        }
    } else {
        await conn.sendMessage(from, { text: infoCaption }, { quoted: mek });
    }

    // 2. Uske baad Document format mein video
    const { data, picked, source } = await fetchOmegaVideo(target.url, quality);
    const finalTitle = data.title || title;
    const safeName = `${String(finalTitle).replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 80) || label}.mp4`;

    const docPayload = {
        document: source,
        mimetype: 'video/mp4',
        fileName: safeName,
        caption: `📥 *${finalTitle}* (${picked.label || `${quality}p`})`
    };

    if (thumbBuf) {
        docPayload.jpegThumbnail = thumbBuf.toString('base64');
    }

    await conn.sendMessage(from, docPayload, { quoted: mek });
}

// ==================== VIDEO COMMAND (UNCHANGED) ====================
cmd({
    pattern: "video",
    alias: ["video2", "video3"],
    category: "downloader",
    react: "📥",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const { url, query, quality, type } = parseArgs(text);
    if (!url && !query) {
        return reply('Usage: .ytdl2 <song/video name or youtube-url> [720p|480p|1080p|mp3]');
    }

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        let targetUrl = url;
        if (!targetUrl && query) {
            const search = await yts(query);
            const first = search?.videos?.[0];
            if (!first?.url) {
                throw new Error('No YouTube result found for that search');
            }
            targetUrl = first.url;
        }

        const res = await axios.get(API_BASE, {
            params: {
                action: 'download',
                url: targetUrl,
                quality,
                type,
                bitrate: 128
            },
            timeout: 45000,
            headers: { 'Accept': 'application/json' }
        });

        const data = res?.data?.data;
        if (!res?.data?.success || !data) {
            throw new Error('Invalid API response');
        }

        const caption =
            `*${data.title || 'YouTube Media'}*\n` +
            `Channel: ${data.channel || 'Unknown'}\n` +
            `Duration: ${data.durationLabel || data.duration || 'N/A'}`;

        if (type === 'audio') {
            const audioUrl = data?.audio?.mp3?.downloadUrl || data?.audio?.m4a?.downloadUrl;
            if (!audioUrl) throw new Error('Audio downloadUrl not found');

            const isM4a = !data?.audio?.mp3?.downloadUrl && Boolean(data?.audio?.m4a?.downloadUrl);
            const mime = isM4a ? 'audio/mp4' : 'audio/mpeg';
            const buf = await fetchBuffer(audioUrl).catch(() => null);

            await conn.sendMessage(from, {
                audio: buf || { url: audioUrl },
                mimetype: mime,
                ptt: false
            }, { quoted: mek });
        } else {
            const picked = pickVideoUrl(data, quality);
            if (!picked.url) throw new Error('Video downloadUrl not found');

            const buf = await fetchBuffer(picked.url).catch(() => null);

            await conn.sendMessage(from, {
                video: buf || { url: picked.url },
                mimetype: 'video/mp4',
                caption: `${caption}\nQuality: ${picked.label}`
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ ${err?.message || err}`);
    }
});

// ==================== DRAMA COMMAND (PHOTO -> DOCUMENT) ====================
cmd({
    pattern: "drama2",
    alias: ["pakdrama2", "dramas2"],
    category: "downloader2",
    react: "📺",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const query = String(text || '').trim();
    if (!query) return reply('Usage: .drama <drama name>');

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        await sendPhotoThenDocument(conn, mek, from, query, 'Drama', 1200, '480');
        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ ${err?.message || err}`);
    }
});

// ==================== CARTOON COMMAND (PHOTO -> DOCUMENT) ====================
cmd({
    pattern: "cartoon2",
    alias: ["cartoons2", "kids2"],
    category: "downloader",
    react: "🧸",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const query = String(text || '').trim();
    if (!query) return reply('Usage: .cartoon <cartoon name>');

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        await sendPhotoThenDocument(conn, mek, from, query, 'Cartoon', 600, '480');
        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ ${err?.message || err}`);
    }
});

// ==================== MOVIE COMMAND (PHOTO -> DOCUMENT) ====================
cmd({
    pattern: "movie3",
    alias: ["movies4", "film2"],
    category: "downloader",
    react: "🎬",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const query = String(text || '').trim();
    if (!query) return reply('Usage: .movie <movie name>');

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        await sendPhotoThenDocument(conn, mek, from, query, 'Movie', 0, '480');
        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ ${err?.message || err}`);
    }
});
