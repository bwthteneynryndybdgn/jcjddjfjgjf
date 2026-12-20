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

// Baileys-safe Channel ID fetcher (handles JSON.parse protobuf bug & direct w:mex IQ)
async function fetchChannelId(conn, inviteId) {
    // 1. Try standard Baileys newsletterMetadata first
    if (typeof conn.newsletterMetadata === 'function') {
        try {
            const meta = await conn.newsletterMetadata('invite', inviteId);
            const jid = meta?.id || meta?.thread_metadata?.id;
            if (jid) return jid;
        } catch (err) {
            // Baileys JSON.parse error ke andar hi 120363... ID hoti hai
            const raw = String(err?.message || err || '');
            const match = raw.match(/(120363\d{10,20}(?:@newsletter)?)/);
            if (match) {
                return match[1].endsWith('@newsletter') ? match[1] : `${match[1]}@newsletter`;
            }
        }

        // Alternate object signature fallback
        try {
            const meta2 = await conn.newsletterMetadata({ invite: inviteId });
            const jid2 = meta2?.id || meta2?.thread_metadata?.id;
            if (jid2) return jid2;
        } catch (err2) {
            const raw2 = String(err2?.message || err2 || '');
            const match2 = raw2.match(/(120363\d{10,20}(?:@newsletter)?)/);
            if (match2) {
                return match2[1].endsWith('@newsletter') ? match2[1] : `${match2[1]}@newsletter`;
            }
        }
    }

    // 2. Direct IQ fallback for Baileys sockets (w:mex / newsletter invite query)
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

            const serialized = JSON.stringify(res || '');
            const match = serialized.match(/(120363\d{10,20}@newsletter)/);
            if (match) return match[1];
        } catch (_) {
            // Fall through to null if socket rejects direct MEX IQ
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

        // 1. Check if user is asking for channel ID via link (direct or quoted)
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

        // 2. If command is used directly inside a newsletter/channel chat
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
        // Check if mentioning someone to get their LID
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
