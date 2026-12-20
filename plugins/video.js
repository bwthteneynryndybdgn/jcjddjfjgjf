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

function safeName(title = 'video') {
    return `${String(title).replace(/[/\\?%*:|"<>]/g, '').trim() || 'video'}.mp4`;
}

// Reusable Document Downloader for Drama & Cartoon
async function sendAsDocument(conn, mek, from, text, reply, modeLabel, searchSuffix) {
    const { url, query, quality } = parseArgs(text);
    if (!url && !query) {
        return reply(`Usage: .${modeLabel.toLowerCase()} <name or youtube-url> [720p|480p|1080p]`);
    }

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        let targetUrl = url;
        if (!targetUrl && query) {
            const searchQuery = query.toLowerCase().includes(searchSuffix) ? query : `${query} ${searchSuffix}`;
            const search = await yts(searchQuery);
            const first = search?.videos?.[0];
            if (!first?.url) {
                throw new Error(`No YouTube result found for that ${modeLabel.toLowerCase()}`);
            }
            targetUrl = first.url;
        }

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

        const title = data.title || query || modeLabel;
        const fileName = safeName(title);
        const caption =
            `*${title}*\n` +
            `Channel: ${data.channel || 'Unknown'}\n` +
            `Duration: ${data.durationLabel || data.duration || 'N/A'}\n` +
            `Quality: ${picked.label}`;

        const buf = await fetchBuffer(picked.url).catch(() => null);

        await conn.sendMessage(from, {
            document: buf || { url: picked.url },
            mimetype: 'video/mp4',
            fileName,
            caption
        }, { quoted: mek });

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ ${err?.message || err}`);
    }
}

// ==================== 1. ORIGINAL .ytdl2 ====================
cmd({
    pattern: "video",
    alias: ["ytv", "video2"],
    category: "downloader",
    react: "📥",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const { url, query, quality, type } = parseArgs(text);
    if (!url && !query) {
        return reply('Usage: .video <song/video name or youtube-url> [720p|480p|1080p|mp3]');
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

// ==================== 2. .drama (Document) ====================
cmd({
    pattern: "drama",
    alias: ["dramas", "pakdrama"],
    category: "downloader",
    react: "🎭",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    return sendAsDocument(conn, mek, from, text, reply, 'Drama', 'drama');
});

// ==================== 3. .cartoon (Document) ====================
cmd({
    pattern: "cartoon",
    alias: ["cartoons", "toon"],
    category: "downloader",
    react: "🧸",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    return sendAsDocument(conn, mek, from, text, reply, 'Cartoon', 'cartoon');
});
