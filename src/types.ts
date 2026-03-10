import { D1Database, ExecutionContext, ScheduledEvent } from "@cloudflare/workers-types";

export interface Env {
    DATABASE: D1Database;
    TELEGRAM_BOT_TOKEN: string;
    TELEGRAM_ADMIN_ID: string;
    SYNCPAY_CLIENT_ID: string;
    SYNCPAY_CLIENT_SECRET: string;
    SELF_SERVICE?: { fetch: (req: Request) => Promise<Response> };
}

export interface Group {
    chat_id: number;
    type: string;
    title: string;
    username: string | null;
    invite_link: string | null;
    status: 'active' | 'invalid';
    joined_at: string;
    failure_count: number;
    next_column_index: number;
    member_count: number;
}

export interface Setting {
    key: string;
    value: string;
}

export interface User {
    user_id: number;
    username: string | null;
    full_name: string | null;
    vip_status: 'none' | 'active';
    vip_title: string | null;
    vip_link: string | null;
    plan_start: string | null;
    plan_end: string | null;
    created_at: string;
    cpf?: string | null;
    email?: string | null;
    phone?: string | null;
    last_plan_days?: number | null;
    last_payment_id?: string | null;
    last_vip_slot_id?: number | null;
}

export interface UserVip {
    id: number;
    user_id: number;
    title: string | null;
    link: string | null;
    plan_days: number;
    plan_start: string;
    plan_end: string;
    payment_id: string;
    status: 'pending' | 'completed';
}

export interface Plan {
    days: number;
    name: string;
    description: string | null;
    price: number;
    active: number;
}

export interface TelegramUpdate {
    update_id: number;
    message?: TelegramMessage;
    channel_post?: TelegramMessage;
    callback_query?: TelegramCallbackQuery;
    my_chat_member?: {
        chat: TelegramChat;
        new_chat_member: {
            status: string;
            user: {
                id: number;
                is_bot: boolean;
                username?: string;
            };
        };
        from: {
            id: number;
            is_bot: boolean;
            first_name: string;
            username?: string;
        };
    };
}

export interface TelegramChat {
    id: number;
    type: string;
    title?: string;
    username?: string;
}

export interface TelegramMessage {
    message_id: number;
    chat: TelegramChat;
    text?: string;
    from?: {
        id: number;
        first_name: string;
        username?: string;
    };
}

export interface TelegramCallbackQuery {
    id: string;
    from: {
        id: number;
        first_name: string;
        username?: string;
    };
    message?: TelegramMessage;
    data: string;
}
