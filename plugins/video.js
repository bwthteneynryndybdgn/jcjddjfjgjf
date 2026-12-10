//---------------------------------------------------------------------------
//           KAMRAN-MD - DRAMA, CARTOON & VIDEO DOWNLOADER PLUGIN
//---------------------------------------------------------------------------

import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';
import yts from 'yt-search';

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

// ==================== HELPER FUNCTION FOR DETAILS & MEDIA ====================
async function sendMediaWithDetails(conn, mek, from, selectedMedia, typeName, isDocument = true, quality = '360') {
    const videoId = selectedMedia.videoId || extractYouTubeId(selectedMedia.url || '');
    const videoUrl = selectedMedia.url || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : '');
    const mediaTitle = selectedMedia.title || typeName;
    const thumbnail = selectedMedia.thumbnail || selectedMedia.image || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');
    const duration = selectedMedia.timestamp || selectedMedia.duration || 'N/A';
    const views = selectedMedia.views ? selectedMedia.views.toLocaleString() : 'N/A';
    const authorName = selectedMedia.author?.name || selectedMedia.channel || 'Unknown Channel';

    let infoText = `❖ ── ✦ *${toStylistUpper(typeName)} Details* ✦ ── ❖\n\n`;
    infoText += `╔═════ ⌈ *⚡ ${toStylistUpper('Media Info')}* ⌋ ═════✧\n`;
    infoText += `║ 📌 *${toStylistUpper('Title')}:* ${mediaTitle}\n`;
    infoText += `║ 👤 *${toStylistUpper('Channel')}:* ${authorName}\n`;
    infoText += `║ ⏱️ *${toStylistUpper('Duration')}:* ${duration}\n`;
    infoText += `║ 👁️ *${toStylistUpper('Views')}:* ${views}\n`;
    infoText += `╚══════════════════════✧\n\n`;
    infoText += `> 💫 _${toStylistUpper('Video is downloading, please wait...')}_`;

    let sentInfoCard = false;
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
                    contextInfo: { mentionedJid: [mek.sender] }
                }, { quoted: mek });
                sentInfoCard = true;
            }
        } catch (thumbErr) {
            console.log('Info thumbnail fetch warning:', thumbErr.message);
        }
    }

    if (!sentInfoCard) {
        await conn.sendMessage(from, {
            text: infoText,
            contextInfo: { mentionedJid: [mek.sender] }
        }, { quoted: mek });
    }

    const api = `https://vajiraofc-apis.vercel.app/api/ytmp4?url=${encodeURIComponent(videoUrl)}&quality=${encodeURIComponent(quality)}&apikey=VajiraOfc`;
    const response = await axios.get(api, {
        timeout: 90000,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'application/json, text/plain, */*'
        }
    });

    const data = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    const dlInfo = data?.data?.download || {};
    const downloadUrl = dlInfo?.url || data?.data?.url || data?.url;

    if (!data?.success || !downloadUrl || typeof downloadUrl !== 'string' || !downloadUrl.startsWith('http')) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } });
        return conn.sendMessage(from, {
            text: `❌ *${toStylistUpper('Download link not found')}:* ${mediaTitle}`
        }, { quoted: mek });
    }

    const finalTitle = data?.data?.title || mediaTitle;
    const rawFileName = dlInfo?.filename || `${finalTitle}.mp4`;
    const safeFileName = String(rawFileName).replace(/[/\\?%*:|"<>]/g, '').trim() || 'video.mp4';

    let finalCaption = `❖ ── ✦ *${toStylistUpper(typeName)}* ✦ ── ❖\n\n`;
    finalCaption += `╔═════ ⌈ *⚡ ${toStylistUpper('File Info')}* ⌋ ═════✧\n`;
    finalCaption += `║ 📌 *${toStylistUpper('Title')}:* ${finalTitle}\n`;
    if (dlInfo?.quality) finalCaption += `║ 🎞️ *${toStylistUpper('Quality')}:* ${dlInfo.quality}\n`;
    finalCaption += `╚══════════════════════✧\n\n`;
    finalCaption += `> 💫 _${toStylistUpper('Powered by Kamran-Md')}_`;

    let thumbBase64 = '';
    if (isDocument && thumbnail) {
        try {
            const thumbBuffer = await axios.get(thumbnail, {
                responseType: 'arraybuffer',
                timeout: 20000,
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
            }).then(res => res.data);
            if (thumbBuffer && thumbBuffer.length > 0) {
                thumbBase64 = Buffer.from(thumbBuffer).toString('base64');
            }
        } catch (err) {
            console.log('Doc thumbnail error:', err.message);
        }
    }

    try {
        const videoRes = await axios.get(downloadUrl, {
            responseType: 'arraybuffer',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Referer': 'https://vajiraofc-apis.vercel.app/'
            },
            timeout: 120000,
            maxContentLength: Infinity,
            maxBodyLength: Infinity
        });

        const videoBuffer = Buffer.from(videoRes.data);

        if (isDocument) {
            const docPayload = {
                document: videoBuffer,
                mimetype: 'video/mp4',
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            };
            if (thumbBase64) docPayload.jpegThumbnail = thumbBase64;
            await conn.sendMessage(from, docPayload, { quoted: mek });
        } else {
            await conn.sendMessage(from, {
                video: videoBuffer,
                mimetype: 'video/mp4',
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        }
    } catch (err) {
        console.log('Buffer send error, falling back to URL:', err.message);
        if (isDocument) {
            const docPayload = {
                document: { url: downloadUrl },
                mimetype: 'video/mp4',
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            };
            if (thumbBase64) docPayload.jpegThumbnail = thumbBase64;
            await conn.sendMessage(from, docPayload, { quoted: mek });
        } else {
            await conn.sendMessage(from, {
                video: { url: downloadUrl },
                mimetype: 'video/mp4',
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        }
    }

    await conn.sendMessage(from, { react: { text: '✅', key: mek.key } });
}

async function resolveTargetMedia(query) {
    if (isYouTubeUrl(query)) {
        const videoId = extractYouTubeId(query);
        const searchById = videoId ? await yts({ videoId }).catch(() => null) : null;
        return {
            title: searchById?.title || 'YouTube Video',
            url: query,
            videoId: videoId || '',
            thumbnail: searchById?.thumbnail || searchById?.image || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''),
            timestamp: searchById?.timestamp || searchById?.duration || 'N/A',
            views: searchById?.views,
            author: searchById?.author
        };
    }

    const searchRes = await yts(query);
    const rawResults = searchRes?.videos || searchRes || [];
    return rawResults;
}

// ==================== 1. DRAMA COMMAND (Document) ====================
cmd({
    pattern: "drama",
    alias: ["pakdrama", "dramas"],
    use: '.drama <drama name or url>',
    desc: "Search drama, show details with photo, and download as Document",
    category: "downloader",
    react: "📺",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) return reply(`⚠️ *${toStylistUpper('Usage')}:* .drama <drama name>`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        const resolved = await resolveTargetMedia(query);

        let selected;
        if (Array.isArray(resolved)) {
            if (!resolved.length) return reply(`❌ *${toStylistUpper('No drama found.')}*`);
            const validEpisodes = resolved.filter(item => (item.seconds || 0) >= 1200);
            selected = validEpisodes.length > 0 ? validEpisodes[0] : resolved[0];
        } else {
            selected = resolved;
        }

        await sendMediaWithDetails(conn, mek, from, selected, "Drama", true, "360");
    } catch (e) {
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        reply(`❌ Error: ${e.message}`);
    }
});

// ==================== 2. CARTOON COMMAND (Document) ====================
cmd({
    pattern: "cartoon",
    alias: ["cartoons", "kids"],
    use: '.cartoon <cartoon name or url>',
    desc: "Search cartoon, show details with photo, and download as Document",
    category: "downloader",
    react: "🧸",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) return reply(`⚠️ *${toStylistUpper('Usage')}:* .cartoon <cartoon name>`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        const resolved = await resolveTargetMedia(query);

        let selected;
        if (Array.isArray(resolved)) {
            if (!resolved.length) return reply(`❌ *${toStylistUpper('No cartoon found.')}*`);
            const validEpisodes = resolved.filter(item => (item.seconds || 0) >= 600);
            selected = validEpisodes.length > 0 ? validEpisodes[0] : resolved[0];
        } else {
            selected = resolved;
        }

        await sendMediaWithDetails(conn, mek, from, selected, "Cartoon", true, "360");
    } catch (e) {
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        reply(`❌ Error: ${e.message}`);
    }
});

// ==================== 3. VIDEO COMMAND (Direct Video) ====================
cmd({
    pattern: "video",
    alias: ["ytmp4", "song"],
    use: '.video <song, video name or url>',
    desc: "Search video, show details with photo, and download as Direct Video",
    category: "downloader",
    react: "📥",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) return reply(`⚠️ *${toStylistUpper('Usage')}:* .video <song name>`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        const resolved = await resolveTargetMedia(query);

        let selected;
        if (Array.isArray(resolved)) {
            if (!resolved.length) return reply(`❌ *${toStylistUpper('No video found.')}*`);
            selected = resolved[0];
        } else {
            selected = resolved;
        }

        await sendMediaWithDetails(conn, mek, from, selected, "Video", false, "360");
    } catch (e) {
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        reply(`❌ Error: ${e.message}`);
    }
});
