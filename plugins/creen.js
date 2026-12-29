// plugins/ytsave.js
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import yts from 'yt-search';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);

function extractVideoId(input = '') {
    const text = String(input || '').trim();
    const m =
        text.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/|music\.youtube\.com\/watch\?[^#]*v=)([A-Za-z0-9_-]{11})/i) ||
        text.match(/^([A-Za-z0-9_-]{11})$/);
    return m ? m[1] : '';
}

function runYtDlp(args, timeoutMs = 300000) {
    return new Promise((resolve, reject) => {
        const attempts = [
            ['yt-dlp', args],
            ['python3', ['-m', 'yt_dlp', ...args]]
        ];

        const run = (index) => {
            if (index >= attempts.length) {
                return reject(new Error('yt-dlp not found. Install it with: pip install yt-dlp'));
            }

            const child = spawn(attempts[index][0], attempts[index][1]);
            let stdout = '';
            let stderr = '';
            let settled = false;

            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                child.kill();
                reject(new Error('yt-dlp timeout'));
            }, timeoutMs);

            child.stdout.on('data', (c) => { stdout += c; });
            child.stderr.on('data', (c) => { stderr += c; });

            child.on('error', () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                run(index + 1);
            });

            child.on('close', (code) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);

                if (code === 0) return resolve(stdout);
                if (/No module named|not found/i.test(stderr) && index + 1 < attempts.length) {
                    return run(index + 1);
                }
                const line = stderr.split('\n').map((x) => x.trim()).filter(Boolean).pop() || 'yt-dlp failed';
                reject(new Error(line.replace(/^ERROR:\s*/i, '').slice(0, 300)));
            });
        };

        run(0);
    });
}

async function resolveVideoId(input = '') {
    const directId = extractVideoId(input);
    if (directId) return directId;

    const query = String(input || '').trim();
    if (!query) return '';

    const res = await yts(query);
    const first = res?.videos?.[0];
    return first?.videoId || extractVideoId(first?.url || '');
}

async function getYtInfo(id) {
    const url = `https://www.youtube.com/watch?v=${id}`;
    const out = await runYtDlp(['-J', '--no-playlist', '--no-warnings', url], 120000);
    return JSON.parse(out);
}

function getQualities(data) {
    const heights = new Set();
    for (const f of data?.formats || []) {
        if (f.vcodec && f.vcodec !== 'none' && f.height) heights.add(Number(f.height));
    }
    return [...heights].sort((a, b) => b - a);
}

async function downloadWithYtDlp(id, kind, quality = 720, bitrate = 192) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytsave-'));
    const url = `https://www.youtube.com/watch?v=${id}`;

    try {
        const template = path.join(tmpDir, '%(title).80s.%(ext)s');
        let args;

        if (kind === 'mp4') {
            args = [
                '--no-playlist', '--no-warnings',
                '-f', `bv*[height<=${quality}][ext=mp4][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=${quality}][ext=mp4]+ba[ext=m4a]/b[height<=${quality}][ext=mp4]/bv*[height<=${quality}]+ba/b`,
                '--merge-output-format', 'mp4',
                '-o', template, url
            ];
        } else if (kind === 'mp3') {
            args = [
                '--no-playlist', '--no-warnings',
                '-x', '--audio-format', 'mp3',
                '--audio-quality', `${bitrate}K`,
                '-o', template, url
            ];
        } else {
            args = [
                '--no-playlist', '--no-warnings',
                '-f', 'ba[ext=m4a]/ba',
                '-o', template, url
            ];
        }

        await runYtDlp(args);

        const files = fs.readdirSync(tmpDir)
            .map((f) => path.join(tmpDir, f))
            .filter((f) => fs.statSync(f).size > 0);

        if (!files.length) throw new Error('Downloaded file is empty.');

        const made = files[0];
        const buffer = fs.readFileSync(made);
        const ext = path.extname(made).slice(1).toLowerCase() || (kind === 'mp4' ? 'mp4' : kind);
        return { buffer, ext, fileName: path.basename(made) };
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

function parseYtsaveArgs(rawText = '') {
    const parts = String(rawText || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { mode: 'help' };

    let mode = 'mp4';
    const first = parts[0].toLowerCase();
    if (['info', 'mp4', 'mp3', 'm4a', 'thumb', 'thumbnail'].includes(first)) {
        mode = first === 'thumbnail' ? 'thumb' : first;
        parts.shift();
    }

    let quality = 720;
    let bitrate = 192;
    const rest = [];

    for (const p of parts) {
        if (/^(144|240|360|480|720|1080)p?$/i.test(p)) {
            quality = Number(p.replace(/p$/i, ''));
        } else if (/^(128|192|256|320)k?$/i.test(p) && mode === 'mp3') {
            bitrate = Number(p.replace(/k$/i, ''));
        } else {
            rest.push(p);
        }
    }

    return { mode, query: rest.join(' ').trim(), quality, bitrate };
}

cmd({
    pattern: 'ytsave',
    alias: ['yts', 'ytdlp'],
    desc: 'YouTube info, thumbnail, MP4, MP3, and M4A downloader via yt-dlp + yt-search',
    category: 'downloader',
    react: '🎬',
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        const { mode, query, quality, bitrate } = parseYtsaveArgs(text);
        if (mode === 'help' || !query) {
            return reply(
                'Usage:\n' +
                '• .ytsave <url or name> [720p|480p|1080p]\n' +
                '• .ytsave mp3 <url or name> [192]\n' +
                '• .ytsave m4a <url or name>\n' +
                '• .ytsave info <url or name>\n' +
                '• .ytsave thumb <url or name>'
            );
        }

        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        const id = await resolveVideoId(query);
        if (!id) throw new Error('No YouTube video found.');

        const info = await getYtInfo(id);
        const title = info?.title || 'YouTube Media';
        const channel = info?.channel || info?.uploader || 'Unknown';
        const duration = info?.duration || 0;
        const thumb = info?.thumbnail || '';

        if (mode === 'info') {
            const qualities = getQualities(info).map((h) => `${h}p`);
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return reply(
                `*${title}*\n` +
                `• Channel: ${channel}\n` +
                `• Duration: ${duration}s\n` +
                `• Qualities: ${qualities.join(', ') || 'N/A'}\n` +
                `• URL: https://www.youtube.com/watch?v=${id}`
            );
        }

        if (mode === 'thumb') {
            const thumbs = (info?.thumbnails || []).filter((t) => t?.url);
            const best = thumbs.sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0]?.url || thumb;
            if (!best) throw new Error('Thumbnail not found.');
            await conn.sendMessage(from, { image: { url: best }, caption: `*${title}*` }, { quoted: mek });
            await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
            return;
        }

        const file = await downloadWithYtDlp(id, mode, quality, bitrate);

        if (mode === 'mp4') {
            await conn.sendMessage(from, {
                video: file.buffer,
                mimetype: 'video/mp4',
                fileName: file.fileName,
                caption: `*${title}*\nChannel: ${channel}\nQuality: ${quality}p`
            }, { quoted: mek });
        } else if (mode === 'mp3') {
            await conn.sendMessage(from, {
                audio: file.buffer,
                mimetype: 'audio/mpeg',
                fileName: file.fileName
            }, { quoted: mek });
        } else {
            await conn.sendMessage(from, {
                audio: file.buffer,
                mimetype: 'audio/mp4',
                fileName: file.fileName
            }, { quoted: mek });
        }

        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (err) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
        return reply(`❌ ${err?.message || err}`);
    }
});
