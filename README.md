# MCI Porto · Agenda e frequência

A aplicação reúne a agenda, acolhimentos, cultos, eventos e relatórios de uma igreja. As contas têm um dos quatro perfis. A entrada usa e-mail e palavra-passe e a API guarda o JWT num cookie HttpOnly. A aplicação é construída com **Next.js 16** (interface e API routes), **MongoDB** para persistência e **Brevo** (com fallback SMTP opcional) para envio de alertas por e-mail.

## Ambiente local

Use Node.js 22, Corepack e uma instância MongoDB (local ou Atlas).

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
openssl rand -base64 32
```

Defina `MONGODB_URI`, copie o valor gerado para `JWT_SECRET` e defina `CRON_SECRET` no ficheiro `.env`. Para envio de e-mails via Brevo, configure `BREVO_API_KEY`, `MAIL_FROM` e `MAIL_FROM_NAME`. Consulte [.env.example](.env.example) para todas as opções.

```sh
pnpm bootstrap administrador@example.test "Administrador de Teste"
pnpm dev
```

Abra [a interface local](http://localhost:3000), escolha «Tenho um convite» e defina a palavra-passe. Nas entradas seguintes, use o e-mail e a palavra-passe. O worker local arranca com `pnpm worker`.

```sh
pnpm lint
pnpm test
pnpm build
pnpm typecheck
```

Para executar localmente com Docker (incluindo MongoDB em replica set):

```sh
docker compose --env-file .env -f infra/compose.yaml -f infra/compose.local.yaml --profile local-db up -d --build
```

## Percursos por perfil

| Perfil | Percurso habitual |
| --- | --- |
| Assistente | Registe o culto ou evento e envie para validação. Escolha um evento da lista da sede ou «Outro evento». Nos registos de Impacto, indique o grupo etário. Use rascunhos se ainda faltarem contagens. Registe separadamente os pedidos de acolhimento autorizados. |
| Secretaria | Reveja os pendentes, aprove ou devolva com motivo. Conclua acolhimentos, mantenha a agenda e reveja os aniversários. Em «Relatórios → Semana», abra o Google Forms já preenchido, reveja as respostas, envie à sede e clique em «Enviei». Confirme as respostas no sistema para as guardar no histórico. Cada reenvio fica registado separadamente. Feche os meses depois de resolver todas as fichas. |
| Pastor | Consulte o painel, os aniversários, os avisos atribuídos e os relatórios. |
| Administrador | Convide e desative utilizadores, reveja importações, ajuste os horários e destinatários e consulte auditoria e tarefas. Gere um novo convite de recuperação quando for necessário substituir a palavra-passe. |

Os contactos arquivados saem da agenda ativa e deixam de aparecer nos avisos. Reativar um contacto cancela o prazo atual. A eliminação manual exige a palavra-passe do administrador. Nos relatórios, cada culto guarda contagens agregadas e a nova versão de um fecho é acrescentada ao histórico.

## Documentação

- [Reconciliação das planilhas e matriz de ensaios](docs/Homologação.md)
