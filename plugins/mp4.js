//---------------------------------------------------------------------------
//           KAMRAN-MD - IZUKA YTMP3 AUDIO DOWNLOADER PLUGIN
//---------------------------------------------------------------------------

import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';
import yts from 'yt-search';

const __filename = fileURLToPath(import.meta.url);
const activeRequests = new Set();

// Helper function for Stylist Badi ABC Text
const toStylistUpper = (text) => {
    if (!text || typeof text !== 'string') return '';
    const uppercaseMap = {
        'a': 'ᴀ', 'b': 'ʙ', 'c': 'ᴄ', 'd': 'ᴅ', 'e': 'ᴇ', 'f': 'ғ', 'g': 'ɢ', 'h': 'ʜ', 'i': 'ɪ',
        'j': 'ᴊ', 'k': 'ᴋ', 'l': 'ʟ', 'm': 'ᴍ', 'n': 'ɴ', 'o': 'ᴏ', 'p': 'ᴘ', 'q': 'ǫ', 'r': 'ʀ',
        's': 's', 't': 'ᴛ', 'u': 'ᴜ', 'v': 'ᴠ', 'w': 'ᴡ', 'x': 'x', 'y': 'ʏ', 'z': 'ᴢ',
        'A': 'ᴀ', 'B': 'ʙ', 'C': 'ᴄ', 'D': 'ᴅ', 'E': 'ᴇ', 'F': 'ғ', 'G': 'ɢ', 'H': 'ʜ', 'I': 'ɪ',
        'J': 'ᴊ', 'K': 'ᴋ', 'L': 'ʟ', 'M': 'ᴍ', 'N': 'ɴ', 'O': 'ᴏ', 'P': 'ᴘ', 'Q': 'ǫ', 'R': 'ʀ',
        'S': 's', 'T': 'ᴛ', 'U': 'ᴜ', 'V': 'ᴠ', 'W': 'ᴡ', 'X': 'x', 'Y': 'ʏ', 'Z': 'ᴢ'
    };
    return text.split('').map(char => uppercaseMap[char] || char).join('');
};

function isYouTubeUrl(str = '') {
    return /(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)/i.test(String(str || ''));
}

