// DR KAMRAN

import { cmd } from '../command.js'; // .js extension zaroori hai ESM mein

// lid to pn function
async function lidToPhone(conn, lid) {
    try {
        const pn = await conn.signalRepository?.lidMapping?.getPNForLID(lid);
        if (pn) {
            return cleanPN(pn);
        }
        return lid.split('@')[0];
    } catch (e) {
        return lid.split('@')[0];
    }
}

// cleanPn
function cleanPN(pn) {
    return (pn || '').split(':')[0];
}

// Helper to get text from message or quoted message
function getSourceText(m) {
    return (
        m?.text ||
        m?.quoted?.text ||
        m?.quoted?.conversation ||
        m?.quoted?.extendedTextMessage?.text ||
        ''
    );
}

// Recursive scanner to extract 120363...@newsletter from strings, Buffers, or error objects
function extractNewsletterJid(input, seen = new WeakSet()) {
    if (!input) return null;

    if (typeof input === 'string' || Buffer.isBuffer(input)) {
        const text = Buffer.isBuffer(input) ? input.toString('utf8') : input;
        const match = text.match(/(120363\d{10,20}(?:@newsletter)?)/);
        if (match) {
            return match[1].endsWith('@newsletter') ? match[1] : `${match[1]}@newsletter`;
        }
        return null;
    }

    if (typeof input === 'object') {
        if (seen.has(input)) return null;
        seen.add(input);

        const priorityKeys = [
            'id',
            'jid',
            'message',
            'data',
            'node',
            'content',
            'attrs',
            'thread_metadata',
        ];
        for (const key of priorityKeys) {
            if (key in input) {
                const found = extractNewsletterJid(input[key], seen);
                if (found) return found;
            }
        }

        for (const val of Object.values(input)) {
            const found = extractNewsletterJid(val, seen);
            if (found) return found;
        }
    }

    return null;
}

// Baileys-safe Channel ID fetcher
async function fetchChannelId(conn, inviteId) {
    // 1. Standard Baileys newsletterMetadata (both signatures + error/buffer scan)
    if (typeof conn.newsletterMetadata === 'function') {
        for (const arg of [['invite', inviteId], [{ invite: inviteId }]]) {
            try {
                const meta = await conn.newsletterMetadata(...arg);
                const jid = meta?.id || meta?.thread_metadata?.id || extractNewsletterJid(meta);
                if (jid) return jid;
            } catch (err) {
                const jidFromErr = extractNewsletterJid(err);
                if (jidFromErr) return jidFromErr;
            }
        }
    }

    // 2. Direct IQ fallback for Baileys sockets (w:mex)
    if (typeof conn.query === 'function') {
        try {
            const res = await conn.query({
                tag: 'iq',
                attrs: {
                    to: '@s.whatsapp.net',
                    type: 'get',
                    xmlns: 'w:mex',
                },
                content: [
                    {
                        tag: 'query',
                        attrs: { query_id: '6620195908089573' },
                        content: Buffer.from(
                            JSON.stringify({
                                variables: {
                                    input: { key: inviteId, type: 'INVITE', view_role: 'GUEST' },
                                },
                            })
                        ),
                    },
                ],
            });

            const jidFromIq = extractNewsletterJid(res);
            if (jidFromIq) return jidFromIq;
        } catch (iqErr) {
            const jidFromIqErr = extractNewsletterJid(iqErr);
            if (jidFromIqErr) return jidFromIqErr;
        }
    }

    return null;
}

// ID COMMAND: Get chat, user, group, or channel ID
cmd({
    pattern: "id",
    alias: ["chatid", "jid", "gjid", "channelid", "newsletter", "cid"],
    desc: "Get various IDs (chat, user, group, or channel)",
    react: "⚡",
    category: "utility",
    filename: import.meta.url,
}, async (conn, mek, m, {
    from, isGroup, reply, sender, fromMe, botNumber2
}) => {
    try {
        const sourceText = getSourceText(m);

        // 1. Channel ID via link (direct or quoted)
        if (sourceText.includes('whatsapp.com/channel/')) {
            const match = sourceText.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/);
            if (!match) {
                return reply(
                    "⚠️ *Invalid channel link format.*\n\nMake sure it looks like:\nhttps://whatsapp.com/channel/xxxxxxxxx"
                );
            }

            const inviteId = match[1];
            const channelId = await fetchChannelId(conn, inviteId);

            if (!channelId) {
                return reply("❌ Channel not found or inaccessible.");
            }

            return reply(`> ${channelId}`);
        }

        // 2. Direct newsletter/channel context
        if (from && from.endsWith('@newsletter')) {
            return reply(`> *Channel JID:* ${from}`);
        }

        // 3. Group chat
        if (isGroup) {
            const groupJID = from.includes('@g.us') ? from : `${from}@g.us`;
            return reply(`> *Group JID:* ${groupJID}`);
        }

        // 4. Private chat (Inbox) - show s.whatsapp.net format
        if (fromMe) {
            const botPN = cleanPN((botNumber2 || '').split('@')[0]);
            return reply(`> *Your ID:* ${botPN}@s.whatsapp.net`);
        } else {
            let senderPN = (sender || '').split('@')[0];

            if (sender && sender.includes('@lid')) {
                senderPN = await lidToPhone(conn, sender);
            }

            senderPN = cleanPN(senderPN);
            return reply(`> *Your ID:* ${senderPN}@s.whatsapp.net`);
        }

    } catch (e) {
        console.error("ID Command Error:", e);
        return reply(`⚠️ Error: ${e.message}`);
    }
});

// GETLID COMMAND: Get @lid directly without converting to phone number
cmd({
    pattern: "getlid",
    alias: ["lidonly", "lid", "mylid"],
    desc: "Get your LID (@lid) directly without conversion",
    react: "🆔",
    category: "utility",
    filename: import.meta.url,
}, async (conn, mek, m, {
    from, isGroup, reply, sender, fromMe, botNumber2, mentionUser
}) => {
    try {
        const mentionedUser = Array.isArray(mentionUser) && mentionUser.length > 0 ? mentionUser[0] : null;

        if (mentionedUser) {
            if (mentionedUser.includes('@lid')) {
                return reply(`> *User LID:* ${mentionedUser}`);
            } else {
                return reply(`⚠️ Mentioned user is not in LID format.`);
            }
        }

        if (isGroup) {
            if (sender && sender.includes('@lid')) {
                return reply(`> *Your LID:* ${sender}`);
            } else {
                return reply(`⚠️ You don't have a LID format in this chat.`);
            }
        } else {
            if (fromMe) {
                if (botNumber2 && botNumber2.includes('@lid')) {
                    return reply(`> *Bot LID:* ${botNumber2}`);
                } else {
                    return reply(`> *Bot Number:* ${botNumber2}`);
                }
            } else {
                if (sender && sender.includes('@lid')) {
                    return reply(`> *Your LID:* ${sender}`);
                } else {
                    return reply(`⚠️ You don't have a LID format. Your current ID: ${sender}`);
                }
            }
        }

    } catch (e) {
        console.error("GetLID Command Error:", e);
        return reply(`⚠️ Error: ${e.message}`);
    }
});
