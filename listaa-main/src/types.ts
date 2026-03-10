export interface Env {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_ADMIN_ID: string;
  PUBLIC_LIST_LINK: string;
  SYNCPAY_CLIENT_ID: string;
  SYNCPAY_CLIENT_SECRET: string;
  SELF_SERVICE: any;
}

export interface GroupRow {
  id: number;
  chat_id: string;
  type: string;
  title: string;
  username: string | null;
  invite_link?: string | null;
  joined_at: number;
  status: 'active' | 'postponed' | 'invalid';
  next_column_index: number;
  failure_count: number;
}

export interface SettingsRow {
  key: string;
  value: string;
}

// Telegram API Types (Simplified)
export interface Update {
  update_id: number;
  message?: Message;
  channel_post?: Message;
  my_chat_member?: ChatMemberUpdated;
  callback_query?: CallbackQuery;
}

export interface Message {
  message_id: number;
  from?: User;
  chat: Chat;
  text?: string;
  entities?: MessageEntity[];
}

export interface ChatMemberUpdated {
  chat: Chat;
  from: User;
  date: number;
  old_chat_member: ChatMember;
  new_chat_member: ChatMember;
}

export interface CallbackQuery {
  id: string;
  from: User;
  message?: Message;
  data?: string;
}

export interface User {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
}

export interface Chat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
}

export interface ChatMember {
  status: string;
  user: User;
}

export interface MessageEntity {
  type: string;
  offset: number;
  length: number;
}
