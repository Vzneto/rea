# Scala Ponto

Sistema de ponto **remontado e simplificado** a partir do Registro Ponto, com só o que a
Scala usa, **API-first** para integrar com os outros sistemas de vocês. Node + Postgres,
pensado para rodar numa VPS. Meta de uso: **janeiro/2027**.

> ⚠️ **Compliance (REP-P / Portaria MTP 671/2021).** Este sistema cobre a parte funcional
> (cadastros, marcações, tratativas, ciclos, banco de horas) e registra marcações com **NSR
> sequencial imutável**. A homologação como Registro Eletrônico de Ponto _oficial_ (AFD/AEJ
> assinados, registro da fonte, requisitos de inviolabilidade e o processo administrativo) é
> uma etapa à parte, fora do código. Até concluí-la, trate como ferramenta de **gestão
> interna**, mantendo o ponto legal no sistema homologado. A geração de AFD/AEJ está no
> roadmap abaixo.

## Componentes

```
ponto-app/
├─ db/schema.sql        modelo (21 tabelas) enxuto do domínio
├─ db/migrate.mjs       aplica o schema
├─ db/seed.mjs          importa o snapshot extraído (../export-registroponto/data)
├─ db/create-admin.mjs  cria usuário gestor com senha
├─ src/server.mjs       API Express + serve o painel
├─ src/routes/          auth, cadastros, marcações, batida de ponto
├─ public/index.html    painel do gestor (login)
└─ public/ponto.html    tela de batida do colaborador (crachá + PIN)
```

## Subir na VPS

Pré-requisitos: Node 20+, PostgreSQL 14+.

```bash
# 1. Banco
sudo -u postgres psql -c "CREATE ROLE ponto LOGIN PASSWORD 'senha-forte';"
sudo -u postgres psql -c "CREATE DATABASE ponto OWNER ponto;"

# 2. App
cd ponto-app
cp .env.example .env     # ajuste DATABASE_URL, JWT_SECRET, PORT
npm install
npm run migrate          # cria as tabelas
npm run seed             # importa o snapshot (opcional; precisa de ../export-registroponto/data)
node db/create-admin.mjs "Admin" admin@scala.com "senha-forte"

# 3. Rodar
npm start                # http://localhost:8090
```

Variáveis (`.env`): `DATABASE_URL`, `JWT_SECRET` (troque!), `PORT`, `JWT_TTL`.

### systemd

```ini
[Unit]
Description=Scala Ponto
After=postgresql.service network.target
[Service]
WorkingDirectory=/opt/ponto-app
ExecStart=/usr/bin/node src/server.mjs
EnvironmentFile=/opt/ponto-app/.env
Restart=on-failure
[Install]
WantedBy=multi-user.target
```

## Telas

- **`/`** — painel do gestor: visão geral, cadastros (colaboradores, departamentos, funções,
  jornadas, grupos, usuários), gestão (ciclos, justificativas, afastamentos, abonos, férias,
  feriados, banco de horas) e marcações com filtro por período e colaborador.
- **`/ponto.html`** — batida do colaborador por **crachá + PIN**; grava a marcação com NSR e,
  se permitido, GPS. (Dê crachá/PIN a cada colaborador via `UPDATE employee`/tela futura.)

## API (integração)

Base `/api/v1`. Autenticação: **JWT** do gestor (`Authorization: Bearer`) ou **API key** de
integração (`X-Api-Key`). Paginação: `?page=0&perPage=50`; resposta com envelope
`{pageIndex,totalItems,totalPages,items}` — mesmo formato do Registro Ponto, para facilitar a
migração.

| Método | Rota                                                                               | Uso                                                                |
| ------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| POST   | `/auth/login`                                                                      | `{login,password}` → `{token}`                                     |
| GET    | `/auth/me`                                                                         | usuário/empresa/permissões                                         |
| POST   | `/punch`                                                                           | batida do colaborador `{badge,pin,latitude?,longitude?}` (público) |
| GET    | `/employees` `/employees/:id`                                                      | colaboradores (filtros `q`, `active`)                              |
| GET    | `/departments` `/roles` `/workdays` `/holidays` `/vacations` `/comp-time-policies` | cadastros                                                          |
| GET    | `/users` `/permission-groups`                                                      | acesso                                                             |
| GET    | `/cycle` `/cycle/:id/audit`                                                        | ciclos de fechamento                                               |
| GET    | `/clocking-justifications` `/absence-leaves` `/excused-absences`                   | tratativas                                                         |
| GET    | `/clockings`                                                                       | marcações (filtros `employeeId`,`startDate`,`endDate`)             |
| POST   | `/clockings`                                                                       | marcação manual/integração (write)                                 |
| PATCH  | `/clockings/:id/{activate,inactivate}`                                             | ativar/inativar (write)                                            |

Escrita exige gestor ou API key com escopo `write`. Para emitir uma API key, grave um hash em
`api_key` (tela/CLI no roadmap).

## Atualizar o snapshot inicial

Enquanto o Registro Ponto for a fonte, reimporte quando quiser:
`cd ../export-registroponto && node extract.mjs && cd ../ponto-app && npm run seed`.
O seed é idempotente (upsert por `external_id`).

## Roadmap até janeiro/2027

1. CRUD de escrita no painel (hoje é leitura + batida + ativar/inativar marcação).
2. Cálculo de espelho de ponto do dia (previsto × realizado, atrasos, extras) a partir da jornada.
3. Fluxo de aprovação de justificativas/abonos/afastamentos no painel.
4. Fechamento de ciclo (abrir/pausar/fechar/reabrir) com auditoria.
5. Geração de **AFD/AEJ** (layout Portaria 671) + estudo de assinatura/compliance.
6. Gestão de API keys e webhooks para os sistemas da Scala.
7. Multiempresa, se necessário.
