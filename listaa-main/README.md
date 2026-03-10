# Lista Parceira Bot

Bot de Telegram para listas de troca de divulgação (Cross-promotion), rodando em Cloudflare Workers com D1 Database.

## Estrutura
- **src/index.ts**: Worker principal (Webhook + Cron).
- **src/utils.ts**: Lógica de construção de mensagens, teclado e banco de dados.
- **src/types.ts**: Definições de tipos TypeScript.
- **schema.sql**: Estrutura do banco de dados D1.

## Pré-requisitos
- Conta na Cloudflare.
- Node.js e NPM instalados.
- Wrangler CLI instalado (`npm install -g wrangler`).
- Um Bot criado no @BotFather.

## Configuração e Deploy

### 1. Login e Setup
```bash
wrangler login
```

### 2. Criar Banco de Dados D1
```bash
wrangler d1 create lista-parceira-db
```
Copie o `database_id` gerado e coloque no arquivo `wrangler.toml`.

### 3. Aplicar Schema
```bash
wrangler d1 execute lista-parceira-db --file=./schema.sql
```

### 4. Definir Variáveis de Ambiente (Segredos)
Você deve configurar os tokens:
```bash
wrangler secret put TELEGRAM_BOT_TOKEN
# Cole o token do BotFather

wrangler secret put TELEGRAM_ADMIN_ID
# Cole o seu ID numérico do Telegram (ex: 12345678)

wrangler secret put PUBLIC_LIST_LINK
# Cole o link do canal oficial (ex: https://t.me/SuaLista)
```

### 5. Configurar Webhook
Após o deploy, você precisa dizer ao Telegram para enviar as mensagens para o seu Worker.
```bash
# Deploy primeiro
wrangler deploy

# Pegue a URL do worker (ex: https://lista-parceira-bot.subdomain.workers.dev)
# Configure via curl ou navegador:
curl "https://api.telegram.org/bot<SEU_TOKEN>/setWebhook?url=https://<SUA_URL_WORKER>"
```

## Comandos Admin
O bot só responde a comandos vindos do `TELEGRAM_ADMIN_ID`.

- **/bt1** a **/bt6**: Configura botões fixos. Ex: `/bt1 Canal Oficial - https://t.me/link`
- **/ativar {1|2|3}**: Ativa slot VIP. Ex: `/ativar 1 VIP Gold - https://t.me/gold`
- **/desativar {1|2|3}**: Desativa slot VIP.
- **/desativar listar**: Mostra status dos VIPs.
- **/enviar**: Liga o envio automático (4h) e dispara um envio imediato.
- **/stop**: Para o envio automático.
- **/formar**: Mostra estatísticas de grupos conectados.
- **/verificar**: Remove grupos onde o bot não é adm ou foi expulso.

## Usuário Comum
- **/start**: Mostra botão de participar.
- **Deep Link**: Ao adicionar o bot em grupos/canais com permissão admin, ele entra na lista automaticamente.
