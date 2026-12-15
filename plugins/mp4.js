//---------------------------------------------------------------------------
//           KAMRAN-MD - AZBRY YTPLAY2 AUDIO DOWNLOADER PLUGIN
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

cmd({
    pattern: "ytplay768",
    alias: ["play", "song"],
    use: '.ytplay2 <song name>',
    desc: "Search and download YouTube song using Azbry ytplay2 API",
    category: "downloader",
    react: "🎵",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const query = String(text || "").trim();
    if (!query) {
        return reply(`⚠️ *${toStylistUpper('Usage')}:* .ytplay2 <song name>`);
    }

    const senderId = mek.sender || mek.key?.participant || from;
    const lockKey = `ytplay2-${senderId}`;
    if (activeRequests.has(lockKey)) {
        return reply(`⏳ *${toStylistUpper('Previous request is still processing, please wait...')}_*`);
    }

    activeRequests.add(lockKey);

    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const res = await axios.get(
            `https://api.azbry.com/api/download/ytplay2?q=${encodeURIComponent(query)}`,
            {
                timeout: 30000,
                headers: {
                    'Accept': 'application/json, text/plain, */*',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
                }
            }
        );

        const payload = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
        const info = payload?.result || payload?.data || null;
        const downloadUrl = info?.download || info?.download_url || info?.url || null;

        if (!info || !downloadUrl || typeof downloadUrl !== 'string' || !downloadUrl.startsWith('http')) {
            throw new Error("Download link not found");
        }

        const title = info.title || query;
        const channel = info.channel || info.author || 'Unknown Channel';
        const thumbnail = info.thumbnail || info.cover || '';

        let infoText = `❖ ── ✦ *${toStylistUpper('Song Details')}* ✦ ── ❖\n\n`;
        infoText += `╔═════ ⌈ *⚡ ${toStylistUpper('Media Info')}* ⌋ ═════✧\n`;
        infoText += `║ 📌 *${toStylistUpper('Title')}:* ${title}\n`;
        infoText += `║ 👤 *${toStylistUpper('Channel')}:* ${channel}\n`;
        infoText += `╚══════════════════════✧\n\n`;
        infoText += `> 💫 _${toStylistUpper('Audio is downloading, please wait...')}_`;

        let sentThumb = false;
        if (thumbnail) {
            try {
                const thumbRes = await axios.get(thumbnail, {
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

        const safeFileName = `${String(title).replace(/[/\\?%*:|"<>]/g, '').trim() || 'song'}.mp3`;
        const isWebm = downloadUrl.includes('mime=audio%2Fwebm') || downloadUrl.includes('.webm');
        const audioMime = isWebm ? 'audio/webm; codecs=opus' : 'audio/mpeg';

        try {
            const audioRes = await axios.get(downloadUrl, {
                responseType: 'arraybuffer',
                timeout: 120000,
                maxContentLength: Infinity,
                maxBodyLength: Infinity,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
                }
            });

            const audioBuffer = Buffer.from(audioRes.data);
            await conn.sendMessage(from, {
                audio: audioBuffer,
                mimetype: audioMime,
                ptt: false,
                fileName: safeFileName,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        } catch (audioErr) {
            console.log('Audio buffer fallback to URL:', audioErr.message);
            await conn.sendMessage(from, {
                audio: { url: downloadUrl },
                mimetype: audioMime,
                ptt: false,
                fileName: safeFileName,
                contextInfo: { mentionedJid: [senderId] }
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (e) {
        console.error('[YTPLAY2] Error:', e.message);
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        return reply(`❌ Error: ${e.message}`);
    } finally {
        activeRequests.delete(lockKey);
    }
});
