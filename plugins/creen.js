// plugins/allindown.js
import { fileURLToPath } from 'url';
import axios from 'axios';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);

const BASE_URL = 'https://rizzuy.web.id';
const EP_INFO = `${BASE_URL}/api/tools/downloader/info`;
const EP_SEARCH = `${BASE_URL}/api/tools/downloader/search`;
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Mobile Safari/537.36';

const RATE_INFO_MS = 5500;
const RATE_SEARCH_MS = 2000;
let lastInfoAt = 0;
let lastSearchAt = 0;

const SEARCH_SOURCES = ['spotify', 'youtube', 'applemusic', 'tiktok', 'sfile'];

function buildHeaders() {
    return {
        'user-agent': UA,
        'accept': '*/*',
        'accept-language': 'en-US,en;q=0.9',
        'content-type': 'application/json',
        'origin': BASE_URL,
        'referer': `${BASE_URL}/tools/alldownloader`,
        'sec-ch-ua': '"Google Chrome";v="161", "Chromium";v="161", "Not;A=Brand";v="24"',
        'sec-ch-ua-mobile': '?1',
        'sec-ch-ua-platform': '"Android"',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
    };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function throttleInfo() {
    const elapsed = Date.now() - lastInfoAt;
    if (elapsed < RATE_INFO_MS) await sleep(RATE_INFO_MS - elapsed);
    lastInfoAt = Date.now();
}

async function throttleSearch() {
    const elapsed = Date.now() - lastSearchAt;
    if (elapsed < RATE_SEARCH_MS) await sleep(RATE_SEARCH_MS - elapsed);
    lastSearchAt = Date.now();
}

function decodeForceDownloadUrl(forceUrl) {
    try {
        const u = new URL(forceUrl);
        const b64 = u.searchParams.get('url');
        if (!b64) return null;
        return Buffer.from(b64, 'base64').toString('utf8');
    } catch {
        return null;
    }
}

function extractDirectUrls(data) {
    if (!Array.isArray(data?.options)) return [];
    return data.options
        .filter((o) => o?.directUrl)
        .map((o) => ({
            id: o.id,
            kind: o.kind,
            label: o.label,
            ext: o.ext,
            directUrl: o.directUrl,
            decodedCdnUrl: decodeForceDownloadUrl(o.directUrl),
        }));
}

async function fetchInfo(url) {
    await throttleInfo();
    const res = await axios.post(
        EP_INFO,
        { url },
        { headers: buildHeaders(), validateStatus: () => true, timeout: 40000 }
    );

    const body = res?.data;
    if (!body?.ok) {
        throw new Error(body?.error || `Info failed (HTTP ${res.status})`);
    }

    const data = body.data || {};
    return {
        ...data,
        directUrls: extractDirectUrls(data),
    };
}

async function fetchSearch(query, source = 'spotify') {
    const src = SEARCH_SOURCES.includes(source) ? source : 'spotify';
    await throttleSearch();
    const res = await axios.post(
        EP_SEARCH,
        { query, source: src },
        { headers: buildHeaders(), validateStatus: () => true, timeout: 30000 }
    );

    const body = res?.data;
    if (!body?.ok) {
        throw new Error(body?.error || `Search failed (HTTP ${res.status})`);
    }

    return {
        source: body.data?.source || src,
        results: Array.isArray(body.data?.results) ? body.data.results : [],
    };
}

async function fetchBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        headers: { 'User-Agent': UA },
    });
    const buf = Buffer.from(res.data);
    return buf.length > 0 ? buf : null;
}

