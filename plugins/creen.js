// plugins/creen.js
import { fileURLToPath } from 'url';
import fs from 'fs';
import path from 'path';
import axios from 'axios';
import config from '../config.js';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);
const BASE = 'https://www.creen.ai';

const HEAD = {
    'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
    'accept-language': 'en-US,en;q=0.9',
    referer: `${BASE}/`
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const clean = (obj) =>
    Object.fromEntries(
        Object.entries(obj).filter(
            ([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)
        )
    );

let guestTokenCache = '';

async function request(reqConfig, tries = 3) {
    for (let i = 1; ; i++) {
        let res;
        try {
            res = await axios({
                timeout: 25000,
                headers: HEAD,
                validateStatus: () => true,
                ...reqConfig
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

async function getGuestToken() {
    if (guestTokenCache) return guestTokenCache;

    const g = await request({
        method: 'post',
        url: `${BASE}/api/auth/createGuest`,
        data: {},
        headers: { ...HEAD, 'content-type': 'application/json', referer: `${BASE}/create` }
    });

    if (!g.data || g.data.code !== '200' || !g.data.data) {
        throw new Error(`guest: create failed (${g.data?.msg || `HTTP ${g.status}`})`);
    }

    const l = await request({
        method: 'post',
        url: `${BASE}/api/auth/loginByGuest`,
        data: g.data.data,
        headers: { ...HEAD, 'content-type': 'application/json', referer: `${BASE}/create` }
    });

    const idToken = l.data?.data?.idToken;
    if (!l.data || l.data.code !== '200' || !idToken) {
        throw new Error(`guest: login failed (${l.data?.msg || `HTTP ${l.status}`})`);
    }

    guestTokenCache = idToken;
    return guestTokenCache;
}

async function guestApi(pathname, params) {
    const token = await getGuestToken();
    const r = await request({
        url: `${BASE}${pathname}`,
        params,
        headers: { ...HEAD, 'x-auth-token': token }
    });

    if (r.status !== 200 || !r.data || typeof r.data !== 'object') {
        throw new Error(`${pathname}: HTTP ${r.status}`);
    }
    if (r.data.code !== '200') {
        throw new Error(`${pathname}: ${r.data.msg || `code ${r.data.code}`}`);
    }
    return r.data.data;
}

function getUserToken(flags = {}) {
    const token = String(flags.token || config?.CREEN_TOKEN || process.env.CREEN_TOKEN || '').trim();
    if (!token) {
        throw new Error('CREEN_TOKEN is missing. Set it in config.js or env.');
    }
    return token;
}

async function userApi(pathname, token, options = {}) {
    const r = await request({
        method: options.method || 'get',
        url: `${BASE}${pathname}`,
        params: options.params,
        data: options.data,
        headers: {
            ...HEAD,
            'x-auth-token': token,
            'x-platform': 'web',
            'x-version': '999.0.0',
            'x-language': 'en',
            ...(options.data ? { 'content-type': 'application/json' } : {}),
            ...(options.headers || {})
        }
    });

    if (!r.data || typeof r.data !== 'object') throw new Error(`${pathname}: HTTP ${r.status}`);
    if (r.data.code !== '200') throw new Error(`${pathname}: ${r.data.msg || `code ${r.data.code}`}`);
    return r.data.data;
}

async function fetchAccount(flags = {}) {
    const token = getUserToken(flags);
    let account;
    try {
        account = await userApi('/api/auth/getAccount', token);
    } catch {
        throw new Error('account: invalid or expired CREEN_TOKEN.');
    }
    if (!account || account.isGuest) {
        throw new Error('account: guest token rejected for generation.');
    }
    return { token, account };
}

async function checkCost(token, account, costPath, costBody, label) {
    const cost = costBody
        ? await userApi(costPath, token, { method: 'post', data: costBody })
        : await userApi(costPath, token);
    const balance = Number(account.integral) || 0;
    if (typeof cost !== 'number') throw new Error(`${label}: could not read credit cost.`);
    if (cost > balance) throw new Error(`${label}: insufficient credits (${balance}/${cost}).`);
    return { cost, balance };
}

async function uploadInput(token, input) {
    const text = String(input || '').trim();
    let buffer;
    let filename = 'input.png';
    let type = 'image/png';

    if (/^https?:\/\//i.test(text)) {
        const r = await request({ url: text, responseType: 'arraybuffer', timeout: 60000 });
        if (r.status !== 200) throw new Error(`upload: download HTTP ${r.status}`);
        buffer = Buffer.from(r.data);
        type = String(r.headers?.['content-type'] || type).split(';')[0];
    } else {
        if (!fs.existsSync(text)) throw new Error(`upload: file not found: ${text}`);
        buffer = fs.readFileSync(text);
        filename = path.basename(text);
    }

    const form = new FormData();
    form.append('file', new Blob([buffer], { type }), filename);

    const r = await request({
        method: 'post',
        url: `${BASE}/api/upload/uploadTempFile`,
        data: form,
        timeout: 120000,
        headers: { ...HEAD, 'x-auth-token': token, 'x-platform': 'web', 'x-version': '999.0.0' }
    });

    if (!r.data || r.data.code !== '200' || typeof r.data.data !== 'string') {
        throw new Error(`upload: ${r.data?.msg || `HTTP ${r.status}`}`);
    }
    return r.data.data;
}

async function uploadInputs(token, value) {
    if (!value || value === true) return [];
    const list = String(value).split(',').map((x) => x.trim()).filter(Boolean);
    const urls = [];
    for (const item of list) urls.push(await uploadInput(token, item));
    return urls;
}

function collectIds(data) {
    const ids = { resultIds: [], jobIds: [], projectId: '' };
    const walk = (value) => {
        if (!value || typeof value !== 'object') return;
        if (value.resultId) ids.resultIds.push(value.resultId);
        if (value.jobId) ids.jobIds.push(value.jobId);
        if (Array.isArray(value.dataList)) {
            for (const item of value.dataList) {
                if (item?.id) ids.resultIds.push(item.id);
                if (item?.jobId) ids.jobIds.push(item.jobId);
            }
        }
        for (const child of Object.values(value)) walk(child);
    };
    walk(data);
    if (data?.newProjectData?.id) ids.projectId = String(data.newProjectData.id);
    ids.resultIds = [...new Set(ids.resultIds.map(String))];
    ids.jobIds = [...new Set(ids.jobIds.map(String))];
    return ids;
}

async function pollTask(token, kind, ids, flags, label) {
    const timeoutSec = Math.min(Math.max(Number(flags.timeout) || (kind === 'video' ? 900 : 300), 30), 1800);
    const deadline = Date.now() + timeoutSec * 1000;

    while (Date.now() < deadline) {
        await sleep(5000);

        let rows;
        if (kind === 'video') {
            rows = await userApi('/api/aiVideo/checkJobStatus', token, {
                method: 'post',
                data: { scene: '6', jobIds: ids.jobIds.length ? ids.jobIds : ids.resultIds }
            });
        } else if (kind === 'image') {
            rows = await userApi('/api/aiImage/getListTaskStatus', token, {
                method: 'post',
                data: { resultIds: ids.resultIds }
            });
        } else {
            rows = await userApi('/api/audio/getListTaskStatus', token, {
                method: 'post',
                data: { resultIds: ids.resultIds }
            });
        }

        const row = Array.isArray(rows) ? rows[0] : null;
        if (!row) continue;

        const status = String(row.status);
        if (status === '2' || status === 'SUCCESS') {
            const urls = String(row.resultUrl || '').split(',').map((x) => x.trim()).filter(Boolean);
            if (!urls.length) throw new Error(`${label}: completed with empty resultUrl.`);
            return urls;
        }
        if (status === '3' || status === 'FAILED') {
            throw new Error(`${label}: ${row.errorMessage || 'generation failed on server.'}`);
        }
    }

    throw new Error(`${label}: polling timeout (${timeoutSec}s), projectId: ${ids.projectId || '-'}`);
}

function parseArgs(input = '') {
    const parts = String(input || '').trim().split(/\s+/).filter(Boolean);
    const action = (parts[0] || 'models').toLowerCase();
    const flags = {};
    const rest = [];

    for (let i = 1; i < parts.length; i++) {
        const p = parts[i];
        if (p.startsWith('--')) {
            const eq = p.indexOf('=');
            if (eq > -1) flags[p.slice(2, eq)] = p.slice(eq + 1);
            else if (parts[i + 1] && !parts[i + 1].startsWith('--')) flags[p.slice(2)] = parts[++i];
            else flags[p.slice(2)] = true;
        } else {
            rest.push(p);
        }
    }
    return { action, query: rest.join(' ').trim(), flags };
}

async function handleAction(conn, from, mek, reply, action, query, flags) {
    switch (action) {
        case 'models': {
            const type = (query || 'image').toLowerCase();
            const paths = {
                image: '/api/aiImage/models/v2',
                video: '/api/aiVideo/models/v2',
                lipsync: '/api/aiVideo/lipSyncModels',
                motion: '/api/aiVideo/motionControlModels',
                talking: '/api/aiVideo/talkingAvatarModels',
                edit: '/api/aiVideo/editModels'
            };
            if (!paths[type]) throw new Error(`Unknown model type: ${type}`);
            const data = await guestApi(paths[type], type === 'edit' ? { editType: Number(flags['edit-type']) || 1 } : undefined);
            const items = Array.isArray(data?.categories)
                ? data.categories.flatMap((c) => c.models || [])
                : Array.isArray(data) ? data : [];
            const lines = items.slice(0, 20).map((m) => `• ${m.id}: ${m.title || m.name || 'Model'}`);
            return reply(`🤖 *Creen ${type} Models* (${items.length})\n\n${lines.join('\n') || 'None'}`);
        }

        case 'explore': {
            const kind = (query || 'trending').toLowerCase();
            const params = { pageNo: Math.max(Number(flags.page) || 1, 1), pageSize: Math.min(Number(flags.limit) || 10, 50) };
            if (kind === 'trending') params.isTrending = true;
            else if (kind === 'video') params.scene = '3';
            else if (kind === 'image') params.scene = '9';
            else throw new Error(`Unknown explore kind: ${kind}`);
            const data = await guestApi('/api/aiExplore/categories/page', params);
            const records = data?.records || [];
            const lines = records.slice(0, 15).map((c) => `• ${c.name} (${(c.templates || []).length} templates)`);
            return reply(`compass *Creen Explore (${kind})*\n\n${lines.join('\n') || 'None'}`);
        }

        case 'template': {
            const match = String(query || '').match(/(\d+)/);
            if (!match) throw new Error('Provide a numeric template ID.');
            const data = await guestApi(`/api/aiExplore/template/${match[1]}`);
            return reply(`🎬 *Template #${data?.id}*\n• Title: ${data?.title || 'N/A'}\n• Prompt: ${data?.prompt || 'N/A'}\n• Preview: ${data?.previewImage || data?.resultVideo || 'N/A'}`);
        }

        case 'inspiration': {
            const type = (query || 'image').toLowerCase();
            const endpoint = type === 'video' ? '/api/home/aiVideoInspirationWall' : '/api/home/aiImageInspirationWall';
            const data = await guestApi(endpoint, { pageNo: 1, pageSize: 10 });
            const items = (data?.records || []).slice(0, 10).map((t) => `• ${t.title || 'Item'}: ${t.resultVideo || t.resultImage || t.previewImage || ''}`);
            return reply(`✨ *Inspiration (${type})*\n\n${items.join('\n') || 'None'}`);
        }

        case 'voices': {
            const templates = await guestApi('/api/audio/voiceTemplates');
            const q = String(query || '').toLowerCase();
            const list = (Array.isArray(templates) ? templates : [])
                .filter((v) => !q || q === 'all' || [v.voiceName, v.language, v.gender].join(' ').toLowerCase().includes(q))
                .slice(0, 20)
                .map((v) => `• ${v.id}: ${v.voiceName || v.name} (${v.language || 'N/A'})`);
            return reply(`🎙️ *Voices*\n\n${list.join('\n') || 'None'}`);
        }

        case 'features': {
            const features = await guestApi('/api/home/getFeaturesByCategory');
            const lines = (Array.isArray(features) ? features : []).map((g) => `• ${g.name}: ${(g.featureList || []).length}`);
            return reply(`🧩 *Creen Features*\n\n${lines.join('\n') || 'None'}`);
        }

        case 'account': {
            const { account } = await fetchAccount(flags);
            return reply(
                `👤 *Creen Account*\n` +
                `• User: ${account.nickname || account.username || account.id}\n` +
                `• Credits: ${account.integral || 0}\n` +
                `• VIP Level: ${account.vipLevel ?? 0}`
            );
        }

        case 'generate-image': {
            if (!query) throw new Error('Prompt required: .creen generate-image <prompt>');
            const { token, account } = await fetchAccount(flags);
            const modelId = Number(flags.model) || 1;
            const number = Math.min(Math.max(Number(flags.number) || 1, 1), 4);
            const aspectRatio = String(flags.ratio || '1:1');
            const resolution = String(flags.resolution || '1K');
            const images = await uploadInputs(token, flags.image || flags.images);

            const { cost } = await checkCost(token, account, '/api/aiImage/calculateIntegral', {
                modelId, number, hasInputImage: images.length > 0, resolution, aspectRatio
            }, 'generate-image');

            const data = await userApi('/api/aiImage/create/v2', token, {
                method: 'post',
                data: clean({ modelId, baseImage: images[0] || '', imageUrls: images.slice(1), prompt: query, resolution, aspectRatio, number, permission: 1 })
            });
            if (data?.code !== 1) throw new Error(`generate-image failed (code ${data?.code})`);

            const ids = collectIds(data);
            if (!ids.resultIds.length) return reply(`⏳ Submitted (projectId: ${ids.projectId || '-'}, cost: ${cost}).`);

            const urls = await pollTask(token, 'image', ids, flags, 'generate-image');
            await conn.sendMessage(from, { image: { url: urls[0] }, caption: `🖼️ *Creen AI Image*\nPrompt: ${query}\nCost: ${cost}` }, { quoted: mek });
            return;
        }

        case 'generate-video': {
            if (!query) throw new Error('Prompt required: .creen generate-video <prompt>');
            const { token, account } = await fetchAccount(flags);
            const modelId = Number(flags.model) || 1;
            const length = Number(flags.length || flags.duration) || 5;
            const resolution = String(flags.resolution || '480P');
            const aspectRatio = String(flags.ratio || '16:9');
            const images = await uploadInputs(token, flags.image || flags.images);

            const { cost } = await checkCost(token, account, '/api/aiVideo/calculateIntegral', {
                modelId, length, resolution, aspectRatio, enableAudio: false, number: 1, mode: '1'
            }, 'generate-video');

            const data = await userApi('/api/aiVideo/create/v2', token, {
                method: 'post',
                data: clean({ modelId, mode: '1', images: images.length ? images : undefined, prompt: query, resolution, length, aspectRatio, permission: 1, number: 1 })
            });
            if (data?.code !== 1) throw new Error(`generate-video failed (code ${data?.code})`);

            const ids = collectIds(data);
            if (!ids.jobIds.length && !ids.resultIds.length) return reply(`⏳ Submitted (projectId: ${ids.projectId || '-'}, cost: ${cost}).`);

            const urls = await pollTask(token, 'video', ids, flags, 'generate-video');
            await conn.sendMessage(from, { video: { url: urls[0] }, caption: `🎬 *Creen AI Video*\nPrompt: ${query}\nCost: ${cost}` }, { quoted: mek });
            return;
        }

        case 'generate-audio': {
            if (!query) throw new Error('Text required: .creen generate-audio <text>');
            const { token, account } = await fetchAccount(flags);
            const mode = String(flags.mode || 'speech').toLowerCase();
            let costInfo;
            let data;

            if (mode === 'music') {
                costInfo = await checkCost(token, account, '/api/audio/getCreateMusicIntegral', null, 'generate-audio');
                data = await userApi('/api/audio/createMusic', token, {
                    method: 'post',
                    data: clean({ prompt: query, name: String(flags.name || 'My Song') })
                });
            } else if (mode === 'sfx') {
                const length = Math.min(Math.max(Number(flags.length) || 5, 1), 30);
                costInfo = await checkCost(token, account, '/api/audio/calculateSoundEffectIntegral', { length }, 'generate-audio');
                data = await userApi('/api/audio/createSoundEffect', token, {
                    method: 'post',
                    data: clean({ prompt: query, name: String(flags.name || 'SFX'), length })
                });
            } else {
                costInfo = await checkCost(token, account, '/api/audio/calculateSpeechIntegral', { speech: query }, 'generate-audio');
                data = await userApi('/api/audio/createSpeech', token, {
                    method: 'post',
                    data: clean({ audioType: 2, audio: String(flags.voice || '1'), name: String(flags.name || 'Speech'), speech: query })
                });
            }
            if (data?.code !== 1) throw new Error(`generate-audio failed (code ${data?.code})`);

            const ids = collectIds(data);
            if (!ids.resultIds.length) return reply(`⏳ Submitted (projectId: ${ids.projectId || '-'}, cost: ${costInfo.cost}).`);

            const urls = await pollTask(token, 'audio', ids, flags, 'generate-audio');
            await conn.sendMessage(from, { audio: { url: urls[0] }, mimetype: 'audio/mpeg' }, { quoted: mek });
            return;
        }

        default:
            return reply(
                'Usage:\n' +
                '• .creen models [image|video|lipsync|motion|talking|edit]\n' +
                '• .creen explore [trending|video|image]\n' +
                '• .creen template <id>\n' +
                '• .creen inspiration [image|video]\n' +
                '• .creen voices [query]\n' +
                '• .creen features\n' +
                '• .creen account\n' +
                '• .creen generate-image <prompt>\n' +
                '• .creen generate-video <prompt>\n' +
                '• .creen generate-audio <text>'
            );
    }
}

cmd({
    pattern: 'creen',
    alias: ['creenai'],
    desc: 'Creen AI models, explore, voices, account, and media generation',
    category: 'ai',
    react: '🎨',
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        await conn.sendMessage(from, { react: { text: '⏳', key: mek.key } }).catch(() => {});
        const { action, query, flags } = parseArgs(text);
        await handleAction(conn, from, mek, reply, action, query, flags);
        await conn.sendMessage(from, { react: { text: '✅', key: mek.key } }).catch(() => {});
    } catch (err) {
        await conn.sendMessage(from, { react: { text: '❌', key: mek.key } }).catch(() => {});
        return reply(`❌ ${err?.message || err}`);
    }
});
