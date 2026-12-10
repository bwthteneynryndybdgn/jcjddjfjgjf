//---------------------------------------------------------------------------
//           KAMRAN-MD - YOUTUBE PLAY / SONG DOWNLOADER PLUGIN
//---------------------------------------------------------------------------

import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);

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
    pattern: "play",
    alias: ["ytplay", "song", "audio"],
    use: '.play <song name>',
    desc: "Search song, show details with photo, and download as Audio",
    category: "downloader",
    react: "🎵",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) return reply(`⚠️ *${toStylistUpper('Usage')}:* .play <song name>`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const searchQuery = query.toLowerCase().startsWith("song ") ? query : `Song ${query}`;
        const api = `https://apiii-xrina.my.id/download/play?q=${encodeURIComponent(searchQuery)}`;

        const response = await axios.get(api, {
            timeout: 60000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept': 'application/json, text/plain, */*'
            }
        });

        const payload = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
        const resData = payload?.data || payload?.result || null;

        if (!payload || payload.status === false || !resData) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply(`❌ *${toStylistUpper('No song found.')}*`);
        }

        const mediaTitle = resData.title || query;
        const thumbnail = resData.thumbnail || resData.cover || "";
        const duration = resData.duration || "N/A";
        const views = resData.views ? String(resData.views) : "N/A";
        const authorName = resData.author?.nickname || resData.author?.unique_id || resData.channel || "Unknown Channel";
        const mediaList = Array.isArray(resData.media) ? resData.media : [];
        const downloadUrl = resData.music || mediaList.find(u => typeof u === 'string' && u.startsWith('http')) || resData.download_url || resData.url;

        if (!downloadUrl || typeof downloadUrl !== 'string' || !downloadUrl.startsWith('http')) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply(`❌ *${toStylistUpper('Download link not found')}:* ${mediaTitle}`);
        }

        let infoText = `❖ ── ✦ *${toStylistUpper('Song Details')}* ✦ ── ❖\n\n`;
        infoText += `╔═════ ⌈ *⚡ ${toStylistUpper('Media Info')}* ⌋ ═════✧\n`;
        infoText += `║ 📌 *${toStylistUpper('Title')}:* ${mediaTitle}\n`;
        infoText += `║ 👤 *${toStylistUpper('Channel')}:* ${authorName}\n`;
        infoText += `║ ⏱️ *${toStylistUpper('Duration')}:* ${duration}\n`;
        infoText += `║ 👁️ *${toStylistUpper('Views')}:* ${views}\n`;
        infoText += `╚══════════════════════✧\n\n`;
        infoText += `> 💫 _${toStylistUpper('Audio is downloading, please wait...')}_`;

        let sentInfo = false;
        if (thumbnail) {
            try {
                const thumbRes = await axios.get(thumbnail, {
                    responseType: 'arraybuffer',
                    timeout: 20000,
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
                });
                const thumbBuffer = Buffer.from(thumbRes.data);
                if (thumbBuffer.length > 0) {
                    await conn.sendMessage(from, {
                        image: thumbBuffer,
                        caption: infoText,
                        contextInfo: { mentionedJid: [mek.sender] }
                    }, { quoted: mek });
                    sentInfo = true;
                }
            } catch (thumbErr) {
                console.log("Thumbnail fetch warning:", thumbErr.message);
            }
        }

        if (!sentInfo) {
            await conn.sendMessage(from, {
                text: infoText,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        }

        const safeFileName = `${mediaTitle.replace(/[/\\?%*:|"<>]/g, '').trim() || 'song'}.mp3`;
        const isWebmStream = downloadUrl.includes('mime=audio%2Fwebm') || downloadUrl.includes('.webm');
        const audioMime = isWebmStream ? 'audio/webm; codecs=opus' : 'audio/mpeg';

        let finalCaption = `❖ ── ✦ *${toStylistUpper('Song Download')}* ✦ ── ❖\n\n`;
        finalCaption += `╔═════ ⌈ *⚡ ${toStylistUpper('File Info')}* ⌋ ═════✧\n`;
        finalCaption += `║ 📌 *${toStylistUpper('Title')}:* ${mediaTitle}\n`;
        finalCaption += `╚══════════════════════✧\n\n`;
        finalCaption += `> 💫 _${toStylistUpper('Powered by Kamran-Md')}_`;

        try {
            const audioRes = await axios.get(downloadUrl, {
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
                mimetype: audioMime,
                ptt: false,
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        } catch (audioErr) {
            console.log("Audio buffer fallback to URL:", audioErr.message);
            await conn.sendMessage(from, {
                audio: { url: downloadUrl },
                mimetype: audioMime,
                ptt: false,
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });

    } catch (e) {
        console.log("Play command error:", e.message);
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (err) {}
        return reply(`❌ Error: ${e.message}`);
    }
});
