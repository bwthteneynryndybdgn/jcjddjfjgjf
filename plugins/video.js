//---------------------------------------------------------------------------
//           KAMRAN-MD - DRAMA, CARTOON, VIDEO & MP3 DOWNLOADER PLUGIN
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

function formatDurationSafe(rawDuration) {
    if (!rawDuration) return 'N/A';
    if (typeof rawDuration === 'object') {
        return rawDuration.timestamp || (rawDuration.seconds ? `${rawDuration.seconds}s` : 'N/A');
    }
    const text = String(rawDuration).trim();
    if (!text || text === '0 seconds ()') return 'N/A';
    return text;
}

function pickVideoStream(payload) {
    const resData = payload?.data || payload?.result || {};
    const formats = Array.isArray(resData?.formats) ? resData.formats : [];

    const mp4Streams = formats.filter(f =>
        f &&
        f.kind === 'video-only' &&
        typeof f.url === 'string' &&
        f.url.startsWith('http') &&
        (String(f.label || '').toLowerCase().includes('mp4') || String(f.url).includes('mime=video%2Fmp4')) &&
        !String(f.label || '').toLowerCase().includes('av1')
    );

    const preferredQualities = ['360p', '480p', '720p', '240p', '144p'];
    for (const q of preferredQualities) {
        const match = mp4Streams.find(f => String(f.label || '').toLowerCase().includes(q));
        if (match) {
            return {
                url: match.url,
                quality: match.label || q,
                size: match.size || resData.size || '',
                title: resData.title || ''
            };
        }
    }

    const anyMp4 = formats.find(f =>
        f &&
        typeof f.url === 'string' &&
        f.url.startsWith('http') &&
        (String(f.label || '').toLowerCase().includes('mp4') || String(f.url).includes('mime=video%2Fmp4'))
    );

    if (anyMp4) {
        return {
            url: anyMp4.url,
            quality: anyMp4.label || resData.quality || 'MP4',
            size: anyMp4.size || resData.size || '',
            title: resData.title || ''
        };
    }

    const directUrl = resData.download_url || resData.url || null;
    if (directUrl && typeof directUrl === 'string' && directUrl.startsWith('http')) {
        return {
            url: directUrl,
            quality: resData.quality || 'Default',
            size: resData.size || '',
            title: resData.title || ''
        };
    }

    return null;
}

function pickAudioStream(payload) {
    const resData = payload?.data || payload?.result || {};
    const formats = Array.isArray(resData?.formats) ? resData.formats : [];

    const audioStreams = formats.filter(f =>
        f &&
        f.kind === 'audio-only' &&
        typeof f.url === 'string' &&
        f.url.startsWith('http')
    );

    const preferredAudio = ['m4a', '128 kbps', '192 kbps', '320 kbps', 'opus'];
    for (const pref of preferredAudio) {
        const match = audioStreams.find(f => String(f.label || '').toLowerCase().includes(pref));
        if (match) {
            return {
                url: match.url,
                quality: match.label || 'Audio',
                size: match.size || resData.size || '',
                title: resData.title || ''
            };
        }
    }

    if (audioStreams[0]) {
        return {
            url: audioStreams[0].url,
            quality: audioStreams[0].label || 'Audio',
            size: audioStreams[0].size || resData.size || '',
            title: resData.title || ''
        };
    }

    const mediaArr = Array.isArray(resData.media) ? resData.media : [];
    const directUrl = resData.download_url || resData.music || mediaArr[0] || resData.url || null;
    if (directUrl && typeof directUrl === 'string' && directUrl.startsWith('http')) {
        return {
            url: directUrl,
            quality: resData.quality || 'Audio',
            size: resData.size || '',
            title: resData.title || ''
        };
    }

    return null;
}

