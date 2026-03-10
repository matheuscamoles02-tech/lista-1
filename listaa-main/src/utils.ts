import { Env, GroupRow, SettingsRow } from './types';

// --- Telegram API Helpers ---

export async function sendMessage(token: string, chatId: number | string, text: string, keyboard?: any, parseMode: string = 'HTML') {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const body: any = {
        chat_id: chatId,
        text: text,
        parse_mode: parseMode,
        disable_web_page_preview: true
    };
    if (keyboard) {
        body.reply_markup = keyboard;
    }

    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return resp.json();
}

export async function sendPhoto(token: string, chatId: number | string, photo: string, caption?: string, keyboard?: any, parseMode: string = 'HTML') {
    const url = `https://api.telegram.org/bot${token}/sendPhoto`;
    const body: any = {
        chat_id: chatId,
        photo: photo,
        caption: caption,
        parse_mode: parseMode,
    };
    if (keyboard) {
        body.reply_markup = keyboard;
    }

    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return resp.json();
}

export async function deleteMessage(token: string, chatId: number | string, messageId: number) {
    const url = `https://api.telegram.org/bot${token}/deleteMessage`;
    await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, message_id: messageId })
    });
}

export async function exportChatInviteLink(token: string, chatId: number | string) {
    const url = `https://api.telegram.org/bot${token}/exportChatInviteLink`;
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId })
    });
    const data: any = await resp.json();
    return data.ok ? data.result : null;
}

export async function getChatMember(token: string, chatId: string, userId: number | string): Promise<any> {
    const url = `https://api.telegram.org/bot${token}/getChatMember`;
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, user_id: userId })
    });
    return resp.json();
}

export async function getChatMemberCount(token: string, chatId: string | number): Promise<number> {
    const url = `https://api.telegram.org/bot${token}/getChatMemberCount`;
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId })
    });
    const data: any = await resp.json();
    return data.ok ? data.result : 0;
}

export async function leaveChat(token: string, chatId: string | number) {
    const url = `https://api.telegram.org/bot${token}/leaveChat`;
    await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId })
    });
}

// --- Database Helpers ---

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
    const res = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<SettingsRow>();
    return res ? res.value : null;
}

export async function setSetting(db: D1Database, key: string, value: string) {
    await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = ?').bind(key, value, value).run();
}

export async function deleteSetting(db: D1Database, key: string) {
    await db.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
}

// --- Business Logic ---

export interface BotSettings {
    bt1?: { text: string; link: string };
    bt2?: { text: string; link: string };
    bt3?: { text: string; link: string };
    bt4?: { text: string; link: string };
    bt5?: { text: string; link: string };
    bt6?: { text: string; link: string };
    vip1?: { active: boolean; text: string; link: string };
    vip2?: { active: boolean; text: string; link: string };
    vip3?: { active: boolean; text: string; link: string };
    // Start Message VIP Buttons
    start_vip1?: { text: string; link: string; days: number };
    start_vip2?: { text: string; link: string; days: number };
    start_vip3?: { text: string; link: string; days: number };
    start_vip4?: { text: string; link: string; days: number };
    start_vip5?: { text: string; link: string; days: number };
    start_vip6?: { text: string; link: string; days: number };
    start_vip7?: { text: string; link: string; days: number };
    start_vip8?: { text: string; link: string; days: number };
    start_vip9?: { text: string; link: string; days: number };
    auto_vip_1?: { text: string; link: string; expires_at: number };
    auto_vip_2?: { text: string; link: string; expires_at: number };
    auto_vip_3?: { text: string; link: string; expires_at: number };
    auto_vip_4?: { text: string; link: string; expires_at: number };
    auto_vip_5?: { text: string; link: string; expires_at: number };
    auto_vip_6?: { text: string; link: string; expires_at: number };
    broadcast_header?: string;
}