function extractYouTubeId(input = '') {
    const str = String(input || '').trim();
    const match = str.match(/(?:v=|\/shorts\/|\/live\/|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (match) return match[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(str)) return str;
    return null;
}

async function resolveAudioTarget(input) {
    const query = String(input || '').trim();
    if (isYouTubeUrl(query)) {
        const videoId = extractYouTubeId(query);
        const meta = videoId ? await yts({ videoId }).catch(() => null) : null;
        return {
            watchUrl: query,
            videoId: videoId || '',
            title: meta?.title || '',
            channel: meta?.author?.name || 'N/A',
            duration: meta?.timestamp || 'N/A',
            thumbnail: meta?.thumbnail || meta?.image || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '')
        };
    }

    const searchRes = await yts(query).catch(() => null);
    const first = searchRes?.videos?.[0] || null;
    if (!first) {
        throw new Error('No YouTube result found for this query.');
    }

    return {
        watchUrl: first.url,
        videoId: first.videoId || extractYouTubeId(first.url) || '',
        title: first.title || query,
        channel: first.author?.name || 'N/A',
        duration: first.timestamp || 'N/A',
        thumbnail: first.thumbnail || first.image || ''
    };
}

async function fetchIzukaYtmp3(targetUrl) {
    const apiUrl = `https://my.izuka-api.xyz/api/downloader/ytmp3?url=${encodeURIComponent(targetUrl)}`;
    const response = await axios.get(apiUrl, {
        timeout: 60000,
        headers: {
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        }
    });

    const payload = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    if (!payload || payload.status === false || !payload.result) {
        throw new Error(payload?.message || 'Failed to fetch audio from Izuka API.');
    }

    const res = payload.result;
    const downloadUrl = res.download_url || res.url || null;
    if (!downloadUrl || typeof downloadUrl !== 'string' || !downloadUrl.startsWith('http')) {
        throw new Error('Download URL not found in Izuka API response.');
    }

    return {
        title: res.title || 'YouTube Audio',
        format: String(res.format || 'webm').toLowerCase(),
        downloadUrl
    };
}

cmd({
    pattern: "ytmp3",
    alias: ["mp3", "ytaudio"],
    use: '.ytmp3 <song name or youtube url>',
    desc: "Download YouTube audio using Izuka API",
    category: "downloader",
    react: "🎧",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const query = String(text || "").trim();
    if (!query) {
        return reply(`⚠️ *${toStylistUpper('Usage')}:* .ytmp3 <song name or youtube url>`);
    }

    const senderId = mek.sender || mek.key?.participant || from;
    const lockKey = `izuka-ytmp3-${senderId}`;
    if (activeRequests.has(lockKey)) {
        return reply(`⏳ *${toStylistUpper('Previous request is still processing, please wait...')}_*`);
    }

    activeRequests.add(lockKey);

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const target = await resolveAudioTarget(query);
        const audioData = await fetchIzukaYtmp3(target.watchUrl);

        const finalTitle = audioData.title || target.title || query;
        const isWebm = audioData.format === 'webm' || audioData.downloadUrl.includes('mime=audio%2Fwebm');
        const ext = isWebm ? 'webm' : 'mp3';
        const mimetype = isWebm ? 'audio/webm; codecs=opus' : 'audio/mpeg';
        const safeFileName = `${String(finalTitle).replace(/[/\\?%*:|"<>]/g, '').trim() || 'audio'}.${ext}`;

        let infoText = `❖ ── ✦ *${toStylistUpper('Audio Details')}* ✦ ── ❖\n\n`;
        infoText += `╔═════ ⌈ *⚡ ${toStylistUpper('Media Info')}* ⌋ ═════✧\n`;
        infoText += `║ 📌 *${toStylistUpper('Title')}:* ${finalTitle}\n`;
        infoText += `║ 👤 *${toStylistUpper('Channel')}:* ${target.channel}\n`;
        infoText += `║ ⏱️ *${toStylistUpper('Duration')}:* ${target.duration}\n`;
        infoText += `║ 🎼 *${toStylistUpper('Format')}:* ${audioData.format.toUpperCase()}\n`;
        infoText += `╚══════════════════════✧\n\n`;
        infoText += `> 💫 _${toStylistUpper('Audio is downloading, please wait...')}_`;

        let sentThumb = false;
        if (target.thumbnail) {
            try {
                const thumbRes = await axios.get(target.thumbnail, {
                    responseType: 'arraybuffer',
                    timeout: 20000,
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
                });
                const thumbBuf = Buffer.from(thumbRes.data);
                if (thumbBuf.length > 0) {
                    await conn.sendMessage(from, {
                        image: thumbBuf,
                        caption: infoText,
                        contextInfo: { mentionedJid: [senderId] }
                    }, { quoted: mek });
                    sentThumb = true;
                }
            } catch (thumbErr) {
                console.log('Thumbnail fetch warning:', thumbErr.message);
            }
        }

        if (!sentThumb) {
            await conn.sendMessage(from, {
                text: infoText,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        }

        try {
            const audioRes = await axios.get(audioData.downloadUrl, {
                responseType: 'arraybuffer',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Referer': 'https://www.youtube.com/',
                    'Origin': 'https://www.youtube.com'
                },
                timeout: 120000,
                maxContentLength: Infinity,
                maxBodyLength: Infinity
            });

            const audioBuffer = Buffer.from(audioRes.data);
            await conn.sendMessage(from, {
                audio: audioBuffer,
                mimetype,
                ptt: false,
                fileName: safeFileName,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        } catch (audioErr) {
            console.log('Audio buffer fallback to URL:', audioErr.message);
            await conn.sendMessage(from, {
                audio: { url: audioData.downloadUrl },
                mimetype,
                ptt: false,
                fileName: safeFileName,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        console.log('[IZUKA YTMP3] Error:', err.message);
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        return reply(`❌ *${toStylistUpper('Audio Download Failed')}*\n\n${err?.message || err}`);
    } finally {
        activeRequests.delete(lockKey);
    }
});