function parseInput(rawText = '') {
    const parts = String(rawText || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { mode: 'help' };

    const cmdName = parts[0].toLowerCase();
    if (cmdName === 'decode' && parts[1]) {
        return { mode: 'decode', url: parts[1] };
    }
    if (cmdName === 'info' && parts[1]) {
        return { mode: 'info', url: parts[1] };
    }
    if (/^https?:\/\//i.test(cmdName)) {
        return { mode: 'info', url: cmdName };
    }
    if (cmdName === 'multi' || cmdName === 'search-multi') {
        const query = parts.slice(1).join(' ').trim();
        return { mode: 'multi', query };
    }
    if (cmdName === 'search') {
        const last = parts[parts.length - 1]?.toLowerCase();
        const hasSource = SEARCH_SOURCES.includes(last) && parts.length > 2;
        const source = hasSource ? last : 'spotify';
        const query = (hasSource ? parts.slice(1, -1) : parts.slice(1)).join(' ').trim();
        return { mode: 'search', query, source };
    }

    const last = parts[parts.length - 1]?.toLowerCase();
    const hasSource = SEARCH_SOURCES.includes(last) && parts.length > 1;
    const source = hasSource ? last : 'spotify';
    const query = (hasSource ? parts.slice(0, -1) : parts).join(' ').trim();
    return { mode: 'search', query, source };
}

cmd({
    pattern: 'allindown',
    alias: ['aid', 'alldown'],
    desc: 'All-in-one media info, download, and multi-source search',
    category: 'downloader',
    react: '📦',
    filename: __filename,
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const parsed = parseInput(text);

        if (parsed.mode === 'help') {
            return reply(
                'Usage:\n' +
                '• .allindown <url>\n' +
                '• .allindown info <url>\n' +
                '• .allindown search <query> [spotify|youtube|applemusic|tiktok|sfile]\n' +
                '• .allindown multi <query>\n' +
                '• .allindown decode <forceUrl>'
            );
        }

        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});

        if (parsed.mode === 'decode') {
            const decoded = decodeForceDownloadUrl(parsed.url);
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return reply(`🔓 *Decoded URL*\n${decoded || 'Could not decode URL.'}`);
        }

        if (parsed.mode === 'info') {
            const info = await fetchInfo(parsed.url);
            const caption =
                `*${info.title || 'Media Info'}*\n` +
                `Platform: ${info.platform || 'N/A'}\n` +
                `Uploader: ${info.uploader || 'N/A'}\n` +
                `Duration: ${info.durationLabel || info.duration || 'N/A'}`;

            const bestAudio = info.directUrls.find((o) => /mp3|m4a|audio/i.test(`${o.kind} ${o.ext}`));
            const bestVideo = info.directUrls.find((o) => /mp4|video/i.test(`${o.kind} ${o.ext}`));
            const chosen = bestVideo || bestAudio || info.directUrls[0];

            if (chosen?.directUrl) {
                const mediaUrl = chosen.decodedCdnUrl || chosen.directUrl;
                const buf = await fetchBuffer(mediaUrl).catch(() => null);
                const isAudio = /mp3|m4a|audio/i.test(`${chosen.kind} ${chosen.ext}`);

                if (isAudio) {
                    await conn.sendMessage(from, {
                        audio: buf || { url: mediaUrl },
                        mimetype: 'audio/mpeg',
                        ptt: false,
                    }, { quoted: mek });
                } else {
                    await conn.sendMessage(from, {
                        video: buf || { url: mediaUrl },
                        mimetype: 'video/mp4',
                        caption: `${caption}\nFormat: ${chosen.label || chosen.ext || 'MP4'}`,
                    }, { quoted: mek });
                }
                await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
                return;
            }

            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return reply(caption);
        }

        if (parsed.mode === 'multi') {
            if (!parsed.query) throw new Error('Query is required.');
            const sources = ['spotify', 'youtube', 'applemusic'];
            const sections = [];

            for (const src of sources) {
                try {
                    const res = await fetchSearch(parsed.query, src);
                    const top = res.results.slice(0, 3).map((r, i) => `${i + 1}. ${r.title || r.name || 'Result'}`);
                    sections.push(`*${src.toUpperCase()}* (${res.results.length})\n${top.join('\n') || 'No results'}`);
                } catch (err) {
                    sections.push(`*${src.toUpperCase()}*\nError: ${err?.message || err}`);
                }
            }

            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return reply(`🔎 *Multi Search:* ${parsed.query}\n\n${sections.join('\n\n')}`);
        }

        if (!parsed.query) throw new Error('Query is required.');
        const res = await fetchSearch(parsed.query, parsed.source);
        const lines = res.results.slice(0, 10).map((item, idx) => {
            const title = item.title || item.name || 'Untitled';
            const artist = item.artist || item.channel || item.uploader || '';
            const duration = item.duration || item.durationLabel || '';
            const link = item.url || item.link || '';
            return `${idx + 1}. *${title}*${artist ? ` — ${artist}` : ''}${duration ? ` (${duration})` : ''}${link ? `\n${link}` : ''}`;
        });

        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
        return reply(`🔎 *${res.source.toUpperCase()} Search:* ${parsed.query}\n\n${lines.join('\n\n') || 'No results found.'}`);
    } catch (err) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
        return reply(`❌ ${err?.message || err}`);
    }
});