export async function loadBotSettings(db: D1Database): Promise<BotSettings> {
    const keys = [
        'bt1', 'bt2', 'bt3', 'bt4', 'bt5', 'bt6',
        'vip1', 'vip2', 'vip3',
        'start_vip1', 'start_vip2', 'start_vip3', 'start_vip4', 'start_vip5', 'start_vip6',
        'start_vip7', 'start_vip8', 'start_vip9', 'broadcast_header',
        'auto_vip_1', 'auto_vip_2', 'auto_vip_3', 'auto_vip_4', 'auto_vip_5', 'auto_vip_6'
    ];
    const results = await db.prepare(`SELECT key, value FROM settings WHERE key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all<SettingsRow>();

    const settings: any = {};
    if (results.results) {
        for (const row of results.results) {
            try {
                if (row.key === 'broadcast_header') {
                    settings[row.key] = row.value.replace(/zareta\.shop/g, 'zaretx.shop');
                } else {
                    const parsed = JSON.parse(row.value);
                    // Filter expired auto_vips
                    if (row.key.startsWith('auto_vip_')) {
                        if (parsed.expires_at && parsed.expires_at < Date.now()) {
                            continue; // Skip expired
                        }
                    }
                    settings[row.key] = parsed;
                }
            } catch (e) {
                // Ignore parsing errors
            }
        }
    }
    return settings as BotSettings;
}

export function buildKeyboard(settings: BotSettings, gradeA: GroupRow[], gradeB: GroupRow[]) {

    // Refactored construction: Interleaved for Maximum Visibility
    const rows: any[] = [];

    // --- Block 1: Top ---
    if (settings.bt1?.text && settings.bt1.link?.startsWith('http')) rows.push([{ text: settings.bt1.text, url: settings.bt1.link }]);
    if (settings.vip1?.active && settings.vip1.text && settings.vip1.link?.startsWith('http')) rows.push([{ text: `⭐ ${settings.vip1.text}`, url: settings.vip1.link }]);
    if (settings.bt2?.text && settings.bt2.link?.startsWith('http')) rows.push([{ text: settings.bt2.text, url: settings.bt2.link }]);

    // Auto VIP 1 & 2 (Clients pay to be here)
    if (settings.auto_vip_1?.link?.startsWith('http')) rows.push([{ text: `💎 ${settings.auto_vip_1.text}`, url: settings.auto_vip_1.link }]);
    if (settings.auto_vip_2?.link?.startsWith('http')) rows.push([{ text: `💎 ${settings.auto_vip_2.text}`, url: settings.auto_vip_2.link }]);

    // --- Grid Part 1 (Grade A) ---
    for (let i = 0; i < gradeA.length; i += 2) {
        const row = [];
        if (gradeA[i]) {
            let link = "";
            if (gradeA[i].username) link = `https://t.me/${gradeA[i].username}`;
            else if (gradeA[i].invite_link) link = gradeA[i].invite_link!;
            else {
                const cleanId = gradeA[i].chat_id.replace('-100', '');
                if (cleanId.startsWith('-')) link = `https://t.me/conexaodegrupos_bot?start=${gradeA[i].chat_id}`;
                else link = `https://t.me/c/${cleanId}/1`;
            }
            if (link.startsWith('http')) row.push({ text: gradeA[i].title, url: link });
        }
        if (gradeA[i + 1]) {
            let link = "";
            if (gradeA[i + 1].username) link = `https://t.me/${gradeA[i + 1].username}`;
            else if (gradeA[i + 1].invite_link) link = gradeA[i + 1].invite_link!;
            else {
                const cleanId = gradeA[i + 1].chat_id.replace('-100', '');
                if (cleanId.startsWith('-')) link = `https://t.me/conexaodegrupos_bot?start=${gradeA[i + 1].chat_id}`;
                else link = `https://t.me/c/${cleanId}/1`;
            }
            if (link.startsWith('http')) row.push({ text: gradeA[i + 1].title, url: link });
        }
        if (row.length > 0) rows.push(row);
    }

    // --- Block 2: Middle ---
    if (settings.bt3?.text && settings.bt3.link?.startsWith('http')) rows.push([{ text: settings.bt3.text, url: settings.bt3.link }]);
    if (settings.vip2?.active && settings.vip2.text && settings.vip2.link?.startsWith('http')) rows.push([{ text: `⭐ ${settings.vip2.text}`, url: settings.vip2.link }]);
    if (settings.bt4?.text && settings.bt4.link?.startsWith('http')) rows.push([{ text: settings.bt4.text, url: settings.bt4.link }]);

    // Auto VIP 3 & 4
    if (settings.auto_vip_3?.link?.startsWith('http')) rows.push([{ text: `💎 ${settings.auto_vip_3.text}`, url: settings.auto_vip_3.link }]);
    if (settings.auto_vip_4?.link?.startsWith('http')) rows.push([{ text: `💎 ${settings.auto_vip_4.text}`, url: settings.auto_vip_4.link }]);

    // --- Grid Part 2 (Grade B) ---
    for (let i = 0; i < gradeB.length; i += 2) {
        const row = [];
        if (gradeB[i]) {
            let link = "";
            if (gradeB[i].username) link = `https://t.me/${gradeB[i].username}`;
            else if (gradeB[i].invite_link) link = gradeB[i].invite_link!;
            else {
                const cleanId = gradeB[i].chat_id.replace('-100', '');
                if (cleanId.startsWith('-')) link = `https://t.me/conexaodegrupos_bot?start=${gradeB[i].chat_id}`;
                else link = `https://t.me/c/${cleanId}/1`;
            }
            if (link.startsWith('http')) row.push({ text: gradeB[i].title, url: link });
        }
        if (gradeB[i + 1]) {
            let link = "";
            if (gradeB[i + 1].username) link = `https://t.me/${gradeB[i + 1].username}`;
            else if (gradeB[i + 1].invite_link) link = gradeB[i + 1].invite_link!;
            else {
                const cleanId = gradeB[i + 1].chat_id.replace('-100', '');
                if (cleanId.startsWith('-')) link = `https://t.me/conexaodegrupos_bot?start=${gradeB[i + 1].chat_id}`;
                else link = `https://t.me/c/${cleanId}/1`;
            }
            if (link.startsWith('http')) row.push({ text: gradeB[i + 1].title, url: link });
        }
        if (row.length > 0) rows.push(row);
    }

    // --- Block 3: Bottom ---
    if (settings.bt5?.text && settings.bt5.link?.startsWith('http')) rows.push([{ text: settings.bt5.text, url: settings.bt5.link }]);
    if (settings.vip3?.active && settings.vip3.text && settings.vip3.link?.startsWith('http')) rows.push([{ text: `⭐ ${settings.vip3.text}`, url: settings.vip3.link }]);
    if (settings.bt6?.text && settings.bt6.link?.startsWith('http')) rows.push([{ text: settings.bt6.text, url: settings.bt6.link }]);

    // Auto VIP 5 & 6
    if (settings.auto_vip_5?.link?.startsWith('http')) rows.push([{ text: `💎 ${settings.auto_vip_5.text}`, url: settings.auto_vip_5.link }]);
    if (settings.auto_vip_6?.link?.startsWith('http')) rows.push([{ text: `💎 ${settings.auto_vip_6.text}`, url: settings.auto_vip_6.link }]);

    // --- Footer ---
    rows.push([
        { text: "➕ Adicionar", url: "https://t.me/conexaodegrupos_bot" },
        { text: "📁 Ver todos", url: "https://zaretx.shop" }
    ]);

    return { inline_keyboard: rows };
}

