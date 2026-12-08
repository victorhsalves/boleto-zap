# BoletoZap

Monitora diariamente duas caixas de e-mail (Gmail via API OAuth2 somente leitura e Outlook via IMAP com senha de app), compara mensagens com um registro de regras (assunto e/ou destinatario) e envia o boleto/anexo — ou um alerta de texto — para o seu proprio numero no WhatsApp, usando a biblioteca Baileys (protocolo WhatsApp Web, nao oficial).

## Requisitos

- Node.js 18+
- Conta Gmail com projeto no Google Cloud
- Conta Outlook/Microsoft 365 com senha de aplicativo
- Numero de WhatsApp para receber os alertas

## Instalacao

```powershell
cd C:\Users\victo\Projects\personal\BoletoZap
npm install
copy .env.example .env
copy config\rules.example.json config\rules.json
```

Na homelab (disco limitado), prefira o install sem opcionais (pula `sharp` do Baileys e o QR no terminal):

```bash
npm run install:homelab
```

Edite `.env` e `config\rules.json` com seus dados.

## Variaveis de ambiente (`.env`)

Copie de `.env.example`. Resumo do que cada grupo faz:

### Gmail

| Variavel | Padrao / notas |
|----------|----------------|
| `GMAIL_ENABLED` | `true` — desliga o conector com `false` |
| `GMAIL_CLIENT_ID` | Client ID OAuth (obrigatorio se Gmail ligado, ou use o JSON) |
| `GMAIL_CLIENT_SECRET` | Client Secret OAuth |
| `GMAIL_REDIRECT_URI` | `http://localhost:3000/oauth2callback` |
| `GMAIL_REFRESH_TOKEN` | Refresh token com escopo `gmail.readonly` |
| `GMAIL_CREDENTIALS_PATH` | `./credentials/gmail-oauth.json` (alternativa a ID/secret no `.env`) |
| `GMAIL_TOKEN_PATH` | `./credentials/gmail-token.json` (alternativa ao refresh no `.env`) |
| `GMAIL_USER` | `me` (userId da API Gmail) |

### Outlook

| Variavel | Padrao / notas |
|----------|----------------|
| `OUTLOOK_ENABLED` | `true` — desliga o conector com `false` |
| `OUTLOOK_USER` | E-mail IMAP (obrigatorio se Outlook ligado) |
| `OUTLOOK_APP_PASSWORD` | Senha de aplicativo |
| `OUTLOOK_HOST` | `outlook.office365.com` |
| `OUTLOOK_PORT` | `993` |
| `OUTLOOK_TLS` | `true` |

### WhatsApp (Baileys) e CallMeBot

| Variavel | Padrao / notas |
|----------|----------------|
| `WHATSAPP_NUMBER` | Destino: DDI+DDD+numero, so digitos (ex.: `5511987654321`). No self-send, use **exatamente** o numero da sessao pareada |
| `WHATSAPP_SESSION_PATH` | `./auth_info_baileys` |
| `CALLMEBOT_ENABLED` | `false` — fallback opcional de texto |
| `CALLMEBOT_API_KEY` | Chave CallMeBot (so se habilitado) |
| `CALLMEBOT_PHONE` | Telefone CallMeBot (so se habilitado) |

### Regras

| Variavel | Padrao / notas |
|----------|----------------|
| `RULES_PATH` | `./config/rules.json` |
| `LOOKBACK_DAYS` | `2` — quantos dias para tras buscar e-mails. Aumente (ex.: `15`) para testes com mensagens antigas |

O app nao tem cron interno: agende no sistema (crontab/Task Scheduler) a execucao de `node src/index.js`.

## 1. Gmail (OAuth2, somente leitura)

### Criar projeto e ativar a API

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) logado na conta do Gmail que sera monitorada.
2. Crie um projeto (ex.: `BoletoZap-Gmail`) e selecione-o.
3. Em **APIs e servicos > Biblioteca**, ative a **Gmail API**.

### Tela de consentimento OAuth

1. **APIs e servicos > Tela de consentimento OAuth**.
2. Tipo de usuario: **Externo** (conta pessoal) → criar.
3. Preencha nome do app, e-mail de suporte e e-mail do desenvolvedor.
4. Em **Escopos**, adicione somente:

   `https://www.googleapis.com/auth/gmail.readonly`

5. Em **Usuarios de teste**, adicione o e-mail da caixa monitorada (obrigatorio enquanto o app estiver em Testing).
6. Salve ate o fim.

### Criar Client ID e Client Secret

Para gerar o refresh token no [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/), use um client do tipo **Aplicativo da Web** (Desktop sozinho costuma dar `redirect_uri_mismatch`):

1. **APIs e servicos > Credenciais > + Criar credenciais > ID do cliente OAuth**.
2. Tipo: **Aplicativo da Web**.
3. Em **URIs de redirecionamento autorizados**, cadastre **exatamente**:

   `https://developers.google.com/oauthplayground`

4. Crie e copie o **Client ID** e o **Client Secret** para `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET`, **ou** baixe o JSON e salve como `credentials/gmail-oauth.json` (`GMAIL_CREDENTIALS_PATH`).

Use no `.env` o **mesmo** client com que o refresh token foi gerado.

### Gerar o refresh token

1. Abra o [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/).
2. Engrenagem → marque **Use your own OAuth credentials** → cole Client ID e Secret.
3. No escopo, use: `https://www.googleapis.com/auth/gmail.readonly`.
4. **Authorize APIs** → entre com o e-mail monitorado → aceite.
5. **Exchange authorization code for tokens** → copie o **Refresh token**.
6. Salve em `GMAIL_REFRESH_TOKEN` no `.env`, ou em `credentials/gmail-token.json`:

```json
{
  "refresh_token": "SEU_REFRESH_TOKEN",
  "token_type": "Bearer"
}
```

