-- Groups table
CREATE TABLE IF NOT EXISTS groups (
    chat_id INTEGER PRIMARY KEY,
    type TEXT NOT NULL,
    -- 'group', 'supergroup', 'channel'
    title TEXT NOT NULL,
    username TEXT,
    invite_link TEXT,
    status TEXT DEFAULT 'active',
    -- 'active', 'invalid'
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    failure_count INTEGER DEFAULT 0,
    next_column_index INTEGER DEFAULT 0,
    member_count INTEGER DEFAULT 0,
    added_by INTEGER
);

-- Settings table for dynamic configurations
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Users table for VIP tracking
CREATE TABLE IF NOT EXISTS users (
    user_id INTEGER PRIMARY KEY,
    username TEXT,
    full_name TEXT,
    vip_status TEXT DEFAULT 'none',
    plan_start DATETIME,
    plan_end DATETIME,
    cpf TEXT,
    email TEXT,
    phone TEXT,
    last_plan_days INTEGER,
    last_payment_id TEXT,
    last_vip_slot_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_vips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT,
    link TEXT,
    plan_days INTEGER,
    plan_start DATETIME,
    plan_end DATETIME,
    payment_id TEXT UNIQUE,
    status TEXT DEFAULT 'pending'
);

-- Plans table
CREATE TABLE IF NOT EXISTS plans (
    days INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    price REAL NOT NULL,
    active INTEGER DEFAULT 1 -- 1 for true, 0 for false
);

-- Sales log
CREATE TABLE IF NOT EXISTS sales_log (
    id TEXT PRIMARY KEY, -- external payment id
    user_id INTEGER NOT NULL,
    plan_days INTEGER NOT NULL,
    amount REAL NOT NULL,
    status TEXT DEFAULT 'pending', -- 'pending', 'approved', 'expired'
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Initial settings
INSERT OR IGNORE INTO settings (key, value) VALUES ('auto_send', 'off');
INSERT OR IGNORE INTO settings (key, value) VALUES ('header_text', '🌟 <b>LISTA PARCEIRA</b> 🌟\n\nDivulgue seu canal aqui!');
INSERT OR IGNORE INTO settings (key, value) VALUES ('image_url', 'https://pub-8b6a3b2b0a9e4b6d9e0b1c2a0b1c2a0b.r2.dev/placeholder.jpg');
INSERT OR IGNORE INTO settings (key, value) VALUES ('sales_copy', '🔥 <b>DOMINE O TOPO DA REDE E MULTIPLIQUE SEUS RESULTADOS</b>\n\nAo ativar o <b>DESTAQUE VIP</b>, seu grupo aparece:\n\n🚀 Sempre em <b>PRIMEIRO LUGAR</b>\n📢 Em 100% das divulgações automáticas\n👀 Com visibilidade máxima para toda a rede\n📈 Alcance diário estimado de 3.000 a 12.000 usuários ativos\n🔥 Muito mais cliques, membros e vendas\n\nEnquanto o plano estiver ativo, seu botão permanece fixo no topo — acima de todos os outros.\n\nNão é só aparecer.\nÉ dominar a atenção.\n\n💎 <b>PLANOS DE DESTAQUE VIP</b>\n\n💎 <b>1 DIA – R$ 9,99</b>\n👀 Até 3.000 visualizações\n👥 Potencial de 300 a 800 novos membros\n⚡ Ideal para teste e validação rápida\n\n💎 <b>3 DIAS – R$ 25,99</b>\n👀 Até 9.000 visualizações\n👥 Potencial de 1.000 a 2.500 novos membros\n📈 Crescimento acelerado e consistente\n\n💎 <b>7 DIAS – R$ 49,99</b>\n👀 Até 25.000 visualizações\n👥 Potencial de 3.000 a 7.000 novos membros\n🔥 Alta exposição contínua\n🏆 Autoridade na rede\n\n💎 <b>15 DIAS (+1 BÔNUS) – R$ 69,99</b>\n👀 Até 60.000 visualizações\n👥 Potencial de 8.000 a 15.000 novos membros\n🚀 Domínio total da lista\n📊 Máxima entrega e conversão\n💰 Ideal para quem quer escalar vendas');

-- Default plans
INSERT OR IGNORE INTO plans (days, name, price, description) VALUES (1, '💎 1 DIA (TESTE)', 9.99, 'Ideal para testar o impacto do destaque VIP.');
INSERT OR IGNORE INTO plans (days, name, price, description) VALUES (3, '🚀 3 DIAS', 25.99, 'Mais exposição, mais alcance, mais resultados.');
INSERT OR IGNORE INTO plans (days, name, price, description) VALUES (7, '🔥 7 DIAS', 49.99, 'Uma semana inteira no topo da lista.');
INSERT OR IGNORE INTO plans (days, name, price, description) VALUES (15, '👑 15 DIAS + 1 DIA BÔNUS', 69.99, 'O plano mais escolhido. Máxima autoridade e visibilidade prolongada.');