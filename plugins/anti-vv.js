import { fileURLToPath } from 'url';
import { randomBytes } from 'node:crypto';
import axios from 'axios';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);

const DEFAULT_IMAGES = [
    'https://picsum.photos/seed/arcio1/720/1280',
    'https://picsum.photos/seed/arcio2/720/1280'
];

async function getBaileys() {
    try {
        return await import('@whiskeysockets/baileys');
    } catch (_) {
        return await import('baileys');
    }
}

async function fetchBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 30000,
        headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    return Buffer.from(res.data);
}

function getUserJid(conn) {
    const raw = conn?.user?.id || '';
    if (!raw) return '';
    return raw.includes(':') ? `${raw.split(':')[0]}@s.whatsapp.net` : raw;
}

function unwrapImageMessage(quoted) {
    if (!quoted) return null;
    const msg = quoted.message || quoted.msg || {};
    const inner =
        msg?.viewOnceMessage?.message ||
        msg?.viewOnceMessageV2?.message ||
        msg?.viewOnceMessageV2Extension?.message ||
        msg;

    if (inner?.imageMessage) return inner.imageMessage;
    if (quoted?.mtype === 'imageMessage' && quoted?.msg) return quoted.msg;
    return null;
}

async function downloadQuotedImage(quoted, downloadContentFromMessage) {
    const imgMsg = unwrapImageMessage(quoted);
    if (!imgMsg) return null;

    if (typeof quoted?.download === 'function') {
        try {
            const buf = await quoted.download();
            if (Buffer.isBuffer(buf) && buf.length > 0) return buf;
        } catch (_) {}
    }

    if (typeof downloadContentFromMessage === 'function' && imgMsg?.mediaKey) {
        const stream = await downloadContentFromMessage(imgMsg, 'image');
        const chunks = [];
        for await (const chunk of stream) {
            chunks.push(chunk);
        }
        const buf = Buffer.concat(chunks);
        if (buf.length > 0) return buf;
    }

    return null;
}

cmd({
    pattern: "albumviewonce",
    alias: ["albumvo", "voalbum"],
    category: "media",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const {
            generateWAMessageFromContent,
            generateWAMessage,
            downloadContentFromMessage,
            proto
        } = await getBaileys();

        const chatJid = from || m?.chat || mek?.key?.remoteJid;
        const userJid = getUserJid(conn);
        if (!userJid) throw new Error('Bot JID not found');

        const urls = String(text || '')
            .split(/[\s|,]+/)
            .map(v => v.trim())
            .filter(v => /^https?:\/\//i.test(v));

        let buffers = [];

        if (!urls.length && m?.quoted) {
            const qBuf = await downloadQuotedImage(m.quoted, downloadContentFromMessage);
            if (qBuf) buffers = [qBuf];
        }

        if (!buffers.length) {
            const targetUrls = urls.length ? urls : DEFAULT_IMAGES;
            buffers = await Promise.all(targetUrls.map(fetchBuffer));
        }

        const album = generateWAMessageFromContent(
            chatJid,
            {
                albumMessage: {
                    expectedImageCount: buffers.length,
                    expectedVideoCount: 0
                },
                messageContextInfo: {
                    messageSecret: randomBytes(32)
                }
            },
            { userJid }
        );

        await conn.relayMessage(chatJid, album.message, { messageId: album.key.id });

        const { MEDIA_ALBUM } = proto.MessageAssociation.AssociationType;

        for (const [index, media] of buffers.entries()) {
            const msg = await generateWAMessage(
                chatJid,
                { image: media },
                { userJid, upload: conn.waUploadToServer }
            );

            if (msg?.message?.imageMessage) {
                msg.message.imageMessage.viewOnce = true;
            }

            msg.message.messageContextInfo = {
                ...(msg.message.messageContextInfo || {}),
                messageAssociation: {
                    associationType: MEDIA_ALBUM,
                    parentMessageKey: {
                        remoteJid: chatJid,
                        fromMe: true,
                        id: album.key.id
                    },
                    messageIndex: index
                }
            };

            await conn.relayMessage(chatJid, msg.message, { messageId: msg.key.id });
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
    } catch (err) {
        await conn.sendMessage(from, { react: { text: "❌", key: mek.key } });
        return reply(`❌ ${err?.message || err}`);
    }
});
