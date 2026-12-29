// plugins/deevid.js
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import axios from 'axios';
import config from '../config.js';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);

const SITE = 'https://deevid.ai';
const API = 'https://api.deevid.ai';
const AGENTS = 'https://agents.deevid.ai';
const BUDGET = 90000;

const HEAD = {
    'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
    'accept-language': 'en-US,en;q=0.9',
    origin: SITE,
    referer: SITE + '/'
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const retryAfter = (value, fallback) => {
    if (!value) return fallback;
    const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    return Number.isFinite(ms) && ms > 0 ? ms : fallback;
};

let configCache = null;

async function request(reqConfig, deadline = Date.now() + BUDGET) {
    const method = (reqConfig.method || 'get').toLowerCase();
    const tries = ['get', 'head'].includes(method) || reqConfig.retry === true ? 3 : 1;

    for (let i = 1; ; i++) {
        const left = deadline - Date.now();
        if (left <= 0) throw new Error('Request timeout');

        const wait = i * 1000;
        let res;

        try {
            res = await axios({
                validateStatus: () => true,
                ...reqConfig,
                timeout: Math.min(30000, left),
                headers: { ...HEAD, ...reqConfig.headers }
            });
        } catch (err) {
            if (i >= tries || Date.now() + wait >= deadline) throw err;
            await sleep(wait);
            continue;
        }

        if (![429, 502, 503, 504].includes(res.status) || i >= tries) return res;

        const delay = retryAfter(res.headers?.['retry-after'], wait);
        if (Date.now() + delay >= deadline) return res;
        await sleep(delay);
    }
}

function unwrap(res, label) {
    const body = res?.data || {};
    if (res.status === 401) {
        throw new Error(`${label}: HTTP 401 Unauthorized (set DEEVID_TOKEN in config/env)`);
    }
    if (res.status !== 200 || !body.data || body.data.data === undefined) {
        throw new Error(`${label}: HTTP ${res.status} ${body.message || 'Unknown response'}`);
    }
    return body.data.data;
}

async function getJson(url, label, deadline, headers = {}) {
    const res = await request({ url, headers: { accept: 'application/json', ...headers } }, deadline);
    return unwrap(res, label);
}

async function getConfig(deadline) {
    if (configCache) return configCache;
    configCache = await getJson(`${API}/generation/config/v2`, 'config', deadline);
    return configCache;
}

function getToken() {
    return String(config?.DEEVID_TOKEN || process.env.DEEVID_TOKEN || '').trim();
}

function parseCommandInput(input = '') {
    const parts = String(input || '').trim().split(/\s+/).filter(Boolean);
    const action = (parts[0] || 'models').toLowerCase();
    const flags = {};
    const rest = [];

    for (let i = 1; i < parts.length; i++) {
        const p = parts[i];
        if (p.startsWith('--')) {
            const eq = p.indexOf('=');
            if (eq > -1) {
                flags[p.slice(2, eq)] = p.slice(eq + 1);
            } else if (parts[i + 1] && !parts[i + 1].startsWith('--')) {
                flags[p.slice(2)] = parts[++i];
            } else {
                flags[p.slice(2)] = true;
            }
        } else {
            rest.push(p);
        }
    }

    return { action, query: rest.join(' ').trim(), flags };
}

async function runAction(action, query, flags) {
    const deadline = Date.now() + BUDGET;
    const token = getToken();
    const authHeaders = token ? { authorization: `Bearer ${token}` } : {};

    switch (action) {
        case 'models': {
            const cfg = await getConfig(deadline);
            const type = String(flags.type || query || '').trim().toLowerCase();
            let items = cfg.models || [];
            if (type && type !== 'all') items = items.filter((m) => m.type === type);
            const names = items.slice(0, 25).map((m) => `• ${m.model} (${m.type}) — ${m.label || ''}`);
            return `🤖 *Deevid Models* (${items.length})\n\n${names.join('\n') || 'None'}`;
        }

        case 'capabilities': {
            const cfg = await getConfig(deadline);
            const items = (cfg.capabilities || []).map((c) => `• ${c.capability} (default: ${c.defaultModel || 'N/A'})`);
            return `⚙️ *Capabilities* (${items.length})\n\n${items.join('\n') || 'None'}`;
        }

        case 'templates': {
            const cfg = await getConfig(deadline);
            const items = (cfg.templates || []).slice(0, 20).map((t) => `• ${t.title} [${t.templateId}]`);
            return `🎬 *Templates* (${items.length})\n\n${items.join('\n') || 'None'}`;
        }

        case 'avatars': {
            const data = await getJson(`${API}/public-avatars`, 'avatars', deadline);
            let items = Array.isArray(data) ? data : data?.data || [];
            const q = String(flags.search || query || '').trim().toLowerCase();
            if (q) items = items.filter((a) => String(a.avatarName || '').toLowerCase().includes(q));
            const lines = items.slice(0, 20).map((a) => `• ${a.avatarName} (${a.id})`);
            return `🧑 *Avatars* (${items.length})\n\n${lines.join('\n') || 'None'}`;
        }

        case 'voices': {
            const data = await getJson(`${API}/voice/speakers`, 'voices', deadline);
            const items = (Array.isArray(data) ? data : []).slice(0, 25).map((v) => `• ${v.name} (${v.id})`);
            return `🎙️ *Voices* (${items.length})\n\n${items.join('\n') || 'None'}`;
        }

        case 'languages': {
            const data = await getJson(`${API}/api/video-translations/languages`, 'languages', deadline);
            let items = Array.isArray(data) ? data : [];
            const q = String(query || '').trim().toLowerCase();
            if (q && q !== 'all') items = items.filter((l) => String(l.language || '').toLowerCase().includes(q));
            const lines = items.slice(0, 30).map((l) => `• ${l.language}`);
            return `🌐 *Languages* (${items.length})\n\n${lines.join('\n') || 'None'}`;
        }

        case 'pricing': {
            const plans = await getJson(`${API}/subscription/web-plans`, 'pricing', deadline);
            const packs = await getJson(`${API}/products`, 'pricing', deadline);
            const pLines = (Array.isArray(plans) ? plans : []).map((p) => `• ${p.name}: $${((p.price || 0) / 100).toFixed(2)}`);
            const cLines = (Array.isArray(packs) ? packs : []).slice(0, 10).map((p) => `• ${p.id}: $${((p.price || 0) / 100).toFixed(2)}`);
            return `💳 *Plans*\n${pLines.join('\n') || 'None'}\n\n🪙 *Credit Packs*\n${cLines.join('\n') || 'None'}`;
        }

        case 'skills': {
            const data = await getJson(`${AGENTS}/api/capabilities/skills/catalog`, 'skills', deadline);
            const cats = (data?.categories || []).map((c) => `• ${c.displayName} (${(c.skills || []).length})`);
            return `🧩 *Skills Catalog*\n\n${cats.join('\n') || 'None'}`;
        }

        case 'generate': {
            if (!query) throw new Error('Prompt required: .deevid generate <prompt>');
            if (!token) throw new Error('DEEVID_TOKEN is missing.');

            const cfg = await getConfig(deadline);
            const capability = String(flags.capability || 'text-to-video');
            const cap = (cfg.capabilities || []).find((c) => c.capability === capability);
            if (!cap) throw new Error(`Unknown capability: ${capability}`);

            const modelId = String(flags.model || cap.defaultModel || '');
            const model = (cfg.models || []).find((m) => m.model === modelId) || cfg.models?.[0];
            if (!model) throw new Error('No model available');

            const params = {};
            (model.params || []).forEach((p) => {
                if (p.default !== undefined) params[p.key] = p.default;
            });
            if (flags.ratio) params.aspect_ratio = String(flags.ratio);
            if (flags.resolution) params.resolution = String(flags.resolution);
            if (flags.duration) params.duration = String(flags.duration);

            const res = await request({
                method: 'post',
                url: `${API}/generation/task`,
                data: {
                    selection: { model: model.model, modality: model.type, capability },
                    inputs: { prompt: query },
                    params,
                    context: { deevidSource: 'deevidV2' }
                },
                headers: {
                    'content-type': 'application/json',
                    'x-visitor-id': crypto.randomUUID(),
                    'x-lang': 'en',
                    ...authHeaders
                }
            }, deadline);

            if (res.status < 200 || res.status >= 300) {
                throw new Error(`HTTP ${res.status} ${res.data?.message || ''}`);
            }

            const task = res.data?.data?.data ?? res.data?.data ?? res.data;
            return `✅ *Task Submitted*\n• Model: ${model.model}\n• Capability: ${capability}\n• Task: \`${JSON.stringify(task).slice(0, 500)}\``;
        }

        case 'history': {
            if (!token) throw new Error('DEEVID_TOKEN is missing.');
            const data = await getJson(`${API}/my-assets`, 'history', deadline, authHeaders);
            return `📂 *History*\n\`\`\`${JSON.stringify(data).slice(0, 1200)}\`\`\``;
        }

        default:
            return (
                'Usage:\n' +
                '• .deevid models [video|image|audio]\n' +
                '• .deevid capabilities\n' +
                '• .deevid templates\n' +
                '• .deevid avatars [search]\n' +
                '• .deevid voices\n' +
                '• .deevid languages [query]\n' +
                '• .deevid pricing\n' +
                '• .deevid skills\n' +
                '• .deevid generate <prompt>\n' +
                '• .deevid history'
            );
    }
}

cmd({
    pattern: 'deevid',
    alias: ['dvai'],
    desc: 'Deevid AI models, catalog, history, and task generation',
    category: 'ai',
    react: '🎥',
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        const { action, query, flags } = parseCommandInput(text);
        const output = await runAction(action, query, flags);
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
        return reply(output);
    } catch (err) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
        return reply(`❌ ${err?.message || err}`);
    }
});
