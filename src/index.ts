import { Env, TelegramUpdate, Group, TelegramChat, TelegramCallbackQuery, User, UserVip, Plan } from "./types";
import { D1Database, ExecutionContext, ScheduledEvent } from "@cloudflare/workers-types";
import { telegramApi, registerGroup, sleep, getBtButtons, getVipButtons, getActiveClientVips, getUser, registerUser, getPlans, getSetting, setSetting, selectColumnPage } from "./utils";
import { SyncPay, SyncPayClient } from "./syncpay";

export default {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
        const url = new URL(request.url);

        // Endpoint to set webhook from within Cloudflare
        if (url.pathname === "/set-webhook") {
            const botUrl = `https://${url.hostname}`;
            await setSetting(env, 'worker_url', botUrl);
            const result = await telegramApi(env.TELEGRAM_BOT_TOKEN, "setWebhook", {
                url: botUrl,
                allowed_updates: ["message", "callback_query", "my_chat_member", "chat_member", "channel_post"]
            });
            return new Response(JSON.stringify(result, null, 2), {
                headers: { "Content-Type": "application/json" }
            });
        }

        // --- BATCHING ENDPOINT ---
        if (url.searchParams.has('batch_start')) {
            const offset = parseInt(url.searchParams.get('batch_start') || '0');
            console.log(`[BATCH] Recebido trigger de lote. Offset: ${offset}`);
            ctx.waitUntil(runSendingCycle(env, ctx, offset, `https://${url.hostname}`));
            return new Response('Batch started');
        }

        // Webhook for Payment Gateway
        if (url.pathname === "/webhook-payment" && request.method === "POST") {
            try {
                const body = await request.json() as any;
                console.log("SyncPay Raw Webhook:", JSON.stringify(body, null, 2));
                const data = body.data || body; // Support both nested and flat body

                const status = (data.status || "").toLowerCase();
                const paymentId = data.id || data.identifier || data.payment_id || data.external_id;

                // Extraction from URL as ultra-robust fallback
                const userIdParam = url.searchParams.get("u");
                const daysParam = url.searchParams.get("d");

                console.log(`Webhook Debug: Status=${status}, ID=${paymentId}, UserParam=${userIdParam}`);

                if (status === "completed" || status === "approved" || status === "paid" || status === "succeeded") {
                    console.log("Processing payment completion for ID:", paymentId);

                    // 1. Try finding by paymentId
                    let vipSlot = await env.DATABASE.prepare("SELECT * FROM user_vips WHERE payment_id = ?").bind(paymentId).first<UserVip>();

                    // 2. Fallback: Try finding latest pending slot for this user if u and d are present
                    if (!vipSlot && userIdParam && daysParam) {
                        console.log(`Fallback: Searching latest pending slot for user ${userIdParam}`);
                        vipSlot = await env.DATABASE.prepare("SELECT * FROM user_vips WHERE user_id = ? AND plan_days = ? AND status = 'pending' ORDER BY id DESC LIMIT 1")
                            .bind(userIdParam, daysParam).first<UserVip>();
                    }

                    if (vipSlot) {
                        console.log("VIP Slot identified:", vipSlot.id);
                        await activateVipSlot(env, vipSlot);
                    } else {
                        console.log("Webhook Warning: No matching VIP slot found even with fallback.");
                    }
                }
                else {
                    console.log("Webhook Info: Status not indicating success:", status);
                }
                return new Response("OK");
            } catch (e) {
                console.error("Webhook Error:", e);
                return new Response("Error", { status: 400 });
            }
        }

        if (request.method !== "POST") {
            return new Response("OK");
        }

        try {
            const update = await request.json() as TelegramUpdate;
            const baseUrl = `https://${url.hostname}`;
            ctx.waitUntil(handleUpdate(update, env, ctx, baseUrl));
        } catch (e) {
            console.error("Fetch Error:", e);
        }

        return new Response("OK");
    },

    async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
        const autoSend = await getSetting(env, 'auto_send');
        if (autoSend === "on") {
            console.log("[CRON] Starting batch sending cycle...");
            ctx.waitUntil(runSendingCycle(env, ctx, 0));
        }
    }
};

