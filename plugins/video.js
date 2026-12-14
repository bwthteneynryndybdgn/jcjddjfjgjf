import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);

// Store temporary search sessions for user playlists if needed
const searchSessions = new Map();

cmd({
    pattern: "ytplay",
    alias: ["ytp", "play"],
    use: '.ytplay <song name / youtube link>',
    desc: "Search YouTube, show playlist (20 results), and download as Audio/Video Document",
    category: "downloader",
    react: "🎵",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const query = String(text || "").trim();
        if (!query) {
            return reply(`⚠️ *YT PLAY / DOWNLOADER*\n\nUsage:\n• .ytplay <song name> (Shows playlist of 20 tracks)\n• .ytplay <youtube link> (Direct downloads audio/video document)`);
        }

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        // Check if query is a direct YouTube link
        if (query.includes("youtu.be") || query.includes("youtube.com")) {
            await handleDirectDownload(conn, mek, from, query, reply);
            return;
        }

        // Step 1: Search YouTube Playlist / Results (up to 20 items)
        const searchApi = `https://api.azbry.com/api/search/yts?q=${encodeURIComponent(query)}`;
        const { data: searchRes } = await axios.get(searchApi, { timeout: 30000 });

        if (!searchRes || !searchRes.result || searchRes.result.length === 0) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply(`❌ Koyi video nahi mili is query ke liye.`);
        }

        const results = searchRes.result.slice(0, 20); // Top 20 list
        searchSessions.set(from, results);

        let listText = `> *KAMRAN-MD YOUTUBE PLAYLIST (20 RESULTS)* 🎶\n\n`;
        listText += `🔍 *Query:* ${query}\n\n`;

        results.forEach((item, index) => {
            listText += `*${index + 1}.* ${item.title}\n`;
            listText += `⏱️ *Duration:* ${item.duration || 'N/A'} | 👁️ *Views:* ${item.views || 'N/A'}\n`;
            listText += `🔗 ${item.url}\n\n`;
        });

        listText += `_Aap kisi bhi video ko download karne ke liye uska link ya phir dobara command ke sath URL dein, maslan:_\n`;
        listText += `• `.ytmp3 <youtube_url>` (Audio Document)\n`;
        listText += `• `.ytmp4 <youtube_url>` (Video Document)`;

        await conn.sendMessage(from, { text: listText }, { quoted: mek });
        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });

    } catch (e) {
        console.error("[YTPLAY ERROR]", e);
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ Error: ${e.message}`);
    }
});

// ==================== YTMP3 AUDIO DOCUMENT COMMAND ====================
cmd({
    pattern: "ytmp3",
    alias: ["yta", "playaudio"],
    use: '.ytmp3 <youtube link>',
    desc: "Download YouTube audio as Document file",
    category: "downloader",
    react: "🎧",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const url = String(text || "").trim();
        if (!url) return reply(`⚠️ Please provide a YouTube link!\nExample: .ytmp3 https://youtu.be/...`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const api = `https://api.azbry.com/api/download/ytmp3?url=${encodeURIComponent(url)}`;
        const { data } = await axios.get(api, { timeout: 40000 });

        if (!data || !data.success || !data.result || !data.result.download) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply(`❌ Audio download link fetch karne mein nakami hui.`);
        }

        const resData = data.result;
        let caption = `> *KAMRAN-MD AUDIO DOWNLOADER* 🎧\n\n`;
        caption += `📌 *Title:* ${resData.title}\n`;
        caption += `👤 *Channel:* ${resData.channel || 'Unknown'}\n`;
        caption += `⏱️ *Duration:* ${resData.duration || 'N/A'}\n\n`;
        caption += `_Aapka audio document bheja ja raha hai..._`;

        // Send thumbnail info first if available
        if (resData.thumbnail) {
            await conn.sendMessage(from, { image: { url: resData.thumbnail }, caption: caption }, { quoted: mek });
        }

        // Send as Document
        await conn.sendMessage(from, {
            document: { url: resData.download },
            mimetype: 'audio/mpeg',
            fileName: `${resData.title.replace(/[/\\?%*:|"<>]/g, '')}.mp3`,
            caption: `🎵 ${resData.title}`
        }, { quoted: mek });

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (e) {
        console.error("[YTMP3 ERROR]", e);
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ Error: ${e.message}`);
    }
});

// ==================== YTMP4 VIDEO DOCUMENT COMMAND ====================
cmd({
    pattern: "ytmp4",
    alias: ["ytv", "playvideo"],
    use: '.ytmp4 <youtube link>',
    desc: "Download YouTube video as Document file",
    category: "downloader",
    react: "📥",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const url = String(text || "").trim();
        if (!url) return reply(`⚠️ Please provide a YouTube link!\nExample: .ytmp4 https://youtu.be/...`);

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const api = `https://api.azbry.com/api/download/ytmp4?url=${encodeURIComponent(url)}`;
        const { data } = await axios.get(api, { timeout: 40000 });

        if (!data || !data.success || !data.result || !data.result.download) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply(`❌ Video download link fetch karne mein nakami hui.`);
        }

        const resData = data.result;
        let caption = `> *KAMRAN-MD VIDEO DOWNLOADER* 📥\n\n`;
        caption += `📌 *Title:* ${resData.title}\n`;
        caption += `👤 *Author:* ${resData.author || 'Unknown'}\n`;
        caption += `📺 *Quality:* ${resData.quality || '720p'}\n`;
        caption += `⏱️ *Duration:* ${resData.duration || 'N/A'}\n\n`;
        caption += `_Aapka video document bheja ja raha hai..._`;

        // Send thumbnail info first if available
        if (resData.thumbnail) {
            await conn.sendMessage(from, { image: { url: resData.thumbnail }, caption: caption }, { quoted: mek });
        }

        // Send as Document
        await conn.sendMessage(from, {
            document: { url: resData.download },
            mimetype: 'video/mp4',
            fileName: `${resData.title.replace(/[/\\?%*:|"<>]/g, '')}.mp4`,
            caption: `🎬 ${resData.title}`
        }, { quoted: mek });

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (e) {
        console.error("[YTMP4 ERROR]", e);
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ Error: ${e.message}`);
    }
});

// Helper function for direct download handler inside ytplay
async function handleDirectDownload(conn, mek, from, url, reply) {
    try {
        const api = `https://api.azbry.com/api/download/ytmp4?url=${encodeURIComponent(url)}`;
        const { data } = await axios.get(api, { timeout: 40000 });

        if (!data || !data.success || !data.result) {
            return reply(`❌ Video fetch karne mein nakami hui.`);
        }

        const resData = data.result;
        await conn.sendMessage(from, {
            document: { url: resData.download },
            mimetype: 'video/mp4',
            fileName: `${resData.title.replace(/[/\\?%*:|"<>]/g, '')}.mp4`,
            caption: `🎬 ${resData.title}`
        }, { quoted: mek });

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        reply(`❌ Direct download error: ${err.message}`);
    }
}
