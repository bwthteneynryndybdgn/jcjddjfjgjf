// plugins/lens.js
import { fileURLToPath } from 'url';
import fs from 'fs';
import os from 'os';
import path from 'path';
import axios from 'axios';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);
const BASE = 'https://lens.google.com';

const HEAD = {
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    'accept-language': 'en-US,en;q=0.9',
    referer: BASE
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(config, tries = 3) {
    for (let i = 1; ; i++) {
        let res;
        try {
            res = await axios({
                timeout: 25000,
                headers: HEAD,
                validateStatus: () => true,
                ...config
            });
        } catch (err) {
            if (i >= tries) throw err;
            await sleep(i * 1000);
            continue;
        }

        if (![429, 502, 503, 504].includes(res.status) || i >= tries) return res;

        const wait = Number(res.headers?.['retry-after']) * 1000 || i * 1500;
        if (wait > 10000) return res;
        await sleep(wait);
    }
}

async function lensUrlFromImageUrl(imageUrl) {
    const res = await request({
        url: `${BASE}/uploadbyurl`,
        params: { url: imageUrl },
        maxRedirects: 0
    });

    const location = res?.headers?.location;
    if (!location) throw new Error(`Lens redirect missing (HTTP ${res.status}).`);
    return location;
}

async function lensUrlFromBuffer(buffer, filename = 'image.jpg', mime = 'image/jpeg') {
    const fd = new FormData();
    fd.append('encoded_image', new Blob([buffer], { type: mime }), filename);
    fd.append('image_content', '');
    fd.append('processed_image_dimensions', '0,0');

    const res = await request({
        method: 'post',
        url: `${BASE}/v3/upload?stcs=${Date.now()}`,
        data: fd,
        maxRedirects: 0
    });

    const location = res?.headers?.location;
    if (!location) throw new Error(`Lens upload redirect missing (HTTP ${res.status}).`);
    return location;
}

async function loadPuppeteer() {
    for (const pkg of ['puppeteer-core', 'puppeteer']) {
        try {
            const mod = await import(pkg);
            return mod?.default || mod;
        } catch {}
    }
    return null;
}

async function renderResults(resultsUrl, limit = 15) {
    const puppeteer = await loadPuppeteer();
    if (!puppeteer) {
        return {
            title: 'Google Lens',
            matches: [],
            linkOnly: true,
            note: 'puppeteer-core/puppeteer not installed; open the link below.'
        };
    }

    const candidates = [
        process.env.PUPPETEER_EXECUTABLE_PATH,
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable'
    ].filter(Boolean);

    const executablePath = candidates.find((p) => fs.existsSync(p));
    let browser;

    try {
        browser = await puppeteer.launch({
            ...(executablePath ? { executablePath } : {}),
            headless: true,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-gpu',
                '--no-zygote'
            ]
        });

        const page = await browser.newPage();
        await page.setUserAgent(HEAD['user-agent']);
        await page.goto(resultsUrl, { waitUntil: 'networkidle2', timeout: 40000 });
        await sleep(3000);

        const data = await page.evaluate((max) => {
            const seen = new Set();
            const matches = [];

            for (const a of document.querySelectorAll('a[href]')) {
                const href = a.href;
                if (
                    !/^https?:/.test(href) ||
                    /google\.|gstatic\.|youtube\.com\/redirect/.test(href) ||
                    seen.has(href)
                ) continue;
                seen.add(href);
                const img = a.querySelector('img');
                matches.push({
                    title: (a.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160),
                    url: href,
                    image: img?.src || ''
                });
                if (matches.length >= max) break;
            }

            return {
                title: document.title,
                text: (document.body?.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000),
                matches: matches.filter((x) => x.title || x.image)
            };
        }, limit);

        if (/consent|captcha|unusual traffic/i.test(data.text)) {
            throw new Error(`Blocked by Google consent/captcha. Link: ${resultsUrl}`);
        }

        return data;
    } finally {
        if (browser) await browser.close().catch(() => {});
    }
}

function parseLensArgs(input = '') {
    const parts = String(input || '').trim().split(/\s+/).filter(Boolean);
    const linkOnly = parts.includes('--link');
    const limitIdx = parts.findIndex((p) => p === '--limit');
    const limit = limitIdx > -1 ? Math.min(Math.max(Number(parts[limitIdx + 1]) || 15, 1), 30) : 15;

    const filtered = parts.filter((p, i) => {
        if (p === '--link' || p === '--limit') return false;
        if (limitIdx > -1 && i === limitIdx + 1) return false;
        return true;
    });

    const sub = (filtered[0] || '').toLowerCase();
    if (sub === 'results' && filtered[1]) {
        return { mode: 'results', target: filtered[1], linkOnly, limit };
    }

    const url = filtered.find((p) => /^https?:\/\//i.test(p)) || '';
    return { mode: url ? 'url' : 'quoted', target: url, linkOnly, limit };
}

cmd({
    pattern: 'lens',
    alias: ['googlelens', 'glens'],
    desc: 'Reverse image search with Google Lens',
    category: 'search',
    react: '🔍',
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    const tmpPath = path.join(os.tmpdir(), `lens_${Date.now()}.jpg`);

    try {
        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        const { mode, target, linkOnly, limit } = parseLensArgs(text);

        let resultsUrl = '';
        if (mode === 'results') {
            if (!/^https:\/\/www\.google\.[^/]+\/search\?/.test(target)) {
                throw new Error('Invalid Google Lens results URL.');
            }
            resultsUrl = target;
        } else if (mode === 'url') {
            resultsUrl = await lensUrlFromImageUrl(target);
        } else {
            const q = m?.quoted;
            const mime = q?.mime || q?.mimetype || '';
            const isMedia = /image|webp/i.test(mime) || Boolean(q?.message?.imageMessage || q?.message?.stickerMessage);
            if (!q || !isMedia) {
                return reply('Usage: Reply to an image/sticker with `.lens` or pass an image URL: `.lens <url>`');
            }
            const buf = await q.download();
            if (!buf?.length) throw new Error('Failed to download quoted media.');
            const ext = /webp/i.test(mime) ? 'webp' : /png/i.test(mime) ? 'png' : 'jpg';
            const contentType = ext === 'webp' ? 'image/webp' : ext === 'png' ? 'image/png' : 'image/jpeg';
            fs.writeFileSync(tmpPath, buf);
            resultsUrl = await lensUrlFromBuffer(buf, `lens.${ext}`, contentType);
        }

        if (linkOnly) {
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return reply(`🔍 *Google Lens Link*\n${resultsUrl}`);
        }

        const data = await renderResults(resultsUrl, limit);
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});

        if (data.linkOnly || !data.matches?.length) {
            return reply(
                `🔍 *Google Lens*\n` +
                `• Link: ${resultsUrl}\n` +
                `• Note: ${data.note || 'No rendered matches returned.'}`
            );
        }

        const lines = data.matches
            .slice(0, 10)
            .map((item, i) => `${i + 1}. *${item.title || 'Match'}*\n${item.url}`)
            .join('\n\n');

        return reply(`🔍 *Google Lens Results* (${data.matches.length})\n\n${lines}\n\nLink: ${resultsUrl}`);
    } catch (err) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
        return reply(`❌ ${err?.message || err}`);
    } finally {
        try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
    }
});
