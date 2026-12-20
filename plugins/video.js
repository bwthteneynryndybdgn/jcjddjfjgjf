import { fileURLToPath } from 'url';
import { cmd } from '../command.js';
import axios from 'axios';
import yts from 'yt-search';

const __filename = fileURLToPath(import.meta.url);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const XRINA_BASE = 'https://apiii-xrina.my.id/download/ytmp4';

const fmtSize = (s) => {
    if (!s) return '-';
    return String(s).replace(/^≈\s*/, '');
};

async function fetchYtmp4(url) {
    const res = await axios.get(XRINA_BASE, {
        params: { url },
        timeout: 40000,
        headers: { 'User-Agent': UA, 'Accept': 'application/json' },
        validateStatus: () => true
    });

    if (res.status !== 200 || !res.data) {
        throw new Error(`API error (HTTP ${res.status})`);
    }

    const j = res.data;
    if (j.status === false || j.success === false || j.error) {
        throw new Error(j.message || j.error || 'API ne error return kiya');
    }

    const d = j.data || j.result || j;
    if (!d || (!d.download_url && !d.url && !Array.isArray(d.formats))) {
        throw new Error('Video download link API response mein nahi mila');
    }

    return d;
}

function pickFormat(data, quality) {
    const formats = Array.isArray(data.formats) ? data.formats : [];

    const videos = formats.filter((f) => {
        if (!f || !f.url) return false;
        const kind = String(f.kind || '').toLowerCase();
        return kind !== 'audio-only';
    });

    if (quality) {
        const q = String(quality).toLowerCase().replace(/p$/, '');
        const byLabel = videos.find((f) => String(f.label || '').toLowerCase().includes(`${q}p`));
        if (byLabel) return byLabel;
    }

    const mp4 = videos.find((f) => /mp4/i.test(f.label || ''));
    if (mp4) return mp4;

    if (videos[0]) return videos[0];

    const directUrl = data.download_url || data.url || data.link;
    if (directUrl) {
        return {
            url: directUrl,
            label: data.quality || 'MP4',
            size: data.size || '-'
        };
    }

    return null;
}

function buildFormatsText(data) {
    const formats = Array.isArray(data.formats) ? data.formats : [];
    const videos = formats.filter((f) => f && f.url && String(f.kind || '').toLowerCase() !== 'audio-only');

    if (!videos.length) return '';

    const lines = ['', '📦 *Available Qualities:*'];
    videos.slice(0, 8).forEach((f) => {
        lines.push(`• ${f.label || '-'}`);
    });
    if (videos.length > 8) lines.push(`• ... aur ${videos.length - 8} mazeed`);
    lines.push('', `_Example:_ \`.ytmp4 <url> 720\``);
    return lines.join('\n');
}

cmd({
    pattern: "video",
    alias: ["ytv", "ytmp4api"],
    use: '.ytmp4 <youtube link or search> [quality]',
    desc: "Download YouTube MP4 video with quality selection via Xrina API",
    category: "downloader",
    react: "🎬",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const rawText = String(text || '').trim();
        if (!rawText) {
            return reply(
                `🎬 *KAMRAN-MD YTMP4 DOWNLOADER*\n\n` +
                `📌 *Usage:*\n` +
                `• .ytmp4 <link or name> [quality]\n` +
                `💡 *Examples:*\n` +
                `• .ytmp4 https://youtu.be/xxxx\n` +
                `• .ytmp4 https://youtu.be/xxxx 720`
            );
        }

        const parts = rawText.split(/\s+/);
        let targetUrl = parts[0];
        let qualityArg = null;
        let ytMeta = null;

        if (/^https?:\/\//i.test(targetUrl)) {
            if (!/youtube\.com|youtu\.be/i.test(targetUrl)) {
                return reply('❌ *Invalid Link:* Baraye meharbani sahi YouTube ya Shorts link dein.');
            }
            qualityArg = parts[1] || null;
        } else {
            const lastPart = parts[parts.length - 1];
            const hasQuality = parts.length > 1 && /^\d{3,4}p?$/i.test(lastPart);
            const searchQuery = hasQuality ? parts.slice(0, -1).join(' ') : rawText;
            qualityArg = hasQuality ? lastPart : null;

            const searchRes = await yts(searchQuery);
            ytMeta = searchRes?.videos?.[0] || null;
            if (!ytMeta?.url) {
                return reply('❌ Is naam se koyi YouTube video nahi mili.');
            }
            targetUrl = ytMeta.url;
        }

        try { await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }); } catch (_) {}

        let waitMsg = null;
        try {
            waitMsg = await conn.sendMessage(
                from,
                { text: '> *KAMRAN-MD YTMP4* 🎬\n\n_Video process ho rahi hai, barae meharbani intezar karein..._' },
                { quoted: mek }
            );
        } catch (_) {}

        const data = await fetchYtmp4(targetUrl);
        const chosen = pickFormat(data, qualityArg);

        if (!chosen || !chosen.url) {
            throw new Error('Video format available nahi hai');
        }

        const title = data.title || ytMeta?.title || 'YouTube Video';
        const safeTitle = String(title).replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 60) || 'video';
        const isWebm = /webm/i.test(chosen.label || '') || /webm/i.test(chosen.url || '');
        const ext = isWebm ? 'webm' : 'mp4';
        const mimetype = isWebm ? 'video/webm' : 'video/mp4';
        const thumbnail = data.thumbnail || ytMeta?.thumbnail || ytMeta?.image || '';
        const formatsText = buildFormatsText(data);

        if (waitMsg?.key?.id) {
            try { await conn.sendMessage(from, { delete: waitMsg.key }); } catch (_) {}
        }

        const caption =
            `🎬 *KAMRAN-MD YTMP4 DOWNLOADER*\n\n` +
            `📌 *Title:* ${title}\n` +
            `📺 *Quality:* ${chosen.label || '-'}\n` +
            `📦 *Size:* ${fmtSize(chosen.size)}\n` +
            `✨ *Requested by:* ${m.pushName || 'User'}` +
            formatsText;

        if (thumbnail) {
            try {
                await conn.sendMessage(from, { image: { url: thumbnail }, caption }, { quoted: mek });
            } catch (_) {}
        }

        try {
            await conn.sendMessage(from, {
                video: { url: chosen.url },
                caption,
                fileName: `${safeTitle}.${ext}`,
                mimetype
            }, { quoted: mek });
        } catch (_) {
            try {
                await conn.sendMessage(from, {
                    document: { url: chosen.url },
                    fileName: `${safeTitle}.${ext}`,
                    mimetype,
                    caption
                }, { quoted: mek });
            } catch (e2) {
                const fallback = data.download_url || data.url || (data.formats?.[0]?.url);
                if (fallback) {
                    await conn.sendMessage(from, {
                        text: `${caption}\n\n📥 *Direct Link:*\n${fallback}`
                    }, { quoted: mek });
                } else {
                    throw e2;
                }
            }
        }

        try { await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }); } catch (_) {}

    } catch (e) {
        console.error('[YTMP4 ERROR]', e);
        try { await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }); } catch (_) {}
        return reply(`❌ *YTMP4 Failed:*\n${e.message || 'Server error'}`);
    }
});
