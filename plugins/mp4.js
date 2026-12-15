//---------------------------------------------------------------------------
//           KAMRAN-MD - YOUTUBE PLAY / SONG DOWNLOADER PLUGIN
//---------------------------------------------------------------------------

import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';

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

async function fetchYtPlayData(query) {
    const params = new URLSearchParams();
    params.set('query', query);
    params.set('apikey', 'Putzyy');

    const apiUrl = `https://www.apiii-putzyy.my.id/api/download/ytplay?${params.toString()}`;
    const response = await axios.get(apiUrl, {
        timeout: 60000,
        headers: {
            'Accept': 'application/json, text/plain, */*',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        }
    });

    const payload = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    if (!payload || payload.status === false) {
        throw new Error(payload?.message || 'Failed to search song.');
    }

    const resData = payload.result || payload.data || null;
    if (!resData) {
        throw new Error('Song data not found.');
    }

    const audioUrl =
        resData.download_url ||
        resData.downloadUrl ||
        resData.audio ||
        resData.download?.url ||
        resData.url ||
        null;

    return {
        title: resData.title || resData.name || 'Unknown',
        artist: resData.channel || resData.artist || resData.author?.name || resData.author || 'Unknown Channel',
        thumbnail: resData.thumbnail || resData.image || '',
        duration: resData.duration || resData.timestamp || 'N/A',
        audio: audioUrl
    };
}

cmd({
    pattern: "ythplay",
    alias: ["ytplay", "play675"],
    use: '.ythplay <song name>',
    desc: "Search and download YouTube song as Audio",
    category: "downloader",
    react: "🎵",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const query = String(text || "").trim();
    if (!query) {
        return reply(`⚠️ *${toStylistUpper('Usage')}:* .ythplay <song name>`);
    }

    const senderId = mek.sender || mek.key?.participant || from;
    const lockKey = `ythplay-${senderId}`;
    if (activeRequests.has(lockKey)) {
        return reply(`⏳ *${toStylistUpper('Previous request is still processing, please wait...')}_*`);
    }

    activeRequests.add(lockKey);

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const songData = await fetchYtPlayData(query);
        if (!songData.audio || typeof songData.audio !== 'string' || !songData.audio.startsWith('http')) {
            throw new Error('Audio download URL not found in API response.');
        }

        let infoText = `❖ ── ✦ *${toStylistUpper('YouTube Play')}* ✦ ── ❖\n\n`;
        infoText += `╔═════ ⌈ *⚡ ${toStylistUpper('Media Info')}* ⌋ ═════✧\n`;
        infoText += `║ 📌 *${toStylistUpper('Title')}:* ${songData.title}\n`;
        infoText += `║ 👤 *${toStylistUpper('Artist')}:* ${songData.artist}\n`;
        infoText += `║ ⏱️ *${toStylistUpper('Duration')}:* ${songData.duration}\n`;
        infoText += `╚══════════════════════✧\n\n`;
        infoText += `> 💫 _${toStylistUpper('Audio is downloading, please wait...')}_`;

        let sentThumb = false;
        if (songData.thumbnail) {
            try {
                const thumbRes = await axios.get(songData.thumbnail, {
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
                console.log('Thumbnail warning:', thumbErr.message);
            }
        }

        if (!sentThumb) {
            await conn.sendMessage(from, {
                text: infoText,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        }

        const safeFileName = `${String(songData.title).replace(/[/\\?%*:|"<>]/g, '').trim() || 'song'}.mp3`;

        try {
            const audioRes = await axios.get(songData.audio, {
                responseType: 'arraybuffer',
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Range': 'bytes=0-'
                },
                timeout: 120000,
                maxContentLength: Infinity,
                maxBodyLength: Infinity
            });

            const audioBuffer = Buffer.from(audioRes.data);
            await conn.sendMessage(from, {
                audio: audioBuffer,
                mimetype: 'audio/mpeg',
                ptt: false,
                fileName: safeFileName,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        } catch (audioErr) {
            console.log('Audio buffer fallback to URL:', audioErr.message);
            await conn.sendMessage(from, {
                audio: { url: songData.audio },
                mimetype: 'audio/mpeg',
                ptt: false,
                fileName: safeFileName,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        console.log('[YTHPLAY] Error:', err.message);
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        return reply(`❌ *${toStylistUpper('YouTube Play Failed')}*\n\n${err?.message || err}`);
    } finally {
        activeRequests.delete(lockKey);
    }
});