async function handleUpdate(update: TelegramUpdate, env: Env, ctx: ExecutionContext, baseUrl: string) {
    try {
        const msg = update.message || update.channel_post;
        const callback = update.callback_query;
        const myChatMember = update.my_chat_member;

        if (callback) {
            await handleCallbackQuery(callback, env, baseUrl);
            return;
        }

        if (myChatMember && myChatMember.new_chat_member.status === "administrator") {
            await registerGroup(env, {
                id: myChatMember.chat.id,
                title: myChatMember.chat.title || "Unknown",
                type: myChatMember.chat.type,
                username: myChatMember.chat.username
            }, myChatMember.from?.id);

            if (myChatMember.from?.id && !myChatMember.from.is_bot) {
                await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                    chat_id: myChatMember.from.id,
                    text: `Parabéns seu grupo ${myChatMember.chat.title || "Unknown"} foi adicionado agora voce vai ganhar de 300 a 500 usuarios por dia`
                });
            }

            // Envio Imediato ao ser adicionado como admin
            const group = await env.DATABASE.prepare("SELECT * FROM groups WHERE chat_id = ?").bind(String(myChatMember.chat.id)).first<Group>();
            if (group) {
                const sharedData = await prepareSharedData(env);
                ctx.waitUntil(sendListToGroup(group, env, sharedData));
            }
            return;
        }

        if (msg) {
            const chatId = msg.chat.id;
            const text = msg.text || "";
            const userId = msg.from?.id || 0;

            if (msg.chat.type === "private") {
                await registerUser(env, msg);
            }

            const user = userId ? await getUser(env, userId) : null;
            const isAdmin = chatId === Number(env.TELEGRAM_ADMIN_ID);

            // Command handling (Prioritized)
            if (text === "/start" || text.startsWith("/start ")) {
                const parts = text.split(" ");
                if (parts.length > 1 && parts[1] === "sales") {
                    await sendSalesPage(chatId, env);
                    return;
                }
                await handleStart(msg, env, ctx, baseUrl);
                return;
            }

            if (msg.chat.type === "private") {
                if (msg.text === "/painel" && isAdmin) {
                    await handleAdminPanel(msg, env);
                    return;
                }

                if (isAdmin && msg.text?.startsWith("/")) {
                    await handleAdminCommands(msg, env, ctx);
                    return;
                }
            }

            // State-based data collection - ONLY if payment is completed AND slot exists
            if (user?.last_vip_slot_id) {
                const pendingSlot = await env.DATABASE.prepare("SELECT * FROM user_vips WHERE id = ? AND status = 'completed'").bind(user.last_vip_slot_id).first<UserVip>();
                if (pendingSlot && (!pendingSlot.title || !pendingSlot.link)) {
                    await handleDataCollection(msg, pendingSlot, env);
                    return;
                }
            }

            if (msg.chat.type !== "private") {
                const group = await env.DATABASE.prepare("SELECT * FROM groups WHERE chat_id = ?").bind(String(chatId)).first<Group>();
                if (!group || group.status === "invalid") {
                    const botStatus = await telegramApi(env.TELEGRAM_BOT_TOKEN, "getChatMember", { chat_id: chatId, user_id: Number(env.TELEGRAM_BOT_TOKEN.split(':')[0]) });
                    if (botStatus.ok && (botStatus.result.status === "administrator" || botStatus.result.status === "creator")) {
                        await registerGroup(env, {
                            id: msg.chat.id,
                            title: msg.chat.title || "Unknown",
                            type: msg.chat.type,
                            username: msg.chat.username
                        }, userId);
                        const newGroup = await env.DATABASE.prepare("SELECT * FROM groups WHERE chat_id = ?").bind(String(chatId)).first<Group>();
                        if (newGroup) {
                            const sharedData = await prepareSharedData(env);
                            ctx.waitUntil(sendListToGroup(newGroup, env, sharedData));
                        }
                    }
                }
            }
        }
    } catch (e: any) {
        console.error("Critical handleUpdate Error:", e);
        try {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: Number(env.TELEGRAM_ADMIN_ID),
                text: `🚨 <b>CRASH NO BOT:</b>\n\n<code>${e.message}</code>\n\nStack: <code>${e.stack?.substring(0, 500)}</code>`,
                parse_mode: "HTML"
            });
        } catch (inner) { }
    }
}

async function handleStart(msg: any, env: Env, ctx: ExecutionContext, baseUrl: string) {
    const welcome = `🤖 <b>Bem-vindo ao Bot de Lista Parceira!</b>\n\nEste bot gerencia divulgações automáticas em uma rede estratégica de grupos e canais, enviando sua divulgação a cada 2 horas.\n\n🚀 <b>Aqui você não compra promessa — você compra visibilidade real.</b>\n\n📈 <b>Ganhe de 300 a 500 novos usuários por dia participando da rede.</b>\n\nClique em um dos botões abaixo para começar.`;

    let botUsername = "bot_username";
    try {
        const botUser = await telegramApi(env.TELEGRAM_BOT_TOKEN, "getMe", {});
        if (botUser.ok) botUsername = botUser.result.username;
    } catch (e) { }

    const keyboard = {
        inline_keyboard: [
            [{ text: "➕ Adicionar ao Grupo", url: `https://t.me/${botUsername}?startgroup&admin=delete_messages+invite_users+pin_messages`, style: "primary" }],
            [{ text: "➕ Adicionar ao Canal", url: `https://t.me/${botUsername}?startchannel&admin=post_messages+edit_messages+delete_messages+invite_users+pin_messages+manager_chat`, style: "primary" }],
            [{ text: "📊 TURBINE SUAS VENDAS 📊", url: `https://t.me/${botUsername}?start=sales`, style: "success" }]
        ]
    };

    const result = await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
        chat_id: msg.chat.id,
        text: welcome,
        parse_mode: "HTML",
        reply_markup: keyboard
    });

    // Fallback: If style is not supported, retry without style
    if (result && !result.ok) {
        console.log("Style might be unsupported, retrying without style...");
        keyboard.inline_keyboard = keyboard.inline_keyboard.map(row => row.map(btn => {
            const { style, ...rest } = btn;
            return rest;
        }));
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: msg.chat.id,
            text: welcome,
            parse_mode: "HTML",
            reply_markup: keyboard
        });
    }

    ctx.waitUntil((async () => {
        await sleep(25000); // 25 seconds delay as in listaa-main
        await sendDelayedVipMessage(msg.chat.id, env);
    })());
}

async function sendDelayedVipMessage(chatId: number, env: Env) {
    try {
        const vips = await getVipButtons(env);
        if (vips.length === 0) return;
        const keyboard: any[][] = [];
        for (const vip of vips) {
            keyboard.push([{ text: vip.name, url: vip.link }]);
        }
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "Adicione seu grupo/canal à essa lista parceira também! 👇",
            reply_markup: { inline_keyboard: keyboard }
        });
    } catch (e) { }
}

