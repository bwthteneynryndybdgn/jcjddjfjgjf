import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);

const AUDIO_APIS = [
    (q) => `https://api.azbry.com/api/download/ytplay?q=${encodeURIComponent(q)}`,
    (q) => `https://api.nexray.web.id/downloader/ytplay?q=${encodeURIComponent(q)}`
];

async function fetchPlayMetaAndUrl(query) {
    for (const buildUrl of AUDIO_APIS) {
        try {
            const endpoint = buildUrl(query);
            const { data } = await axios.get(endpoint, {
                timeout: 60000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'application/json, text/plain, */*'
                }
            });

            const resData = data?.result || data?.data || data;
            const downloadUrl = resData?.download || resData?.download_url || resData?.url;

            if (downloadUrl && typeof downloadUrl === 'string' && downloadUrl.startsWith('http')) {
                return {
                    downloadUrl,
                    title: resData?.title || query,
                    channel: resData?.channel || resData?.author || "Unknown",
                    duration: resData?.duration || "N/A",
                    thumbnail: resData?.thumbnail || ""
                };
            }
        } catch (err) {
            console.log("[PLAY API FALLBACK]", err.message);
        }
    }
    return null;
}

async function downloadAudioBuffer(downloadUrl) {
    const headerVariants = [
        {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer': 'https://www.youtube.com/',
            'Accept': '*/*'
        },
        {
            'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Infinix X6835) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
            'Accept': '*/*'
        }
    ];

    for (const headers of headerVariants) {
        try {
            const res = await axios.get(downloadUrl, {
                responseType: 'arraybuffer',
                timeout: 120000,
                maxContentLength: Infinity,
                maxBodyLength: Infinity,
                headers
            });
            const buf = Buffer.from(res.data);
            if (buf && buf.length >= 2048) {
                return buf;
            }
        } catch (err) {
            console.log("[AUDIO BUFFER RETRY]", err.message);
        }
    }
    throw new Error("Audio file download nahi ho saki (404/500 ya server block).");
}

cmd({
    pattern: "play675",
    alias: ["song", "audio", "ytplay"],
    use: '.play <song name>',
    desc: "Search and download audio/song with multi-API fallback",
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

        let meta = await fetchPlayMetaAndUrl(query);
        if (!meta?.downloadUrl) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply("❌ Is gaane ka download link nahi mila.");
        }

        // 1. Pehle song ki details aur thumbnail photo bhejna
        let infoText = `> *KAMRAN-MD AUDIO PLAYER* 🎵\n\n`;
        infoText += `📌 *Title:* ${meta.title}\n`;
        infoText += `👤 *Channel:* ${meta.channel}\n`;
        infoText += `⏱️ *Duration:* ${meta.duration}\n\n`;
        infoText += `_Audio file download ho rahi hai, barae meharbani intezar karein..._`;

        if (meta.thumbnail) {
            try {
                await conn.sendMessage(from, { image: { url: meta.thumbnail }, caption: infoText }, { quoted: mek });
            } catch {
                await conn.sendMessage(from, { text: infoText }, { quoted: mek });
            }
        } else {
            await conn.sendMessage(from, { text: infoText }, { quoted: mek });
        }

        // 2. Audio buffer download karna; agar 404/500 aaye toh second API se fresh link le kar retry karna
        let audioBuffer;
        try {
            audioBuffer = await downloadAudioBuffer(meta.downloadUrl);
        } catch {
            const backupQuery = query.replace(/^song\s+/i, '').trim() || query;
            const retryMeta = await fetchPlayMetaAndUrl(backupQuery);
            if (!retryMeta?.downloadUrl) {
                throw new Error("Request failed (404/500) on audio download server.");
            }
            audioBuffer = await downloadAudioBuffer(retryMeta.downloadUrl);
            meta = { ...meta, ...retryMeta };
        }

        const safeFileName = `${String(meta.title || query).replace(/[/\\?%*:|"<>]/g, '').trim()}.mp3`;

        // 3. Pehle Audio bhejne ki koshish, fail ho toh MP3 Document bhejna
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
                caption: `🎵 *${meta.title}*`
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });

    } catch (e) {
        console.error("[PLAY ERROR]", e);
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ Error: ${e.message}`);
    }
});
