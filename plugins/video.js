import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);

cmd({
    pattern: "play675",
    alias: ["song", "audio", "ytplay"],
    use: '.play <song name>',
    desc: "Search and download audio/song using Azbry YTPlay API",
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

        const api = `https://api.azbry.com/api/download/ytplay?q=${encodeURIComponent(query)}`;
        const { data } = await axios.get(api, {
            timeout: 60000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'application/json, text/plain, */*'
            }
        });

        const resData = data?.result || data?.data || data;
        const downloadUrl = resData?.download || resData?.download_url || resData?.url;
        const title = resData?.title || query;
        const channel = resData?.channel || resData?.author || "Unknown";
        const duration = resData?.duration || "N/A";
        const thumbnail = resData?.thumbnail || "";

        if (!downloadUrl) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply("❌ Is gaane ka download link nahi mila.");
        }

        // 1. Pehle song ki details aur thumbnail photo bhejna
        let infoText = `> *KAMRAN-MD AUDIO PLAYER* 🎵\n\n`;
        infoText += `📌 *Title:* ${title}\n`;
        infoText += `👤 *Channel:* ${channel}\n`;
        infoText += `⏱️ *Duration:* ${duration}\n\n`;
        infoText += `_Audio file download ho rahi hai, barae meharbani intezar karein..._`;

        if (thumbnail) {
            try {
                await conn.sendMessage(from, { image: { url: thumbnail }, caption: infoText }, { quoted: mek });
            } catch {
                await conn.sendMessage(from, { text: infoText }, { quoted: mek });
            }
        } else {
            await conn.sendMessage(from, { text: infoText }, { quoted: mek });
        }

        // 2. Audio stream/buffer ko browser headers ke sath download karna
        const audioResponse = await axios.get(downloadUrl, {
            responseType: 'arraybuffer',
            timeout: 120000,
            maxContentLength: Infinity,
            maxBodyLength: Infinity,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': 'https://api.azbry.com/',
                'Accept': '*/*'
            }
        });

        const audioBuffer = Buffer.from(audioResponse.data);
        if (!audioBuffer || audioBuffer.length < 1024) {
            await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
            return reply("❌ Audio file empty ya corrupt aayi hai.");
        }

        // 3. Buffer se audio send karna
        await conn.sendMessage(from, {
            audio: audioBuffer,
            mimetype: 'audio/mpeg',
            fileName: `${title.replace(/[/\\?%*:|"<>]/g, '').trim()}.mp3`,
            ptt: false
        }, { quoted: mek });

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });

    } catch (e) {
        console.error("[AZBRY PLAY ERROR]", e);
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ Error: ${e.message}`);
    }
});