async function handleCallbackQuery(callback: TelegramCallbackQuery, env: Env, baseUrl: string) {
    const chatId = callback.from.id;
    const data = callback.data;

    // Ensure user exists in DB before processing
    await registerUser(env, { from: callback.from });

    try {
        console.log(`[CALLBACK] Recebido: ${data} de ${chatId}`);
        // Immediate feedback to stop the loading spinner
        const ans = await telegramApi(env.TELEGRAM_BOT_TOKEN, "answerCallbackQuery", { callback_query_id: callback.id });
        console.log(`[CALLBACK] Resposta answerCallbackQuery: ${JSON.stringify(ans)}`);

        if (data === "start_page") {
            const welcome = `🤖 <b>Bem-vindo ao Bot de Lista Parceira!</b>\n\nEste bot gerencia divulgações automáticas em uma rede estratégica de grupos e canais, enviando sua divulgação a cada 2 horas.\n\n🚀 <b>Aqui você não compra promessa — você compra visibilidade real.</b>\n\n📈 <b>Ganhe de 300 a 500 novos usuários por dia participando da rede.</b>\n\nClique em um dos botões abaixo para começar.`;

            let botUsername = "bot_username";
            try {
                const botUser = await telegramApi(env.TELEGRAM_BOT_TOKEN, "getMe", {});
                if (botUser.ok) botUsername = botUser.result.username;
            } catch (e) { }

            await telegramApi(env.TELEGRAM_BOT_TOKEN, "editMessageText", {
                chat_id: chatId,
                message_id: callback.message?.message_id,
                text: welcome,
                parse_mode: "HTML",
                reply_markup: {
                    inline_keyboard: [
                        [{ text: "➕ Adicionar ao Grupo", url: `https://t.me/${botUsername}?startgroup&admin=delete_messages+invite_users+pin_messages` }],
                        [{ text: "➕ Adicionar ao Canal", url: `https://t.me/${botUsername}?startchannel&admin=post_messages+edit_messages+delete_messages+invite_users+pin_messages+manager_chat` }],
                        [{ text: "📊 TURBINE SUAS VENDAS 📊", url: `https://t.me/${botUsername}?start=sales`, style: "positive" }]
                    ]
                }
            });
            return;
        }

        if (data === "sales_page") {
            await sendSalesPage(chatId, env);
        } else if (data.startsWith("buy_plan_")) {
            const days = Number(data.replace("buy_plan_", ""));
            await env.DATABASE.prepare("UPDATE users SET last_plan_days = ? WHERE user_id = ?").bind(days, chatId).run();
            console.log(`[BUY_PLAN] Tabela users atualizada para ${chatId}`);

            const user = await getUser(env, chatId);
            console.log(`[BUY_PLAN] User: ${user ? (user.full_name || user.username) : 'NÃO ENCONTRADO'}`);
            if (user) {
                await generatePixFlow(user, env, baseUrl);
            }
        } else if (data === "adm_edit_prices") {
            const plans = await getPlans(env);
            let text = "🖊️ <b>Selecione o plano para editar o preço:</b>\n\n";
            const keyboard: any[][] = [];
            for (const plan of plans) {
                text += `• ${plan.name}: R$ ${plan.price}\n`;
                keyboard.push([{ text: `Editar ${plan.days} Dias`, callback_data: `adm_setprice_prompt_${plan.days}` }]);
            }
            keyboard.push([{ text: "⬅️ Voltar", callback_data: "adm_back_panel" }]);
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "editMessageText", {
                chat_id: chatId,
                message_id: callback.message?.message_id,
                text: text,
                parse_mode: "HTML",
                reply_markup: { inline_keyboard: keyboard }
            });
        } else if (data === "adm_edit_copy") {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: chatId,
                text: "📝 Envie o novo texto para a página de vendas:\n\nUse: `/setcopy [texto]`",
                parse_mode: "Markdown"
            });
        } else if (data === "adm_list_users") {
            const activeUsers = await env.DATABASE.prepare("SELECT * FROM users WHERE vip_status = 'active' AND plan_end > datetime('now')").all<User>();
            let text = "👥 <b>Usuários VIP Ativos:</b>\n\n";
            if (!activeUsers.results || activeUsers.results.length === 0) {
                text += "Nenhum usuário ativo.";
            } else {
                for (const u of activeUsers.results) {
                    text += `• ID: <code>${u.user_id}</code> - ${u.vip_title || u.full_name}\n(Expira em: ${new Date(u.plan_end!).toLocaleDateString('pt-BR')})\n\n`;
                }
            }
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text, parse_mode: "HTML" });
        } else if (data === "adm_back_panel") {
            await handleAdminPanel({ chat: { id: chatId } }, env);
        } else if (data.startsWith("adm_setprice_prompt_")) {
            const days = data.replace("adm_setprice_prompt_", "");
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: chatId,
                text: `🖊️ Para editar o preço do plano de ${days} dias, envie:\n\n\`/setprice ${days} [novo_valor]\``,
                parse_mode: "Markdown"
            });
        } else if (data === "verify_payment") {
            const user = await getUser(env, chatId);
            const latestSlot = user?.last_vip_slot_id ? await env.DATABASE.prepare("SELECT * FROM user_vips WHERE id = ?").bind(user.last_vip_slot_id).first<UserVip>() : null;

            if (latestSlot) {
                if (latestSlot.status === 'completed') {
                    await telegramApi(env.TELEGRAM_BOT_TOKEN, "answerCallbackQuery", { callback_query_id: callback.id, text: "✅ Pagamento já identificado!" });
                    await sendVipTutorial(env, latestSlot);
                } else {
                    // REAL-TIME CHECK
                    const syncPay = new SyncPay(env);
                    const apiStatus = await syncPay.checkPaymentStatus(latestSlot.payment_id);

                    if (apiStatus === "completed" || apiStatus === "approved" || apiStatus === "paid" || apiStatus === "succeeded") {
                        await activateVipSlot(env, latestSlot);
                        await telegramApi(env.TELEGRAM_BOT_TOKEN, "answerCallbackQuery", { callback_query_id: callback.id, text: "🎉 Pagamento identificado com sucesso!", show_alert: true });
                    } else {
                        await telegramApi(env.TELEGRAM_BOT_TOKEN, "answerCallbackQuery", { callback_query_id: callback.id, text: "⏳ Pagamento ainda não identificado pela SyncPay. Se você já pagou, aguarde 1 minuto e tente novamente.", show_alert: true });
                    }
                }
            } else {
                await telegramApi(env.TELEGRAM_BOT_TOKEN, "answerCallbackQuery", { callback_query_id: callback.id, text: "❌ Nenhum pagamento pendente encontrado.", show_alert: true });
            }
        }
    } catch (e: any) {
        console.error("Callback Error:", e);
        try {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: chatId,
                text: `❌ <b>Erro no processamento:</b>\n${e.message}`,
                parse_mode: "HTML"
            });
        } catch (innerE) { }
    }
}

