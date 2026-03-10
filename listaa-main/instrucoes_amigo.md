# Instruções para Criar o Bot de Lista Parceira (Clone)

Este documento contém todos os requisitos e a lógica do bot para você passar para o seu **Antigravity**. Copie o texto abaixo e cole no chat dele.

---

# Proposta de Projeto: Bot de Lista Parceira (Telegram)

## 🛠 Tecnologia
- **Plataforma:** Cloudflare Workers
- **Banco de Dados:** Cloudflare D1 (SQL)
- **Linguagem:** TypeScript
- **API:** Telegram Bot API (Webhooks)

## 📋 Funcionalidades Principais

### 1. Comandos de Administrador
- `/enviar`: Inicia o ciclo de envio manual (precisa de pelo menos 2 grupos ativos).
- `/stop`: Para o ciclo de envio atual.
- `/formar`: Força a atualização da lista (organiza grupos em 3 colunas).
- `/verificar`: Verifica se o bot ainda é administrador nos grupos/canais e remove os inválidos.
- `/bt1 [Nome] - [Link]` até `/bt6`: Configura botões fixos na lista.
- `/vip1 [Nome] - [Link] - [Dias]` até `/vip6`: Configura botões VIP (com tempo de expiração) que aparecem no menu `/start`.
- `/delete`: Remove permanentemente do banco de dados todos os grupos marcados como "inválidos".
- `/botoes`: Mostra todos os botões configurados (fixos e VIPs).
- `/config`: Mostra a configuração atual do bot.

### 2. Lógica do Comando `/start`
- **No Privado:** 
    1. Envia uma mensagem de boas-vindas formatada em HTML.
    2. Mostra botões de "Adicionar Grupo" e "Adicionar Canal" com links `startgroup` e `startchannel`.
    3. Após **20 segundos**, envia uma segunda mensagem com links de parceiros e botões VIP configurados via `/vipX`.
- **Em Grupos/Canais:** Confirma que o grupo foi conectado com sucesso.

### 3. Ciclo de Envio Automático (Cron)
- **Frequência:** A cada 2 horas (`0 */2 * * *`).
- **Conteúdo do Envio:**
    1. Uma imagem de cabeçalho (banner).
    2. Texto do cabeçalho formatado.
    3. Uma lista de grupos parceiros organizada em 3 colunas principais (Geral, VIP, Premium), selecionando 10 grupos por página em cada ciclo (rotação circular).
    4. Botões fixos configurados (`/bt1` a `/bt6`).
    5. Botão VIP fixo "🚀 𝗕𝗢𝗧 𝗩𝗜𝗣 𝗠𝗘𝗟𝗛𝗢𝗥 𝗧𝗔𝗫𝗔 🚀" e botão "➕ Adicionar".
- **Relatório Final:** Após cada ciclo, envia um relatório detalhado para o Admin:
  ```
  ✅ Envio finalizado!
  📨 Sucesso: [X]
  ⚠️ Falhas: [Y] (restritos: [Z])
  📊 Total de grupos: [Total]
  ```

### 4. Regras de Negócio
- **Validação de Membros:** O bot deve verificar se o grupo/canal tem pelo menos 100 membros ao ser adicionado.
- **Auto-limpeza:** Se o bot falhar ao enviar a lista para um grupo 3 vezes seguidas, o grupo é marcado como "inválido".
- **Wrap-around:** A lista circular garante que todos os grupos sejam divulgados igualmente.

## ⚙ Configuração do Ambiente (`wrangler.toml`)
- Variáveis necessárias: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_ID`.
- Cron: `crons = ["0 */2 * * *"]`.
- Banco D1: Bind `DB`.

---

**Antigravity, por favor implemente este bot seguindo exatamente os requisitos acima, usando o código mais otimizado possível para Cloudflare Workers.**
