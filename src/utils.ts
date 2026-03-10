import { Env, Group, User, Plan } from "./types";

export async function telegramApi(token: string, method: string, body: any) {
    console.log(`Telegram API Call (${method}):`, JSON.stringify(body));
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const result = await response.json() as any;
    if (!result.ok) {
        console.error(`Telegram API Error (${method}):`, JSON.stringify(result));
    }
    return result;
}

export function selectColumnPage(allGroups: Group[], pageIndex: number, excludeChatId: number): Group[] {
    if (allGroups.length === 0) return [];

    const pageSize = 10;
    const startIndex = (pageIndex - 1) * pageSize;

    const result: Group[] = [];
    let currentIdx = startIndex;
    let found = 0;
    let attempts = 0;
    const maxAttempts = allGroups.length * 2;

    while (found < pageSize && attempts < maxAttempts) {
        const actualIndex = currentIdx % allGroups.length;
        const candidate = allGroups[actualIndex];

        if (candidate.chat_id !== excludeChatId) {
            result.push(candidate);
            found++;
        }
        currentIdx++;
        attempts++;
    }
    return result;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));


export async function getInviteLink(token: string, chatId: number): Promise<string | null> {
    const chatData = await telegramApi(token, "getChat", { chat_id: chatId });
    if (chatData.ok) {
        if (chatData.result.username) {
            return `https://t.me/${chatData.result.username}`;
        }
        if (chatData.result.invite_link) {
            return chatData.result.invite_link;
        }
    }

    const exportResult = await telegramApi(token, "exportChatInviteLink", { chat_id: chatId });
    return exportResult.ok ? exportResult.result : null;
}

export async function registerGroup(env: Env, chat: { id: number; title: string; type: string; username?: string }, addedBy?: number) {
    // Fetch actual member count
    let memberCount = 0;
    try {
        const countRes = await telegramApi(env.TELEGRAM_BOT_TOKEN, "getChatMemberCount", { chat_id: chat.id });
        if (countRes.ok) memberCount = countRes.result;
    } catch (e) { }

    const inviteLink = await getInviteLink(env.TELEGRAM_BOT_TOKEN, chat.id);

    try {
        // Limit enforcement (75 groups per user)
        if (addedBy) {
            const existingGroup = await env.DATABASE.prepare("SELECT * FROM groups WHERE chat_id = ?").bind(String(chat.id)).first();

            if (!existingGroup) {
                const countResult = await env.DATABASE.prepare("SELECT COUNT(*) as count FROM groups WHERE added_by = ? AND status = 'active'").bind(addedBy).first<{ count: number }>();
                const count = countResult?.count || 0;

                if (count >= 75) {
                    await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                        chat_id: addedBy,
                        text: `⚠️ <b>Limite atingido!</b>\n\nVocê já possui ${count} grupos ativos registrados. O limite por conta é de <b>75 grupos</b>.\n\nRemova alguns grupos ou entre em contato com o suporte para aumentar seu limite.`,
                        parse_mode: "HTML"
                    });
                    return null;
                }
            }
        }

        await env.DATABASE.prepare(`
            INSERT INTO groups (chat_id, type, title, username, invite_link, status, joined_at, member_count, failure_count, added_by)
            VALUES (?, ?, ?, ?, ?, 'active', ?, ?, 0, ?)
            ON CONFLICT(chat_id) DO UPDATE SET
                status = 'active',
                title = EXCLUDED.title,
                username = EXCLUDED.username,
                invite_link = EXCLUDED.invite_link,
                member_count = EXCLUDED.member_count,
                failure_count = 0
        `).bind(
            String(chat.id),
            chat.type,
            chat.title,
            chat.username || null,
            inviteLink,
            Math.floor(Date.now() / 1000),
            memberCount,
            addedBy || null
        ).run();

        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chat.id,
            text: "✅ <b>Bot configurado com sucesso!</b>\n\nEste grupo agora faz parte da rede de divulgação e receberá as listas automaticamente.",
            parse_mode: "HTML"
        });
    } catch (e: any) {
        console.error(`Error registering group ${chat.id}:`, e);
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: Number(env.TELEGRAM_ADMIN_ID),
            text: `❌ <b>Erro ao registrar grupo:</b> ${chat.title} (${chat.id})\n\nErro: ${e.message}`,
            parse_mode: "HTML"
        });
    }

    return inviteLink;
}

export async function getBtButtons(env: Env) {
    const bts: any[] = [];
    for (let i = 1; i <= 6; i++) {
        const val = await env.DATABASE.prepare("SELECT value FROM settings WHERE key = ?").bind(`bt${i}`).first<string>("value");
        if (val) {
            const parts = val.split(" - ");
            if (parts.length >= 2) {
                const link = parts.pop()?.trim();
                const name = parts.join(" - ").trim();
                bts[i] = { name, link };
            }
        }
    }
    return bts;
}

export async function getVipButtons(env: Env) {
    const vips: any[] = [];
    // Support vip1 through vip20
    for (let i = 1; i <= 20; i++) {
        const val = await env.DATABASE.prepare("SELECT value FROM settings WHERE key = ?").bind(`vip${i}`).first<string>("value");
        if (val) {
            const parts = val.split(" - ");
            if (parts.length >= 2) {
                const link = parts.pop()?.trim();
                const name = parts.join(" - ").trim();
                if (link && name) {
                    vips.push({ name, link });
                }
            }
        }
    }
    return vips;
}

export async function getActiveClientVips(env: Env) {
    const query = `
        SELECT title as name, link 
        FROM user_vips 
        WHERE status = 'completed' 
        AND plan_end > datetime('now')
        AND title IS NOT NULL 
        AND link IS NOT NULL
    `;
    const result = await env.DATABASE.prepare(query).all<any>();
    return result.results || [];
}

export async function getUser(env: Env, userId: number): Promise<User | null> {
    return await env.DATABASE.prepare("SELECT * FROM users WHERE user_id = ?").bind(userId).first<User>();
}

export async function registerUser(env: Env, msg: any) {
    if (!msg.from) return;
    const userId = msg.from.id;
    const username = msg.from.username || null;
    const fullName = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(" ") || null;

    await env.DATABASE.prepare(`
        INSERT INTO users (user_id, username, full_name)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
            username = EXCLUDED.username,
            full_name = EXCLUDED.full_name
    `).bind(userId, username, fullName).run();
}

export async function getPlans(env: Env): Promise<Plan[]> {
    const result = await env.DATABASE.prepare("SELECT * FROM plans WHERE active = 1 ORDER BY days ASC").all<Plan>();
    return result.results || [];
}

export async function getSetting(env: Env, key: string): Promise<string | null> {
    const res = await env.DATABASE.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
    return res ? res.value : null;
}

export async function setSetting(env: Env, key: string, value: string) {
    await env.DATABASE.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = ?').bind(key, value, value).run();
}
