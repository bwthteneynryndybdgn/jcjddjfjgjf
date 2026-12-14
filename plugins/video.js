import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);

// Store active search selections for users: { senderJid: [ { title, url, videoId }, ... ] }
const userPlaylists = new Map();

// ==================== MAIN YTPLAY & SELECTION HANDLER ====================
cmd({
    on: "body"
}, async (conn, mek, m, { from, body, sender }) => {
    try {
        if (!body) return;
        const text = body.trim();

        // Check if user has an active playlist session and replied with a number (1-20)
        if (userPlaylists.has(sender) && /^\d+$/.test(text)) {
            const index = parseInt(text) - 1;
            const playlist = userPlaylists.get(sender);

            if (index >= 0 && index < playlist.length) {
                const selectedVideo = playlist[index];
                userPlaylists.delete(sender); // Clear session after selection

                let promptMsg = `> *KAMRAN-MD DOWNLOAD MANAGER* 📥\n\n`;
                promptMsg += `📌 *Selected:* ${selectedVideo.title}\n`;
                promptMsg += `🔗 *URL:* ${selectedVideo.url}\n\n`;
                promptMsg += `Ab aapko yeh kis format mein chahiye? Niche diye gaye commands use karein:\n\n`;
                promptMsg += `🎵 `.ytmp3 ${selectedVideo.url}` (Audio Document)\n`;
                promptMsg += `🎬 `.ytmp4 ${selectedVideo.url}` (Video Document)`;

                await conn.sendMessage(from, { text: promptMsg }, { quoted: mek });
                return;
            }
        }
    } catch (err) {
        console.error("Selection Handler Error:", err);
    }
});

// ==================== SEARCH & PLAYLIST COMMAND ====================
cmd({
    pattern: "ytplay",
    alias: ["ytp", "play77"],
    use: '.ytplay <song name>',
    desc: "Search YouTube, show playlist (20 results), then choose format",
    category: "downloader",
    react: "🎵",
    filename: __filename
},
async (conn, mek, m, { from, text, reply, sender }) => {
    try {
        const query = String(text || "").trim();
        if (!query) {
            return reply(`⚠️ *YT PLAY*\n\nUsage:\n• .ytplay <song name>\nMisal ke tor par: .ytplay Song pal`);
        }

        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        // Fetch search results (20 playlist items)
        const searchApi = `https://api.azbry.com/api/search/yts?q=${encodeURIComponent(query)}`;
        const { data: searchRes } = await axios.get(searchApi, { timeout: 30000 });

        if (!searchRes || !searchRes.result || searchRes.result.length === 0) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply(`❌ Koyi video nahi mili is query ke liye.`);
        }

        const results = searchRes.result.slice(0, 20); // Top 20 list
        userPlaylists.set(sender, results); // Save session for this user

        let listText = `> *KAMRAN-MD YOUTUBE PLAYLIST (20 RESULTS)* 🎶\n\n`;
        listText += `🔍 *Query:* ${query}\n\n`;

        results.forEach((item, index) => {
            listText += `*${index + 1}.* ${item.title}\n`;
            listText += `⏱️ *Duration:* ${item.duration || 'N/A'} | 👁️ *Views:* ${item.views || 'N/A'}\n\n`;
        });

        listText += `_Apni pasand ka number reply karein (misal ke tor par: **1** se **20** tak), uske baad aapko Audio ya Video Document ka option mil jayega!_`;

        await conn.sendMessage(from, { text: listText }, { quoted: mek });
        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });

    } catch (e) {
        console.error("[YTPLAY ERROR]", e);
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ Error: ${e.message}`);
    }
});

// ==================== YTMP3 AUDIO DOCUMENT DOWNLOAD ====================
cmd({
    pattern: "ytmp377",
    alias: ["yta", "audiodoc"],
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
        let caption = `> *KAMRAN-MD AUDIO DOCUMENT* 🎧\n\n`;
        caption += `📌 *Title:* ${resData.title}\n`;
        caption += `👤 *Channel:* ${resData.channel || 'Unknown'}\n`;
        caption += `⏱️ *Duration:* ${resData.duration || 'N/A'}\n\n`;
        caption += `_Aapka audio document bheja ja raha hai..._`;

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

// ==================== YTMP4 VIDEO DOCUMENT DOWNLOAD ====================
cmd({
    pattern: "ytmp4",
    alias: ["ytv", "videodoc"],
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
        let caption = `> *KAMRAN-MD VIDEO DOCUMENT* 📥\n\n`;
        caption += `📌 *Title:* ${resData.title}\n`;
        caption += `👤 *Author:* ${resData.author || 'Unknown'}\n`;
        caption += `📺 *Quality:* ${resData.quality || '720p'}\n`;
        caption += `⏱️ *Duration:* ${resData.duration || 'N/A'}\n\n`;
        caption += `_Aapka video document bheja ja raha hai..._`;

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
