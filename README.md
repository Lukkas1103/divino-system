# Frangueira — Sistema Operacional do MVP

## Deploy da API no Cloudflare Workers

O backend FastAPI pode ser executado como Python Worker. O arquivo `backend/wrangler.jsonc` vincula o Worker ao Hyperdrive `frangueira-db`; a senha do PostgreSQL fica somente no Hyperdrive e não deve ser adicionada ao repositório.

O Worker lê `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SHOP_AUTH_USER_ID` e `CORS_ORIGINS` do ambiente Cloudflare. A origem de produção configurada é `https://frangueira.pages.dev`. Para desenvolvimento local, o backend continua lendo o `.env` e usando `DATABASE_URL` com o pool PostgreSQL existente.

Com `uv` instalado, na pasta `backend/`:

```powershell
uv run pywrangler dev
uv run pywrangler deploy
```

O deploy gera uma URL `https://frangueira-api.<subdominio-da-conta>.workers.dev`. No projeto Pages `frangueira`, configure `VITE_API_URL` com essa URL e faça um novo deploy do frontend. Confirme `/health` retorna `{"api":"ok","database":"ok"}` antes de testar o login.

Para builds automáticos, conecte `Lukkas1103/divino-system` ao Worker em Workers Builds, use `/backend` como diretório raiz e `uv run pywrangler deploy` como comando de deploy.


Sistema operacional para loja de frangos assados composto por API em Python/FastAPI ([`backend/`](backend)) e interface web responsiva / PWA em React + TypeScript + Tailwind ([`frontend/`](frontend)), integrado ao [banco Supabase já existente](FRANGUEIRA_CONTEXTO.md).

## Preparação do Backend (FastAPI)

1. Instale Python 3.14 e crie um ambiente virtual na raiz: `py -3.14 -m venv .venv`.
2. Instale as versões fixadas: `.venv\Scripts\python.exe -m pip install -r backend\requirements-local.txt`.
3. O `.env` local, ignorado pelo Git, contém a URL do projeto, a chave publicável e `SHOP_AUTH_USER_ID`. Ainda falta `DATABASE_URL`: obtenha a string de conexão do projeto **frangueira** no painel Supabase, usando TLS (`sslmode=require`). Em outra instalação, copie `.env.example` para `.env` e configure esses valores.
4. A conta única da loja já foi criada e confirmada no Supabase Auth. Guarde a senha fora do repositório; não a inclua no `.env`.
5. Inicie a API na raiz: `.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload`. A documentação interativa fica em `http://127.0.0.1:8000/docs` e o estado em `/health`.

Em Linux/macOS, use `python3 -m venv .venv`, `.venv/bin/python -m pip install -r backend/requirements-local.txt` e `.venv/bin/python -m uvicorn app.main:app --app-dir backend`.

O backend precisa de acesso direto ao PostgreSQL. O usuário de banco e sua senha são segredos exclusivos do servidor. A interface web recebe apenas o token do Supabase Auth via `/auth/login`; nunca recebe a connection string. Configure `CORS_ORIGINS` com as origens exatas da interface quando servir o frontend fora do proxy Vite.

## Preparação e Acesso do Front-end (Web / PWA multi-dispositivo)

> **Importante:** Não abra `frontend/index.html` diretamente como arquivo (`file://`). Por ser uma aplicação React + Vite, ela deve ser servida pelo servidor de desenvolvimento ou build de produção.

1. Instale as dependências uma vez na pasta `frontend`:
   - Windows (PowerShell): `Set-Location frontend; npm.cmd install`
2. Com a API FastAPI rodando na porta `8000`, inicie o front-end:
   - Apenas neste computador: `npm.cmd run dev` → acesse `http://localhost:5173`
   - **Para vários dispositivos na mesma rede Wi-Fi (tablet Android, celular e computador):** `npm.cmd run dev:lan`
     - O Vite exibirá um endereço `Network: http://192.168.x.x:5173`.
     - Como o Vite faz proxy de `/api` para `http://127.0.0.1:8000`, o tablet Android e os celulares na mesma rede Wi-Fi conseguem acessar o sistema diretamente por `http://<IP-DO-PC>:5173` sem expor segredos nem precisar configurar IP da API no aparelho.