async function generatePixFlow(user: User, env: Env, baseUrl: string) {
    const chatId = user.user_id;
    console.log(`[PIX_FLOW] Iniciando para ${chatId}`);
    await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "⏳ Gerando seu PIX... aguarde um instante." });

    const plans = await getPlans(env);
    const plan = plans.find(p => p.days === user.last_plan_days);
    if (!plan) return;

    const syncPay = new SyncPay(env);
    const webhookUrl = `${baseUrl}/webhook-payment?u=${chatId}&d=${plan.days}`;
    console.log(`[PIX_FLOW] Webhook URL: ${webhookUrl}`);

    // SyncPay requires these fields, so we use placeholders/defaults to skip user input
    const client: SyncPayClient = {
        name: user.full_name || user.username || `User ${chatId}`,
        cpf: "12345678909", // Dummy valid CPF format if strictly required
        email: user.email || `user${chatId}@telegram.com`,
        phone: user.phone || "11999999999"
    };

    const result = await syncPay.createPixCharge(plan.price, client, `Slot VIP ${plan.days} Dias - ID ${chatId}`, webhookUrl);
    console.log(`[SYNC_PAY] CreatePix Result for ${chatId}:`, JSON.stringify(result));

    if (result && result.pix_code) {
        // Create the pending VIP slot record
        const insertVip = await env.DATABASE.prepare("INSERT INTO user_vips (user_id, plan_days, payment_id, status) VALUES (?, ?, ?, 'pending')").bind(chatId, plan.days, result.identifier).run();
        const slotId = insertVip.meta.last_row_id;
        console.log(`[PIX_FLOW] Dados inseridos no user_vips, slotId: ${slotId}`);

        await env.DATABASE.prepare("UPDATE users SET last_payment_id = ?, last_vip_slot_id = ? WHERE user_id = ?").bind(result.identifier, slotId, chatId).run();
        console.log(`[PIX_FLOW] User table updated with last_payment_id and last_vip_slot_id`);

        const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(result.pix_code)}`;

        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendPhoto", {
            chat_id: chatId,
            photo: qrCodeUrl,
            caption: `✅ <b>PIX GERADO COM SUCESSO!</b>\n\n💰 Valor: <b>R$ ${plan.price.toFixed(2)}</b>\n\nCopia e Cola abaixo 👇`,
            parse_mode: "HTML"
        });

        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: `<code>${result.pix_code}</code>`,
            parse_mode: "HTML"
        });

        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "⚠️ <i>O seu VIP será ativado automaticamente assim que o pagamento for confirmado. Clique no botão abaixo para verificar se o pagamento já foi aprovado.</i>",
            parse_mode: "HTML",
            reply_markup: {
                inline_keyboard: [
                    [{ text: "✅ Já paguei (Verificar)", callback_data: "verify_payment" }],
                    [{ text: "⬅️ Voltar", callback_data: "sales_page" }]
                ]
            }
        });
    } else {
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "❌ Ocorreu um erro ao gerar o PIX. Tente novamente mais tarde ou entre em contato com o suporte."
        });
    }
}

async function handleDataCollection(msg: any, slot: UserVip, env: Env) {
    const chatId = msg.chat.id;
    const text = msg.text;

    if (!slot.title) {
        await env.DATABASE.prepare("UPDATE user_vips SET title = ? WHERE id = ?").bind(text, slot.id).run();
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "Agora envie o LINK do seu grupo/canal:" });
    } else if (!slot.link) {
        if (text?.startsWith("http")) {
            await env.DATABASE.prepare("UPDATE user_vips SET link = ? WHERE id = ?").bind(text, slot.id).run();
            await env.DATABASE.prepare("UPDATE users SET last_vip_slot_id = NULL WHERE user_id = ?").bind(chatId).run();
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "✅ Informações salvas! Seu NOVO botão aparecerá nas próximas divulgações." });
        } else {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "❌ Link inválido! Envie um link começando com http." });
        }
    }
}

async function handleAdminPanel(msg: any, env: Env) {
    const chatId = msg.chat.id;
    const keyboard = [
        [{ text: "🖊️ Editar Preços", callback_data: "adm_edit_prices" }],
        [{ text: "📝 Editar Copy", callback_data: "adm_edit_copy" }],
        [{ text: "👥 Usuários Ativos", callback_data: "adm_list_users" }],
        [{ text: "📊 Vendas Realizadas", callback_data: "adm_list_sales" }]
    ];

    await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
        chat_id: chatId,
        text: "⚙️ <b>Painel Administrativo VIP</b>",
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: keyboard }
    });
}

async function handleAdminCommands(msg: any, env: Env, ctx: ExecutionContext) {
    const text = msg.text || "";
    const chatId = msg.chat.id;

    if (text === "/status") {
        const totalResult = await env.DATABASE.prepare("SELECT COUNT(*) as count FROM groups").first<{ count: number }>();
        const activeResult = await env.DATABASE.prepare("SELECT COUNT(*) as count FROM groups WHERE status = 'active'").first<{ count: number }>();
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: `📊 <b>Status da Rede</b>\n\nTotal: ${totalResult?.count || 0}\nAtivos: ${activeResult?.count || 0}`,
            parse_mode: "HTML"
        });
        return;
    }

    if (text.startsWith("/editar")) {
        const match = text.match(/\/editar(\d) (.+)/);
        if (match) {
            const index = match[1];
            const content = match[2];
            const parts = content.split(" - ");
            if (parts.length >= 2) {
                const link = parts.pop()?.trim();
                const name = parts.join(" - ").trim();
                await env.DATABASE.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").bind(`bt${index}`, `${name} - ${link}`).run();
                await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `✅ Botão Editar ${index} configurado!\nNome: ${name}\nLink: ${link}` });
            }
        }
    } else if (text === "/ativar") {
        await setSetting(env, 'auto_send', 'on');
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "✅ Ciclo automático ATIVADO!" });
    } else if (text === "/desativar") {
        await setSetting(env, 'auto_send', 'off');
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "❌ Ciclo automático DESATIVADO!" });
    } else if (text === "/enviar") {
        await setSetting(env, 'auto_send', 'on');
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "🚀 Iniciando ciclo em lotes..." });
        ctx.waitUntil(runSendingCycle(env, ctx, 0));
    } else if (text === "/stop") {
        await setSetting(env, 'auto_send', 'off');
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "🛑 Ciclo interrompido com sucesso!" });
    } else if (text.startsWith("/settexto ")) {
        const newText = text.replace("/settexto ", "").trim();
        await env.DATABASE.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('header_text', ?)").bind(newText).run();
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "✅ Texto do cabeçalho atualizado!" });
    } else if (text === "/status_lista") {
        const totalResult = await env.DATABASE.prepare("SELECT COUNT(*) as count FROM groups").first<{ count: number }>();
        const activeResult = await env.DATABASE.prepare("SELECT COUNT(*) as count FROM groups WHERE status = 'active'").first<{ count: number }>();
        const lastGroups = await env.DATABASE.prepare("SELECT title FROM groups WHERE status = 'active' ORDER BY joined_at DESC LIMIT 3").all<{ title: string }>();

        const total = totalResult?.count || 0;
        const active = activeResult?.count || 0;
        const recent = (lastGroups.results || []).map(g => g.title).join(", ") || "Nenhum";

        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: `📊 <b>Status da Rede</b>\n\nTotal: ${total}\nAtivos: ${active}\n\n🕒 <b>Últimos Ativados:</b>\n${recent}`,
            parse_mode: "HTML"
        });
    } else if (text.startsWith("/vip")) {
        const match = text.match(/\/vip(\d+) (.+)/);
        if (match) {
            const index = Number(match[1]);
            const content = match[2];
            const parts = content.split(" - ");
            if (parts.length >= 2 && index >= 1 && index <= 20) {
                const link = parts.pop()?.trim();
                const name = parts.join(" - ").trim();
                await env.DATABASE.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").bind(`vip${index}`, `${name} - ${link}`).run();
                await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `✅ VIP ${index} configurado!` });
            }
        }
    } else if (text.startsWith("/delvip")) {
        const match = text.match(/\/delvip(\d+)/);
        if (match) {
            const index = Number(match[1]);
            await env.DATABASE.prepare("DELETE FROM settings WHERE key = ?").bind(`vip${index}`).run();
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `✅ VIP ${index} removido!` });
        }
    } else if (text.startsWith("/visualizar") || text.startsWith("/vizualizar")) {
        const sharedData = await prepareSharedData(env);
        const header = (await env.DATABASE.prepare("SELECT value FROM settings WHERE key = 'header_text'").first<string>("value")) || "🌟 <b>LISTA PARCEIRA</b> 🌟";

        const gradeA = selectColumnPage(sharedData.allGroups, 1, 0);
        const gradeB = selectColumnPage(sharedData.allGroups, 2, 0);
        const keyboard = generateRotationKeyboardSync(sharedData.bts, gradeA, gradeB, sharedData.clientVips, sharedData.manualVips, sharedData.botUsername);

        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: header,
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: keyboard },
            disable_web_page_preview: true
        });
    } else if (text.startsWith("/setprice ")) {
        const parts = text.split(" ");
        if (parts.length === 3) {
            const days = parts[1];
            const price = parseFloat(parts[2].replace(",", "."));
            await env.DATABASE.prepare("UPDATE plans SET price = ? WHERE days = ?").bind(price, days).run();
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `✅ Preço do plano de ${days} dias atualizado para R$ ${price.toFixed(2)}` });
        }
    } else if (text.startsWith("/setcopy ")) {
        const newCopy = text.replace("/setcopy ", "").trim();
        await env.DATABASE.prepare("UPDATE settings SET value = ? WHERE key = 'sales_copy'").bind(newCopy).run();
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "✅ Copy da página de vendas atualizada!" });
    } else if (text === "/listar") {
        const groups = await env.DATABASE.prepare("SELECT title FROM groups WHERE status = 'active' ORDER BY joined_at ASC").all<{ title: string }>();
        const results = groups.results || [];

        if (results.length === 0) {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: "❌ Nenhum grupo ativo encontrado." });
            return;
        }

        const header = "📋 <b>Lista de Grupos Ativos:</b>\n\n";
        let message = header;

        for (let i = 0; i < results.length; i++) {
            const line = `${i + 1}. ${results[i].title}\n`;

            if ((message + line).length > 4000) {
                await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                    chat_id: chatId,
                    text: message,
                    parse_mode: "HTML"
                });
                message = line; // Start next message with the line that didn't fit
            } else {
                message += line;
            }
        }

        // Send the last chunk
        if (message.length > 0) {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: chatId,
                text: message,
                parse_mode: "HTML"
            });
        }
    } else if (text.startsWith("/ativarvip ")) {
        const parts = text.split(" ");
        if (parts.length === 3) {
            const targetId = parts[1];
            const days = parts[2];
            await env.DATABASE.prepare(`
                UPDATE users SET 
                vip_status = 'active', 
                plan_start = datetime('now'),
                plan_end = datetime('now', '+${days} days'),
                vip_title = NULL,
                vip_link = NULL
                WHERE user_id = ?
            `).bind(targetId).run();
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `✅ VIP ativado para o usuário ${targetId} por ${days} dias.` });
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: Number(targetId),
                text: `🌟 <b>SEU ACESSO VIP FOI ATIVADO!</b>\n\nAgora você precisa configurar o botão que aparecerá no topo das nossas listas.\n\n1️⃣ Envie agora o <b>TÍTULO</b> do seu botão (Ex: <i>Meu Grupo VIP</i>)\n2️⃣ Em seguida, envie o <b>LINK</b> (Ex: <i>https://t.me/seugrupo</i>)\n\n👇 <b>Digite agora o TÍTULO desejado:</b>`,
                parse_mode: "HTML"
            });
        }
    } else if (text.startsWith("/cancelarvip ")) {
        const targetId = text.replace("/cancelarvip ", "").trim();
        await env.DATABASE.prepare("UPDATE users SET vip_status = 'none', plan_end = NULL WHERE user_id = ?").bind(targetId).run();
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `❌ VIP cancelado para o usuário ${targetId}.` });
    } else if (text.startsWith("/estendervip ")) {
        const parts = text.split(" ");
        if (parts.length === 3) {
            const targetId = parts[1];
            const days = parts[2];
            await env.DATABASE.prepare(`
                UPDATE users SET 
                plan_end = datetime(plan_end, '+${days} days')
                WHERE user_id = ? AND vip_status = 'active'
            `).bind(targetId).run();
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `➕ VIP estendido para o usuário ${targetId} por mais ${days} dias.` });
        }
    } else if (text === "/recuperar") {
        ctx.waitUntil(handleAutomatedRecovery(chatId, env));
    } else if (text === "/debug_db") {
        // isAdmin is guaranteed by caller, but we can verify chatId if needed
        try {
            const tableInfo = await env.DATABASE.prepare("PRAGMA table_info(groups)").all();
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: chatId,
                text: `📊 <b>Schema de Groups:</b>\n<pre>${JSON.stringify(tableInfo.results, null, 2)}</pre>`,
                parse_mode: "HTML"
            });
        } catch (e: any) {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", { chat_id: chatId, text: `❌ Erro: ${e.message}` });
        }
    } else if (text.startsWith("/add_grupo ")) {
        const parts = text.split(" ");
        if (parts.length >= 2) {
            const id = parseInt(parts[1]);
            const title = parts.slice(2).join(" ") || "Manual Add";
            await registerGroup(env, { id, title, type: "manual" }, chatId);
        }
    } else if (text === "/send-test") {
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "🚀 Teste de envio do Worker! O bot está operacional."
        });
    }
}