async function fetchPrimaryAndFallback(videoUrl, isAudio, mediaTitle) {
    try {
        const primaryEndpoint = isAudio
            ? `https://apiii-xrina.my.id/download/ytmp3?url=${encodeURIComponent(videoUrl)}`
            : `https://apiii-xrina.my.id/download/ytmp4?url=${encodeURIComponent(videoUrl)}`;

        const primaryRes = await axios.get(primaryEndpoint, {
            timeout: 60000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept': 'application/json, text/plain, */*'
            }
        });

        const payload = typeof primaryRes.data === 'string' ? JSON.parse(primaryRes.data) : primaryRes.data;
        const picked = isAudio ? pickAudioStream(payload) : pickVideoStream(payload);
        if (picked?.url) {
            return {
                url: picked.url,
                title: picked.title || payload?.data?.title || mediaTitle,
                quality: picked.quality || '',
                size: picked.size || ''
            };
        }
    } catch (primaryErr) {
        console.log('Primary API error:', primaryErr.message);
    }

    if (!isAudio) {
        const fallbackEndpoint = `https://vajiraofc-apis.vercel.app/api/ytmp4?url=${encodeURIComponent(videoUrl)}&quality=360&apikey=VajiraOfc`;
        const fallbackRes = await axios.get(fallbackEndpoint, {
            timeout: 60000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'application/json, text/plain, */*'
            }
        });
        const fbData = typeof fallbackRes.data === 'string' ? JSON.parse(fallbackRes.data) : fallbackRes.data;
        const dlInfo = fbData?.data?.download || {};
        const fbUrl = dlInfo?.url || fbData?.data?.url || fbData?.url;
        if (fbData?.success && fbUrl && String(fbUrl).startsWith('http')) {
            return {
                url: fbUrl,
                title: fbData?.data?.title || mediaTitle,
                quality: dlInfo?.quality || '360p',
                size: ''
            };
        }
    }

    throw new Error('Download link unavailable or blocked (403)');
}

async function resolveTargetMedia(query) {
    if (isYouTubeUrl(query)) {
        const videoId = extractYouTubeId(query);
        const searchById = videoId ? await yts({ videoId }).catch(() => null) : null;
        return [{
            title: searchById?.title || 'YouTube Media',
            url: query,
            videoId: videoId || '',
            thumbnail: searchById?.thumbnail || searchById?.image || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''),
            timestamp: searchById?.timestamp || searchById?.duration || 'N/A',
            views: searchById?.views,
            author: searchById?.author,
            seconds: searchById?.seconds || 0
        }];
    }

    const searchRes = await yts(query);
    return searchRes?.videos || searchRes || [];
}

