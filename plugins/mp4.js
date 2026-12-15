//---------------------------------------------------------------------------
//           KAMRAN-MD - YOTOMP3 AUDIO DOWNLOADER PLUGIN
//---------------------------------------------------------------------------

import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';
import yts from 'yt-search';

const __filename = fileURLToPath(import.meta.url);
const activeRequests = new Set();
const UA_MEDIA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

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

function canonicalYouTubeUrl(input = '') {
    const id = extractYouTubeId(input);
    return id ? `https://www.youtube.com/watch?v=${id}` : String(input || '').trim();
}

async function resolveTarget(query) {
    const clean = String(query || '').trim();
    if (isYouTubeUrl(clean)) {
        const videoId = extractYouTubeId(clean);
        const meta = videoId ? await yts({ videoId }).catch(() => null) : null;
        return {
            watchUrl: canonicalYouTubeUrl(clean),
            videoId: videoId || '',
            title: meta?.title || '',
            channel: meta?.author?.name || 'N/A',
            duration: meta?.timestamp || 'N/A',
            thumbnail: meta?.thumbnail || meta?.image || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '')
        };
    }

    const searchRes = await yts(clean).catch(() => null);
    const first = searchRes?.videos?.[0] || null;
    if (!first) {
        throw new Error('Hasil YouTube tidak ditemukan.');
    }

    return {
        watchUrl: canonicalYouTubeUrl(first.url),
        videoId: first.videoId || extractYouTubeId(first.url) || '',
        title: first.title || clean,
        channel: first.author?.name || 'N/A',
        duration: first.timestamp || 'N/A',
        thumbnail: first.thumbnail || first.image || ''
    };
}

async function downloadViaYotomp3(canonicalUrl) {
    const res = await axios.post(
        'https://yotomp3.com/convert',
        { youtube_input: canonicalUrl },
        {
            timeout: 90000,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json, text/plain, */*',
                'User-Agent': UA_MEDIA
            }
        }
    );

    const body = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    const filename = typeof body?.filename === 'string' ? body.filename.trim() : '';
    if (!filename) {
        throw new Error('Filename dari yotomp3 kosong.');
    }

    return {
        title: '',
        format: 'mp3',
        url: `https://yotomp3.com/download-file/${encodeURIComponent(filename)}`
    };
}

async function downloadViaIzukaFallback(targetUrl) {
    const apiUrl = `https://my.izuka-api.xyz/api/downloader/ytmp3?url=${encodeURIComponent(targetUrl)}`;
    const res = await axios.get(apiUrl, {
        timeout: 60000,
        headers: {
            'Accept': 'application/json',
            'User-Agent': UA_MEDIA
        }
    });

    const payload = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
    const info = payload?.result || null;
    const dlUrl = info?.download_url || info?.url || null;
    if (!payload || payload.status === false || !dlUrl) {
        throw new Error(payload?.message || 'Fallback Izuka gagal.');
    }

    return {
        title: info?.title || '',
        format: String(info?.format || 'mp3').toLowerCase(),
        url: dlUrl
    };
}

cmd({
    pattern: "ytmp3",
    alias: ["mp3", "ytaudio"],
    use: '.ytmp3 <judul lagu atau url youtube>',
    desc: "Unduh audio YouTube via yotomp3 dengan fallback API",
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
    const lockKey = `ytmp3-${senderId}`;
    if (activeRequests.has(lockKey)) {
        return reply(`⏳ *${toStylistUpper('Previous request is still processing, please wait...')}_*`);
    }

    activeRequests.add(lockKey);

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const target = await resolveTarget(query);
        let audioData;
        try {
            audioData = await downloadViaYotomp3(target.watchUrl);
        } catch (primaryErr) {
            console.log('[YOTOMP3] Primary failed, trying fallback:', primaryErr.message);
            audioData = await downloadViaIzukaFallback(target.watchUrl);
        }

        const finalTitle = audioData.title || target.title || query;
        const isWebm = audioData.format === 'webm' || audioData.url.includes('mime=audio%2Fwebm');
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
                    headers: { 'User-Agent': UA_MEDIA }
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
            const audioRes = await axios.get(audioData.url, {
                responseType: 'arraybuffer',
                headers: {
                    'User-Agent': UA_MEDIA,
                    'Referer': 'https://yotomp3.com/'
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
                audio: { url: audioData.url },
                mimetype,
                ptt: false,
                fileName: safeFileName,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        console.log('[YTMP3] Error:', err.message);
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        return reply(`❌ *${toStylistUpper('Audio Download Failed')}*\n\n${err?.message || err}`);
    } finally {
        activeRequests.delete(lockKey);
    }
});