async function runSendingCycle(env: Env, ctx: ExecutionContext, offset = 0, explicitWorkerUrl?: string) {
    try {
        console.log(`[CICLO] Iniciando ciclo (Offset: ${offset})...`);
        const autoSend = await getSetting(env, 'auto_send');
        if (autoSend !== 'on') return;

        let workerUrl = explicitWorkerUrl;
        if (!workerUrl) {
            workerUrl = await getSetting(env, 'worker_url') || "";
        }

        const groupsResult = await env.DATABASE.prepare("SELECT * FROM groups WHERE status='active' ORDER BY joined_at ASC").all<Group>();
        const allGroups = groupsResult.results || [];

        console.log(`[CICLO] Total de grupos ativos encontrados: ${allGroups.length}`);

        if (allGroups.length === 0) {
            console.log("[CICLO] Nenhum grupo ativo. Abortando.");
            return;
        }

        const BATCH_SIZE = 15;
        const batchGroups = allGroups.slice(offset, offset + BATCH_SIZE);

        if (batchGroups.length === 0) {
            const activeCount = allGroups.length;
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: Number(env.TELEGRAM_ADMIN_ID),
                text: `✅ <b>Envio Completo!</b> Total: ${activeCount}`
            });
            return;
        }

        if (offset === 0) {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: Number(env.TELEGRAM_ADMIN_ID),
                text: `🔄 <b>Iniciando ciclo...</b> Total: ${allGroups.length}`
            });
        }

        const stats = { success: 0, failed: 0 };
        const sharedData = await prepareSharedData(env);

        for (const group of batchGroups) {
            await sleep(350); // Increased sleep for stability
            const result = await sendListToGroup(group, env, sharedData);

            if (!result.ok) {
                console.log(`[CICLO] Falha no grupo ${group.chat_id}: ${result.description || JSON.stringify(result)}`);
            }

            if (result.ok) stats.success++;
            else stats.failed++;
        }

        const nextOffset = offset + BATCH_SIZE;
        if (nextOffset < allGroups.length && workerUrl) {
            const nextUrl = `${workerUrl}?batch_start=${nextOffset}`;
            const batchReq = new Request(nextUrl, { method: 'GET' });
            const fetcher = env.SELF_SERVICE ? env.SELF_SERVICE : { fetch: (req: Request) => fetch(req) };

            ctx.waitUntil(fetcher.fetch(batchReq).catch(e => console.error("Batch Trigger Error:", e)));
        } else if (nextOffset >= allGroups.length) {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
                chat_id: Number(env.TELEGRAM_ADMIN_ID),
                text: `✅ <b>Envio Concluído!</b>`
            });
        }

    } catch (e: any) {
        console.error('[CICLO_FATAL]', e);
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: Number(env.TELEGRAM_ADMIN_ID),
            text: `🚨 <b>CRASH NO CICLO:</b> ${e.message}`
        });
    }
}