export function selectColumnPage(allGroups: GroupRow[], pageIndex: number, excludeChatId: string): GroupRow[] {
    // Filter out the destination group to assume "never include self"
    // However, the "page" logic needs to be consistent for everyone to keep "colunas" aligned.
    // If we remove the group BEFORE slicing, the columns shift for everyone differently.
    // Requirement: "se passar do fim, continuar do início (wrap)"
    // Requirement: "nunca incluir o próprio grupo destino dentro da lista"

    // Implementation strategy:
    // 1. Calculate the ideal slice from the full list (circularly).
    // 2. If the slice contains the excluded group, replace it with the next available group after the slice.

    if (allGroups.length === 0) return [];

    const pageSize = 10;
    const startIndex = (pageIndex - 1) * pageSize;

    const result: GroupRow[] = [];

    // We might need to iterate more than 10 times if we hit the excluded group
    let currentIdx = startIndex;
    let found = 0;

    // Safety break to avoid infinite loop if all groups are excluded (e.g. only 1 group exists)
    let attempts = 0;
    const maxAttempts = allGroups.length * 2;

    while (found < pageSize && attempts < maxAttempts) {
        // Wrap index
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

// --- SyncPay API Helpers ---
const SYNCPAY_BASE_URL = 'https://api.syncpayments.com.br';

export async function getSyncPayToken(env: Env): Promise<string | null> {
    const url = `${SYNCPAY_BASE_URL}/api/partner/v1/auth-token/`;
    console.log('SyncPay Auth Request:', url);
    // Hardcoded as requested via screenshot integration
    const clientId = '79b16739-e3dd-4a41-ae20-ecc67b98279e';
    const clientSecret = '95c6e889-caa0-425a-a3b0-904e8df1b74d';

    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            client_id: env.SYNCPAY_CLIENT_ID || clientId,
            client_secret: env.SYNCPAY_CLIENT_SECRET || clientSecret
        })
    });

    if (!resp.ok) {
        const errText = await resp.text();
        console.error('getSyncPayToken Failed:', errText);
        throw new Error(`SyncPay Auth Error: ${resp.status}`);
    }

    const data: any = await resp.json();
    return data.access_token || null;
}

export async function createSyncPayPix(env: Env, token: string, amount: number, userId: string): Promise<any> {
    const url = `${SYNCPAY_BASE_URL}/api/partner/v1/cash-in/`;
    const resp = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/json'
        },
        body: JSON.stringify({
            amount: amount,
            description: `VIP Advertising - user ${userId}`,
            external_id: `vip_${userId}_${Date.now()}` // Using external_id if supported, otherwise just description
        })
    });

    if (!resp.ok) {
        const errText = await resp.text();
        console.error('createSyncPayPix Failed:', errText);
        try {
            return JSON.parse(errText);
        } catch {
            throw new Error(`SyncPay Pix Request Failed: ${resp.status}`);
        }
    }

    return resp.json();
}

export async function checkSyncPayStatus(env: Env, token: string, transactionId: string): Promise<string> {
    // According to docs, the path is /api/partner/v1/transaction/{reference_id}/
    const url = `${SYNCPAY_BASE_URL}/api/partner/v1/transaction/${transactionId}/`;
    const resp = await fetch(url, {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/json'
        }
    });

    if (!resp.ok) {
        console.error('checkSyncPayStatus Failed:', await resp.text());
        return 'error';
    }

    const res: any = await resp.json();
    return res.data?.status || 'pending'; // statuses: paid, pending, completed, etc.
}

