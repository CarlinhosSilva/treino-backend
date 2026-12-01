# Treino em Dia — Backend

## Deploy gratuito para testes

O arquivo [render.yaml](./render.yaml) define um Web Service Free no Render. Ao criar o Blueprint a partir da raiz do repositório `treino-backend`, configure:

- `DATABASE_URL`: URL do **Session pooler** do Supabase, com SSL habilitado (`sslmode=require`). O pooler é preferível para acesso IPv4.
- `FRONTEND_URL`: origem pública do Cloudflare Pages, sem barra final.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` e `R2_BUCKET_NAME`: credenciais de uma chave R2 limitada ao bucket privado.
- `JWT_SECRET`: gerado automaticamente pelo Blueprint.

O comando de inicialização executa `npm run db:migrate` antes de iniciar a API. O endpoint de health check é `/api/health`.

Configure o bucket R2 para permitir `GET` e `HEAD` da origem pública do Cloudflare Pages. A API autentica o usuário e redireciona downloads para URLs assinadas que expiram em cinco minutos. O backend usa o bucket em produção e continua usando `storage/` localmente.

O plano Free do Render pode suspender a API por inatividade e não oferece disco persistente. O Postgres Free do Render expira após 30 dias; use o Supabase para não depender desse banco temporário.

## Desenvolvimento local

```powershell
npm ci
Copy-Item .env.example .env
npm run db:migrate
npm run dev
```

Se `DATABASE_URL` estiver vazio, a API usa as variáveis `PG_HOST`, `PG_PORT`, `PG_USER`, `PG_PASSWORD` e `PG_DATABASE`. `STORAGE_DRIVER` pode ser `local` (padrão) ou `r2`.

Execute os testes com `npm test`.