async function prepareSharedData(env: Env): Promise<any> {
    const bts = await getBtButtons(env);
    const imageUrl = (await getSetting(env, 'image_url')) || "https://i.ibb.co/hkWDMWs/image.png";
    const clientVips = await getActiveClientVips(env);
    const manualVips: any = {};
    for (let i = 1; i <= 3; i++) {
        const val = await getSetting(env, `vip${i}`);
        if (val) {
            const parts = val.split(" - ");
            const link = parts.pop()?.trim();
            const text = parts.join(" - ").trim();
            manualVips[i] = { active: true, text, link };
        }
    }
    const allGroupsRes = await env.DATABASE.prepare("SELECT * FROM groups WHERE status='active' ORDER BY joined_at ASC").all<Group>();
    const allGroups = allGroupsRes.results || [];

    let botUsername = "bot_username";
    try {
        const botUser = await telegramApi(env.TELEGRAM_BOT_TOKEN, "getMe", {});
        if (botUser.ok) botUsername = botUser.result.username;
    } catch (e) { }

    const caption = `🚀 <b>QUER VER SEU GRUPO CRESCER?</b> 🚀
Participe agora da maior rede de divulgação automática do Telegram!

✅ <b>100% Grátis e Automático</b>
📈 <b>Resultados Reais Todos os Dias</b>

👇 <b>CONFIRA OS MELHORES GRUPOS ABAIXO</b>`;

    return { bts, clientVips, manualVips, botUsername, caption, allGroups };
}

