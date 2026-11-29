# BoletoZap

Monitora diariamente duas caixas de e-mail (Gmail via API OAuth2 somente leitura e Outlook via IMAP com senha de app), compara mensagens com um registro de regras (assunto e/ou destinatario) e envia o boleto/anexo — ou um alerta de texto — para o seu proprio numero no WhatsApp, usando a biblioteca Baileys (protocolo WhatsApp Web, nao oficial).

## Requisitos

- Windows com Node.js 18+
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

Edite `.env` e `config\rules.json` com seus dados.

## 1. Gmail (OAuth2, somente leitura)

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) e crie um projeto.
2. Ative a **Gmail API**.
3. Em **APIs e servicos > Credenciais**, crie uma credencial **OAuth client ID** (tipo Desktop ou Web).
4. Baixe o JSON e salve como `credentials/gmail-oauth.json`, **ou** preencha `GMAIL_CLIENT_ID` e `GMAIL_CLIENT_SECRET` no `.env`.
5. Autorize o escopo somente leitura:

   `https://www.googleapis.com/auth/gmail.readonly`

6. Obtenha um **refresh token** (fluxo OAuth offline) e salve em `GMAIL_REFRESH_TOKEN` no `.env`, ou em `credentials/gmail-token.json` no formato:

```json
{
  "refresh_token": "SEU_REFRESH_TOKEN",
  "token_type": "Bearer"
}
```

Dica: ferramentas como o [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/) (com suas credenciais) facilitam gerar o refresh token.

## 2. Outlook (IMAP + senha de app)

1. Ative a autenticacao em duas etapas na conta Microsoft.
2. Crie uma **senha de aplicativo** em [Seguranca da conta Microsoft](https://account.microsoft.com/security).
3. No `.env`:

```env
OUTLOOK_USER=seu.email@outlook.com
OUTLOOK_APP_PASSWORD=xxxx-xxxx-xxxx-xxxx
OUTLOOK_HOST=outlook.office365.com
OUTLOOK_PORT=993
```

## 3. WhatsApp (Baileys — pareamento por QR)

Na primeira execucao a sessao ainda nao existe. Rode:

```powershell
npm run auth:whatsapp
```

Escaneie o QR Code exibido no terminal com o WhatsApp do celular (**Aparelhos conectados > Conectar um aparelho**). A sessao fica persistida em `auth_info_baileys/` e nao precisa escanear de novo, salvo logout.

Configure o destino no `.env`:

```env
WHATSAPP_NUMBER=5511999999999
```

Use DDI + DDD + numero, sem espacos ou simbolos.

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

E-mails ja processados sao lembrados em `credentials/processed.json` para evitar reenvio.

## Uso

Verificacao unica (teste):

```powershell
npm run check
```

Agendador diario (padrao: 08:00, America/Sao_Paulo — veja `CRON_SCHEDULE` e `TIMEZONE`):

```powershell
npm start
```

Ao subir, o processo tambem executa uma checagem imediata e depois fica no cron.

## Estrutura

```
BoletoZap/
├── config/
│   └── rules.example.json
├── src/
│   ├── connectors/
│   │   ├── gmail.js
│   │   └── outlook.js
│   ├── core/
│   │   ├── matcher.js
│   │   └── pipeline.js
│   ├── scheduler/
│   │   └── cron.js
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
- Em producao no Windows, considere rodar `npm start` como servico (nssm, Task Scheduler, etc.).