// ==================== HELPER FUNCTION FOR DETAILS & MEDIA ====================
async function sendMediaWithDetails(conn, mek, from, selectedMedia, typeName, mode = 'document') {
    const videoId = selectedMedia.videoId || extractYouTubeId(selectedMedia.url || '');
    const videoUrl = selectedMedia.url || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : '');
    const mediaTitle = selectedMedia.title || typeName;
    const thumbnail = selectedMedia.thumbnail || selectedMedia.image || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');
    const duration = formatDurationSafe(selectedMedia.timestamp || selectedMedia.duration);
    const views = selectedMedia.views ? selectedMedia.views.toLocaleString() : 'N/A';
    const authorName = selectedMedia.author?.name || selectedMedia.channel || 'Unknown Channel';

    let infoText = `❖ ── ✦ *${toStylistUpper(typeName)} Details* ✦ ── ❖\n\n`;
    infoText += `╔═════ ⌈ *⚡ ${toStylistUpper('Media Info')}* ⌋ ═════✧\n`;
    infoText += `║ 📌 *${toStylistUpper('Title')}:* ${mediaTitle}\n`;
    infoText += `║ 👤 *${toStylistUpper('Channel')}:* ${authorName}\n`;
    infoText += `║ ⏱️ *${toStylistUpper('Duration')}:* ${duration}\n`;
    infoText += `║ 👁️ *${toStylistUpper('Views')}:* ${views}\n`;
    infoText += `╚══════════════════════✧\n\n`;
    infoText += `> 💫 _${toStylistUpper('Media is downloading, please wait...')}_`;

    let sentInfo = false;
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
                sentInfo = true;
            }
        } catch (thumbErr) {
            console.log('Thumbnail warning:', thumbErr.message);
        }
    }

    if (!sentInfo) {
        await conn.sendMessage(from, {
            text: infoText,
            contextInfo: { mentionedJid: [mek.sender] }
        }, { quoted: mek });
    }

    const isAudio = mode === 'audio';
    const picked = await fetchPrimaryAndFallback(videoUrl, isAudio, mediaTitle);
    const downloadUrl = picked.url;
    const finalTitle = picked.title || mediaTitle;
    const ext = isAudio ? 'mp3' : 'mp4';
    const safeFileName = `${String(finalTitle).replace(/[/\\?%*:|"<>]/g, '').trim() || 'media'}.${ext}`;

    let finalCaption = `❖ ── ✦ *${toStylistUpper(typeName)}* ✦ ── ❖\n\n`;
    finalCaption += `╔═════ ⌈ *⚡ ${toStylistUpper('File Info')}* ⌋ ═════✧\n`;
    finalCaption += `║ 📌 *${toStylistUpper('Title')}:* ${finalTitle}\n`;
    if (picked?.quality) finalCaption += `║ 🎞️ *${toStylistUpper('Quality')}:* ${picked.quality}\n`;
    if (picked?.size) finalCaption += `║ 📦 *${toStylistUpper('Size')}:* ${picked.size}\n`;
    finalCaption += `╚══════════════════════✧\n\n`;
    finalCaption += `> 💫 _${toStylistUpper('Powered by Kamran-Md')}_`;

    try {
        const mediaRes = await axios.get(downloadUrl, {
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

        const mediaBuffer = Buffer.from(mediaRes.data);

        if (isAudio) {
            const isWebm = downloadUrl.includes('mime=audio%2Fwebm') || String(picked?.quality || '').toLowerCase().includes('opus');
            await conn.sendMessage(from, {
                audio: mediaBuffer,
                mimetype: isWebm ? 'audio/webm; codecs=opus' : 'audio/mp4',
                ptt: false,
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        } else if (mode === 'document') {
            const docPayload = {
                document: mediaBuffer,
                mimetype: 'video/mp4',
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            };
            if (sentInfo && thumbnail) {
                try {
                    const thumbBuf = await axios.get(thumbnail, { responseType: 'arraybuffer', timeout: 15000 }).then(r => Buffer.from(r.data));
                    if (thumbBuf.length > 0) docPayload.jpegThumbnail = thumbBuf.toString('base64');
                } catch (_) {}
            }
            await conn.sendMessage(from, docPayload, { quoted: mek });
        } else {
            await conn.sendMessage(from, {
                video: mediaBuffer,
                mimetype: 'video/mp4',
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        }
    } catch (err) {
        console.log('Buffer send error, falling back to URL:', err.message);
        if (isAudio) {
            await conn.sendMessage(from, {
                audio: { url: downloadUrl },
                mimetype: 'audio/mp4',
                ptt: false,
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
        } else if (mode === 'document') {
            await conn.sendMessage(from, {
                document: { url: downloadUrl },
                mimetype: 'video/mp4',
                fileName: safeFileName,
                caption: finalCaption,
                contextInfo: { mentionedJid: [mek.sender] }
            }, { quoted: mek });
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
        const rawResults = await resolveTargetMedia(query);
        if (!rawResults.length) return reply(`❌ *${toStylistUpper('No drama found.')}*`);

        const validEpisodes = rawResults.filter(item => (item.seconds || 0) >= 1200);
        const selected = validEpisodes.length > 0 ? validEpisodes[0] : rawResults[0];

        await sendMediaWithDetails(conn, mek, from, selected, "Drama", "document");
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
        const rawResults = await resolveTargetMedia(query);
        if (!rawResults.length) return reply(`❌ *${toStylistUpper('No cartoon found.')}*`);

        const validEpisodes = rawResults.filter(item => (item.seconds || 0) >= 600);
        const selected = validEpisodes.length > 0 ? validEpisodes[0] : rawResults[0];

        await sendMediaWithDetails(conn, mek, from, selected, "Cartoon", "document");
    } catch (e) {
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        reply(`❌ Error: ${e.message}`);
    }
});

// ==================== 3. VIDEO COMMAND (Direct Video) ====================
cmd({
    pattern: "video",
    alias: ["ytmp4"],
    use: '.video <video name or url>',
    desc: "Search video, show details with photo, and download as Direct Video",
    category: "downloader",
    react: "📥",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) return reply(`⚠️ *${toStylistUpper('Usage')}:* .video <video name>`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        const rawResults = await resolveTargetMedia(query);
        if (!rawResults.length) return reply(`❌ *${toStylistUpper('No video found.')}*`);

        await sendMediaWithDetails(conn, mek, from, rawResults[0], "Video", "video");
    } catch (e) {
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        reply(`❌ Error: ${e.message}`);
    }
});

// ==================== 4. AUDIO / MP3 COMMAND ====================
cmd({
    pattern: "ytmp377",
    alias: ["mp3", "ytaudio"],
    use: '.ytmp3 <song name or url>',
    desc: "Search song/video, show details with photo, and download as Audio",
    category: "downloader",
    react: "🎧",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) return reply(`⚠️ *${toStylistUpper('Usage')}:* .ytmp3 <song name or url>`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });
        const rawResults = await resolveTargetMedia(query);
        if (!rawResults.length) return reply(`❌ *${toStylistUpper('No audio found.')}*`);

        await sendMediaWithDetails(conn, mek, from, rawResults[0], "Audio", "audio");
    } catch (e) {
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        reply(`❌ Error: ${e.message}`);
    }
});