async function getVipSetting(env: Env, pos: number) {
    const val = await getSetting(env, `vip${pos}`);
    if (!val) return null;
    try {
        return JSON.parse(val);
    } catch (e) {
        return null;
    }
}

async function getBotSettings(env: Env) {
    const res = await env.DATABASE.prepare("SELECT key, value FROM settings").all<{ key: string, value: string }>();
    const settings: any = {};
    if (res.results) {
        for (const row of res.results) {
            settings[row.key] = row.value;
        }
    }
    return settings;
}

function generateRotationKeyboardSync(bts: any[], gradeA: Group[], gradeB: Group[], clientVips: any[], manualVips: any, botUsername: string) {
    const keyboard: any[][] = [];
    const botUrl = `https://t.me/${botUsername}`;

    // --- Block 0: AUTO VIPs (Full Rows at the very top) ---
    for (const vip of clientVips) {
        if (vip.link && vip.name) {
            keyboard.push([{ text: `💎 ${vip.name.toUpperCase()} 💎`, url: vip.link }]);
        }
    }

    // --- Block 1: Top ---
    if (bts[1]) keyboard.push([{ text: bts[1].name, url: bts[1].link }]);

    const vip1 = manualVips[1];
    if (vip1 && vip1.active) keyboard.push([{ text: `⭐ ${vip1.text}`, url: vip1.link }]);

    if (bts[2]) keyboard.push([{ text: bts[2].name, url: bts[2].link }]);

    // --- Grade A ---
    for (let i = 0; i < gradeA.length; i += 2) {
        const row = [];
        row.push({ text: gradeA[i].title, url: gradeA[i].invite_link || botUrl });
        if (gradeA[i + 1]) {
            row.push({ text: gradeA[i + 1].title, url: gradeA[i + 1].invite_link || botUrl });
        }
        keyboard.push(row);
    }

    // --- Block 2: Middle ---
    if (bts[3]) keyboard.push([{ text: bts[3].name, url: bts[3].link }]);
    const vip2 = manualVips[2];
    if (vip2 && vip2.active) keyboard.push([{ text: `⭐ ${vip2.text}`, url: vip2.link }]);
    if (bts[4]) keyboard.push([{ text: bts[4].name, url: bts[4].link }]);

    // (clientVips removed from here)

    // --- Grade B ---
    for (let i = 0; i < gradeB.length; i += 2) {
        const row = [];
        row.push({ text: gradeB[i].title, url: gradeB[i].invite_link || botUrl });
        if (gradeB[i + 1]) {
            row.push({ text: gradeB[i + 1].title, url: gradeB[i + 1].invite_link || botUrl });
        }
        keyboard.push(row);
    }

    // --- Block 3: Bottom ---
    if (bts[5]) keyboard.push([{ text: bts[5].name, url: bts[5].link }]);
    const vip3 = manualVips[3];
    if (vip3 && vip3.active) keyboard.push([{ text: `⭐ ${vip3.text}`, url: vip3.link }]);
    if (bts[6]) keyboard.push([{ text: bts[6].name, url: bts[6].link }]);

    // (clientVips removed from here)

    keyboard.push([
        { text: "➕ Adicionar", url: `https://t.me/${botUsername}?startgroup=true` },
        { text: "📂 Ver todos", url: "https://zaretx.shop" }
    ]);

    return keyboard;
}

async function activateVipSlot(env: Env, slot: UserVip) {
    if (slot.status === 'completed') return;

    await env.DATABASE.prepare(`
        UPDATE user_vips SET 
        status = 'completed',
        plan_start = datetime('now'),
        plan_end = datetime('now', '+' || ? || ' days')
        WHERE id = ?
    `).bind(slot.plan_days, slot.id).run();

    // Update user state to point to this slot for data collection
    await env.DATABASE.prepare("UPDATE users SET last_vip_slot_id = ? WHERE user_id = ?").bind(slot.id, slot.user_id).run();

    await sendVipTutorial(env, slot);
}