3. **Instalar como aplicativo (PWA):**
   - No Chrome do tablet Android ou desktop, abra o endereço do site e toque em **Instalar aplicativo** (ou *Adicionar à tela inicial*).
   - Por segurança operacional, o service worker faz cache apenas dos arquivos da interface e **nunca** simula confirmação de pedidos ou baixa de estoque offline.
4. Em produção (build estático em `frontend/dist/` via `npm.cmd run build`), defina `VITE_API_URL` (veja `frontend/.env.example`) e inclua o domínio do front-end em `CORS_ORIGINS` no `.env` do backend.

### Rotas e telas implementadas no Front-end

- `/login`: autenticação única da loja.
- `/`: painel operacional com KPIs de frangos (`congelados`, `frangueira`, `reservados`, `sem_reserva`), pedidos abertos e prévia da fila.
- `/fila`: fila de preparação otimizada para tablet, respeitando a janela de 30 min para delivery agendado.
- `/pedidos`, `/pedidos/novo` e `/pedidos/:id`: criação de rascunho, seleção do cardápio com disponibilidade, confirmação, acompanhamento de status, cancelamento e pagamentos manuais (Pix / Cartão).
- `/estoque`: saldos por local, abastecimento (`congelado -> frangueira`), entrada, saída manual e ajuste justificado + histórico.
- `/produtos` e `/clientes`: cadastro, edição e ativação/desativação de itens e clientes.

## API implementada

Todas as rotas abaixo, exceto `/health`, `/auth/login` e `/auth/refresh`, exigem `Authorization: Bearer <access_token>` da conta cujo UUID consta em `SHOP_AUTH_USER_ID`. A validação consulta Supabase Auth a cada requisição. Valores monetários enviados no JSON devem ser texto decimal, como `"29.90"`; respostas também usam texto para preservar centavos.

| Área | Rotas |
|---|---|
| Autenticação | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` |
| Clientes | `GET/POST /clientes`, `GET/PATCH /clientes/{id}` |
| Catálogo | `GET/POST /produtos`, `GET/PATCH /produtos/{id}` |
| Estoque | `GET /estoque`, `GET/POST /estoque/movimentacoes` |
| Pedidos | `GET/POST /pedidos`, `GET/PATCH /pedidos/{id}`, `POST /pedidos/{id}/itens`, `PATCH/DELETE /pedidos/{id}/itens/{item_id}` |
| Fluxo do pedido | `POST /pedidos/{id}/confirmar`, `/preparar`, `/pronto`, `/sair`, `/concluir`, `/cancelar` |
| Pagamentos | `POST /pedidos/{id}/pagamentos`, `PATCH /pagamentos/{id}` |
| Operação | `GET /preparacao/fila`, `GET /dashboard` |

## Verificação e limites atuais

- **Backend:** `.venv\Scripts\python.exe -m pytest -q backend` (9 testes passando; login e `/auth/me` testados com Supabase Auth real; testes HTTP integrados com PostgreSQL dependem de `DATABASE_URL` no `.env`).
- **Front-end:** dentro de `frontend/`, execute `npm.cmd run typecheck`, `npm.cmd run test` e `npm.cmd run build`.
- Repetir confirmação, preparação ou transição de status não aplica o efeito duas vezes no backend. Criações de pedido, pagamento e movimentação ainda não têm chave de idempotência persistida no schema atual.
- Decisões operacionais ainda abertas: cancelamento depois da retirada, estorno financeiro efetivo, confirmação da prontidão física, atrasos e operação durante queda de internet. O sistema não cria estados de frango pronto/assando, chatbot, integração Juma ou previsão de demanda.
