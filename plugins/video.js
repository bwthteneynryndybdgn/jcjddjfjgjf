import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';
import yts from 'yt-search';

const __filename = fileURLToPath(import.meta.url);

// Multiple audio downloader endpoints (agar aik 404/500 de toh agla try hoga)
const MP3_APIS = [
    (ytUrl) => `https://api.nexray.eu.cc/downloader/v1/ytmp3?url=${encodeURIComponent(ytUrl)}`,
    (ytUrl) => `https://apiii-xrina.my.id/download/ytmp3?url=${encodeURIComponent(ytUrl)}`,
    (q) => `https://api.azbry.com/api/download/ytplay?q=${encodeURIComponent(q)}`,
    (q) => `https://api.nexray.web.id/downloader/ytplay?q=${encodeURIComponent(q)}`
];

function extractAudioUrl(payload) {
    const d = payload?.result || payload?.data || payload;
    if (!d) return null;

    const candidates = [
        d.download,
        d.download_url,
        d.downloadUrl,
        d.url,
        d.link,
        d.mp3,
        d.audio,
        d.media?.url
    ];

    for (const item of candidates) {
        if (typeof item === 'string' && item.startsWith('http')) {
            return item;
        }
    }
    return null;
}

async function resolveAudioFromApis(ytUrl, query) {
    for (const buildEndpoint of MP3_APIS) {
        const arg = buildEndpoint.length > 0 && ytUrl ? ytUrl : query;
        const urlToHit = buildEndpoint(ytUrl || query, query);

        try {
            const { data } = await axios.get(urlToHit, {
                timeout: 60000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'application/json, text/plain, */*'
                }
            });

            const audioUrl = extractAudioUrl(data);
            if (audioUrl) {
                const info = data?.result || data?.data || {};
                return {
                    audioUrl,
                    title: info.title || null,
                    channel: info.channel || info.author || null,
                    duration: info.duration || info.timestamp || null,
                    thumbnail: info.thumbnail || null
                };
            }
        } catch (err) {
            console.log("[MP3 API SKIP]", urlToHit, "->", err.message);
        }
    }
    return null;
}

async function fetchAudioBuffer(audioUrl) {
    const res = await axios.get(audioUrl, {
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer': 'https://www.youtube.com/',
            'Accept': '*/*'
        }
    });

    const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
    const buf = Buffer.from(res.data);

    // Agar response HTML/JSON error page hai toh reject karein
    if (!buf || buf.length < 4096 || contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error("Invalid or empty audio stream returned by server.");
    }

    return buf;
}

cmd({
    pattern: "play675",
    alias: ["song", "audio", "ytplay"],
    use: '.play <song name>',
    desc: "Search song via yt-search and download MP3 with multi-API fallback",
    category: "downloader",
    react: "🎵",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) {
            return reply(`⚠️ *AUDIO SEARCH*\n\nUsage:\n• .play <song name>\nMisal ke tor par: .play Song pal`);
        }

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        // 1. yt-search se exact video & metadata nikalna
        let ytVideo = null;
        try {
            const searchRes = await yts(query);
            const videos = searchRes?.videos || [];
            if (videos.length > 0) {
                ytVideo = videos[0];
            }
        } catch (err) {
            console.log("[YTS PLAY ERROR]", err.message);
        }

        const ytUrl = ytVideo?.url || "";
        const title = ytVideo?.title || query;
        const channel = ytVideo?.author?.name || "YouTube";
        const duration = ytVideo?.timestamp || "N/A";
        const thumbnail = ytVideo?.thumbnail || ytVideo?.image || "";

        // 2. Pehle detail + thumbnail photo bhejna
        let infoText = `> *KAMRAN-MD AUDIO PLAYER* 🎵\n\n`;
        infoText += `📌 *Title:* ${title}\n`;
        infoText += `👤 *Channel:* ${channel}\n`;
        infoText += `⏱️ *Duration:* ${duration}\n\n`;
        infoText += `_Audio file download ho rahi hai, barae meharbani intezar karein..._`;

        if (thumbnail) {
            try {
                await conn.sendMessage(from, { image: { url: thumbnail }, caption: infoText }, { quoted: mek });
            } catch {
                await conn.sendMessage(from, { text: infoText }, { quoted: mek });
            }
        } else {
            await conn.sendMessage(from, { text: infoText }, { quoted: mek });
        }

        // 3. Multiple APIs se audio link le kar buffer download karna
        let audioBuffer = null;
        let finalTitle = title;

        for (let attempt = 0; attempt < MP3_APIS.length; attempt++) {
            const singleApi = [MP3_APIS[attempt]];
            let candidateUrl = null;

            for (const fn of singleApi) {
                const target = fn(ytUrl || query, query);
                try {
                    const { data } = await axios.get(target, {
                        timeout: 60000,
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                        }
                    });
                    candidateUrl = extractAudioUrl(data);
                    const info = data?.result || data?.data || {};
                    if (info?.title) finalTitle = info.title;
                } catch {}
            }

            if (!candidateUrl) continue;

            try {
                audioBuffer = await fetchAudioBuffer(candidateUrl);
                if (audioBuffer) break;
            } catch (err) {
                console.log("[AUDIO STREAM FAIL]", candidateUrl, "->", err.message);
            }
        }

        if (!audioBuffer) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply("❌ Audio download servers abhi 404/500 de rahe hain. Thori der baad try karein ya koi aur working MP3 API URL share karein.");
        }

        const safeFileName = `${String(finalTitle).replace(/[/\\?%*:|"<>]/g, '').trim()}.mp3`;

        // 4. Audio bhejna (fail ho toh MP3 document fallback)
        try {
            await conn.sendMessage(from, {
                audio: audioBuffer,
                mimetype: 'audio/mpeg',
                fileName: safeFileName,
                ptt: false
            }, { quoted: mek });
        } catch {
            await conn.sendMessage(from, {
                document: audioBuffer,
                mimetype: 'audio/mpeg',
                fileName: safeFileName,
                caption: `🎵 *${finalTitle}*`
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });

    } catch (e) {
        console.error("[PLAY COMMAND ERROR]", e);
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ Error: ${e.message}`);
    }
});