async function sendVipTutorial(env: Env, slot: UserVip) {
    await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
        chat_id: slot.user_id,
        text: `🥳 <b>PAGAMENTO CONFIRMADO!</b>\n\nSeu acesso VIP de <b>${slot.plan_days} dias</b> foi ativado com sucesso! 🎉\n\n🚀 <b>TUTORIAL DE CONFIGURAÇÃO:</b>\n\nAgora você precisa configurar o botão deste slot. Siga os passos abaixo:\n\n1️⃣ Envie agora o <b>TÍTULO</b> do seu botão (Ex: <i>Meu Grupo VIP</i>)\n2️⃣ Em seguida, envie o <b>LINK</b> (Ex: <i>https://t.me/seugrupo</i>)\n\n👇 <b>Digite agora o TÍTULO desejado:</b>`,
        parse_mode: "HTML"
    });
}

async function sendListToGroup(group: Group, env: Env, sharedData: any) {
    const { allGroups, bts, clientVips, manualVips, botUsername, caption } = sharedData;

    const totalColumns = Math.ceil(allGroups.length / 10);
    let k = group.next_column_index || 1;
    const gradeA = selectColumnPage(allGroups, k, group.chat_id);
    let kNext = (k % (totalColumns || 1)) + 1;
    const gradeB = selectColumnPage(allGroups, kNext, group.chat_id);

    const keyboard = generateRotationKeyboardSync(bts, gradeA, gradeB, clientVips, manualVips, botUsername);

    const result = await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
        chat_id: group.chat_id,
        text: caption,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: keyboard },
        disable_web_page_preview: true
    });

    if (result.ok) {
        await env.DATABASE.prepare("UPDATE groups SET failure_count = 0 WHERE chat_id = ?").bind(String(group.chat_id)).run();
        let nextCol = (k % (totalColumns || 1)) + 1;
        await env.DATABASE.prepare("UPDATE groups SET next_column_index = ? WHERE chat_id = ?").bind(nextCol, String(group.chat_id)).run();
    } else {
        await env.DATABASE.prepare("UPDATE groups SET failure_count = failure_count + 1 WHERE chat_id = ?").bind(String(group.chat_id)).run();

        const errDesc = result.description || "";
        if (errDesc.includes("Forbidden") || errDesc.includes("chat not found") || errDesc.includes("kicked") || errDesc.includes("deactivated")) {
            await env.DATABASE.prepare("UPDATE groups SET status = 'invalid' WHERE chat_id = ?").bind(String(group.chat_id)).run();
        }
    }

    return result;
}
async function handleAutomatedRecovery(chatId: number, env: Env) {
    try {
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: "🔄 <b>Iniciando recuperação automática...</b>\n\nO bot ficará offline por alguns segundos para ler o histórico do Telegram.",
            parse_mode: "HTML"
        });

        const workerUrl = await getSetting(env, 'worker_url');

        // 1. Delete Webhook (starts buffering or allows getUpdates)
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "deleteWebhook", { drop_pending_updates: false });

        await sleep(3000);

        // 2. Get Updates (Telegram stores up to 24h of updates in the buffer)
        const updatesResult = await telegramApi(env.TELEGRAM_BOT_TOKEN, "getUpdates", { limit: 100, timeout: 0 });

        let recoveredCount = 0;
        if (updatesResult.ok && Array.isArray(updatesResult.result)) {
            for (const update of updatesResult.result) {
                // Check all possible update types for chat IDs
                const msg = update.message || update.channel_post || update.my_chat_member || update.chat_member;
                if (msg && msg.chat && msg.chat.type !== "private") {
                    const existing = await env.DATABASE.prepare("SELECT * FROM groups WHERE chat_id = ?").bind(String(msg.chat.id)).first();
                    if (!existing) {
                        const link = await registerGroup(env, {
                            id: msg.chat.id,
                            title: msg.chat.title || "Recovered",
                            type: msg.chat.type,
                            username: msg.chat.username
                        });
                        if (link) recoveredCount++;
                    }
                }
            }
        }

        // 3. Re-set Webhook
        if (workerUrl) {
            await telegramApi(env.TELEGRAM_BOT_TOKEN, "setWebhook", { url: workerUrl });
        } else {
            // Fallback if worker_url is not set
            console.error("Worker URL not found in settings during recovery cleanup.");
        }

        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: `✅ <b>Recuperação concluída!</b>\n\nGrupos novos detectados e inscritos: <b>${recoveredCount}</b>\n\nO bot já está online e processando mensagens normalmente.`,
            parse_mode: "HTML"
        });
    } catch (e: any) {
        console.error("Recovery Error:", e);
        await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
            chat_id: chatId,
            text: `❌ <b>Erro na recuperação:</b> ${e.message}`,
            parse_mode: "HTML"
        });
    }
}
async function sendSalesPage(chatId: number, env: Env) {
    const salesCopy = await env.DATABASE.prepare("SELECT value FROM settings WHERE key = 'sales_copy'").first<string>("value");
    const plans = await getPlans(env);

    let fullMessage = (salesCopy || "🔥 <b>Turbine suas vendas!</b>").replace(/\\n/g, '\n');
    let keyboard: any[][] = [];

    for (const plan of plans) {
        let buttonText = `💎 ${plan.days} Dias - R$ ${plan.price.toFixed(2).replace('.', ',')}`;
        if (plan.days === 1) {
            buttonText = `💎 1 Dia (TESTE) - R$ ${plan.price.toFixed(2).replace('.', ',')}`;
        } else if (plan.days === 15) {
            buttonText = `💎 15 Dias (+ 1 DIA BÔNUS) - R$ ${plan.price.toFixed(2).replace('.', ',')}`;
        }
        keyboard.push([{ text: buttonText, callback_data: `buy_plan_${plan.days}` }]);
    }

    keyboard.push([{ text: "⬅️ Voltar", callback_data: "start_page" }]);

    await telegramApi(env.TELEGRAM_BOT_TOKEN, "sendMessage", {
        chat_id: chatId,
        text: fullMessage,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: keyboard }
    });
}
