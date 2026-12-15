//---------------------------------------------------------------------------
//           KAMRAN-MD - VIEW-ONCE ALBUM SENDER PLUGIN
//---------------------------------------------------------------------------

import { fileURLToPath } from 'url';
import { randomBytes } from 'node:crypto';
import { generateWAMessageFromContent, generateWAMessage, proto } from 'baileys';
import axios from 'axios';
import { cmd } from '../command.js';

const __filename = fileURLToPath(import.meta.url);

const DEFAULT_IMAGE_URLS = [
    'https://picsum.photos/seed/arcio1/720/1280',
    'https://picsum.photos/seed/arcio2/720/1280'
];

// Helper function for Stylist Badi ABC Text
const toStylistUpper = (text) => {
    if (!text || typeof text !== 'string') return '';
    const uppercaseMap = {
        'a': 'ᴀ', 'b': 'ʙ', 'c': 'ᴄ', 'd': 'ᴅ', 'e': 'ᴇ', 'f': 'ғ', 'g': 'ɢ', 'h': 'ʜ', 'i': 'ɪ',
        'j': 'ᴊ', 'k': 'ᴋ', 'l': 'ʟ', 'm': 'ᴍ', 'n': 'ɴ', 'o': 'ᴏ', 'p': 'ᴘ', 'q': 'ǫ', 'r': 'ʀ',
        's': 's', 't': 'ᴛ', 'u': 'ᴜ', 'v': 'ᴠ', 'w': 'ᴡ', 'x': 'x', 'y': 'ʏ', 'z': 'ᴢ',
        'A': 'ᴀ', 'B': 'ʙ', 'C': 'ᴄ', 'D': 'ᴅ', 'E': 'ᴇ', 'F': 'ғ', 'G': 'ɢ', 'H': 'ʜ', 'I': 'ɪ',
        'J': 'ᴊ', 'K': 'ᴋ', 'L': 'ʟ', 'M': 'ᴍ', 'N': 'ɴ', 'O': 'ᴏ', 'P': 'ᴘ', 'Q': 'ǫ', 'R': 'ʀ',
        'S': 's', 'T': 'ᴛ', 'U': 'ᴜ', 'V': 'ᴠ', 'W': 'ᴡ', 'X': 'x', 'Y': 'ʏ', 'Z': 'ᴢ'
    };
    return text.split('').map(char => uppercaseMap[char] || char).join('');
};

async function downloadImageBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: 30000,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        }
    });
    const buf = Buffer.from(res.data);
    if (!buf.length) {
        throw new Error(`Empty image buffer from ${url}`);
    }
    return buf;
}

function parseUrlsFromText(input = '') {
    return String(input || '')
        .split(/[\s|,]+/)
        .map(s => s.trim())
        .filter(u => /^https?:\/\//i.test(u));
}

cmd({
    pattern: "albumvo",
    alias: ["voalbum", "albumviewonce"],
    use: '.albumvo <url1> | <url2> (or reply image / empty for default)',
    desc: "Send albumMessage with viewOnce images using Baileys",
    category: "media",
    react: "🖼️",
    filename: __filename
},
async (conn, mek, m, { from, text, reply }) => {
    try {
        await conn.sendMessage(from, { react: { text: "⏳", key: mek.key } });

        const chatJid = from || m?.chat || mek?.key?.remoteJid;
        const userJid = conn?.user?.id;
        if (!userJid) {
            throw new Error('Bot user JID not available on socket.');
        }

        const customUrls = parseUrlsFromText(text);
        let mediaBuffers = [];

        // Check if user replied to an image message and passed no URLs
        const quoted = m?.quoted;
        const quotedMtype = quoted?.mtype || '';
        if (!customUrls.length && quoted && (quotedMtype === 'imageMessage' || quoted?.message?.imageMessage)) {
            const qBuf = await quoted.download?.();
            if (qBuf && Buffer.isBuffer(qBuf) && qBuf.length > 0) {
                mediaBuffers = [qBuf];
            }
        }

        if (!mediaBuffers.length) {
            const targetUrls = customUrls.length > 0 ? customUrls : DEFAULT_IMAGE_URLS;
            mediaBuffers = await Promise.all(targetUrls.map(downloadImageBuffer));
        }

        if (!mediaBuffers.length) {
            throw new Error('No images available to send in album.');
        }

        const album = generateWAMessageFromContent(
            chatJid,
            {
                albumMessage: {
                    expectedImageCount: mediaBuffers.length,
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
        const items = [];

        for (const [index, media] of mediaBuffers.entries()) {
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
            items.push(msg.key.id);
        }

        await conn.sendMessage(from, { react: { text: "✅", key: mek.key } });
        return reply(
            `✅ *${toStylistUpper('View-Once Album Sent')}*\n` +
            `• *${toStylistUpper('Album ID')}:* ${album.key.id}\n` +
            `• *${toStylistUpper('Total Images')}:* ${items.length}`
        );
    } catch (err) {
        console.error('[ALBUMVO] Error:', err);
        try { await conn.sendMessage(from, { react: { text: "❌", key: mek.key } }); } catch (_) {}
        return reply(`❌ *${toStylistUpper('Album Failed')}*\n\n${err?.message || err}`);
    }
});