Se aparecer `400: redirect_uri_mismatch`, a URI do Playground nao esta cadastrada nesse client — volte ao passo do client Web.

## 2. Outlook (IMAP + senha de app)

1. Ative a autenticacao em duas etapas na conta Microsoft.
2. Crie uma **senha de aplicativo** em [Seguranca da conta Microsoft](https://account.microsoft.com/security).
3. No `.env`:

```env
OUTLOOK_ENABLED=true
OUTLOOK_USER=seu.email@outlook.com
OUTLOOK_APP_PASSWORD=xxxx-xxxx-xxxx-xxxx
OUTLOOK_HOST=outlook.office365.com
OUTLOOK_PORT=993
OUTLOOK_TLS=true
```

Para testar so o Gmail: `OUTLOOK_ENABLED=false`.

## 3. WhatsApp (Baileys — pareamento por QR)

O envio usa `@whiskeysockets/baileys` (WhatsApp Web nao oficial). Destino = `WHATSAPP_NUMBER` → JID `numero@s.whatsapp.net`.

### Pareamento (primeira vez)

Se instalou com `install:homelab`, instale o gerador de QR so para parear:

```powershell
npm run auth:whatsapp:deps
npm run auth:whatsapp
```

1. Um QR Code aparece **no terminal** (escaneie la; print de ASCII costuma falhar).
2. No celular: WhatsApp → **Aparelhos conectados > Conectar um aparelho**.
3. A sessao e gravada em `auth_info_baileys/` (`creds.json` + chaves). Nas proximas execucoes nao pede QR, salvo logout.

Alternativa: pareie em outro host e copie a pasta `auth_info_baileys/` para a homelab.

`WHATSAPP_NUMBER` deve ser DDI+DDD+numero, so digitos, e **igual ao numero da conta que escaneou o QR** (self-send incluso). Numero errado pode logar "enviado" sem a mensagem aparecer no celular.

### Codigos comuns (515 e 401)

| Codigo | Significado | O que fazer |
|--------|-------------|-------------|
| **515** (`restartRequired`) | Normal apos escanear o QR: o WhatsApp pede reinicio da conexao com as credenciais novas | Rode `npm run auth:whatsapp` de novo; com `creds.json` salvo, deve conectar sem QR. Se o script der timeout apos o 515, a sessao em geral ja foi gravada — so reconectar |
| **401** (`loggedOut`) | Sessao invalidada / despareada | Apague a pasta `auth_info_baileys` e pareie de novo com QR |

Outros: se o aparelho for removido em "Aparelhos conectados", trate como 401 (nova sessao).

### Fallback opcional: CallMeBot

Nao e obrigatorio. Se o Baileys falhar, voce pode ativar o [CallMeBot](https://www.callmebot.com/blog/free-api-whatsapp-messages/) para enviar ao menos o alerta em texto:

```env
CALLMEBOT_ENABLED=true
CALLMEBOT_API_KEY=sua_chave
CALLMEBOT_PHONE=5511999999999
```

## 4. Registro de regras

Copie o exemplo e ajuste:

```powershell
copy config\rules.example.json config\rules.json
```

`config/rules.json` e local (gitignored). O exemplo versionado tem regras ficticias (Enel, Vivo Fibra, condominio). Regras reais (remetentes/assuntos seus) ficam so no `rules.json`.

Cada regra pode filtrar por trechos do assunto (`subjectContains`), remetente (`fromContains`) e/ou destinatario (`toContains`). Campos vazios nao restringem. Exemplo:

```json
{
  "id": "energia-enel",
  "accountName": "Enel Luz - Casa",
  "enabled": true,
  "match": {
    "subjectContains": ["Fatura Enel", "Boleto Enel"],
    "fromContains": ["enel.com.br"],
    "toContains": []
  },
  "paymentInfo": "Conta de luz residencial. Vencimento geralmente no dia 10."
}
```

Quando houver match:

- **Com anexo** — envia o arquivo no WhatsApp (PDF/documento) + texto com nome da conta e `paymentInfo`.
- **Sem anexo** — envia pelo menos o alerta em texto com conta e informacoes de pagamento.

E-mails ja processados sao lembrados em `credentials/processed.json` para evitar reenvio. Para forcar reenvio num teste, limpe os `ids` desse arquivo.

A busca do Gmail considera `LOOKBACK_DAYS` e prioriza mensagens com anexo ou assunto com boleto/fatura/cobranca.

## Uso

Uma passagem (sobe, verifica e encerra):

```powershell
npm start
```

Pareamento WhatsApp:

```powershell
npm run auth:whatsapp
```

Na homelab, agende no cron do sistema (exemplo):

```bash
0 8 * * * cd /opt/boleto-zap && /usr/bin/node src/index.js >> /var/log/boletozap.log 2>&1
```

## Estrutura

```
BoletoZap/
├── config/
│   └── rules.example.json
├── credentials/          (tokens OAuth, processed.json — gitignored)
├── downloads/            (anexos temporarios — gitignored)
├── auth_info_baileys/    (sessao WhatsApp — gitignored)
├── src/
│   ├── connectors/
│   │   ├── gmail.js
│   │   └── outlook.js
│   ├── core/
│   │   ├── matcher.js
│   │   └── pipeline.js
│   ├── whatsapp/
│   │   └── sender.js
│   ├── config.js
│   └── index.js
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## Observacoes

- Baileys usa o protocolo nao oficial do WhatsApp Web; use com moderacao e apenas no seu proprio numero.
- Mantenha `.env`, tokens OAuth e `auth_info_baileys/` fora de repositorios publicos (ja estao no `.gitignore`).
- Perfil pensado para job diario via cron do host (baixo uso de RAM/disco), nao processo 24h.
