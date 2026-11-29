<<<<<<< HEAD
# divino-system
=======
# Frangueira - Sistema Operacional do MVP

Sistema operacional para loja de frangos assados composto por API em Python/FastAPI ([`backend/`](backend)) e interface web responsiva / PWA em React + TypeScript + Tailwind ([`frontend/`](frontend)), integrado ao [banco Supabase j� existente](FRANGUEIRA_CONTEXTO.md).

## Prepara��o do Backend (FastAPI)

1. Instale Python 3.14 e crie um ambiente virtual na raiz: `py -3.14 -m venv .venv`.
2. Instale as vers�es fixadas: `.venv\Scripts\python.exe -m pip install -r backend\requirements.txt`.
3. O `.env` local, ignorado pelo Git, cont�m a URL do projeto, a chave public�vel e `SHOP_AUTH_USER_ID`. Ainda falta `DATABASE_URL`: obtenha a string de conex�o do projeto **frangueira** no painel Supabase, usando TLS (`sslmode=require`). Em outra instala��o, copie `.env.example` para `.env` e configure esses valores.
4. A conta �nica da loja j� foi criada e confirmada no Supabase Auth. Guarde a senha fora do reposit�rio; n�o a inclua no `.env`.
5. Inicie a API na raiz: `.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload`. A documenta��o interativa fica em `http://127.0.0.1:8000/docs` e o estado em `/health`.

Em Linux/macOS, use `python3 -m venv .venv`, `.venv/bin/python -m pip install -r backend/requirements.txt` e `.venv/bin/python -m uvicorn app.main:app --app-dir backend`.

O backend precisa de acesso direto ao PostgreSQL. O usu�rio de banco e sua senha s�o segredos exclusivos do servidor. A interface web recebe apenas o token do Supabase Auth via `/auth/login`; nunca recebe a connection string. Configure `CORS_ORIGINS` com as origens exatas da interface quando servir o frontend fora do proxy Vite.

## Prepara��o e Acesso do Front-end (Web / PWA multi-dispositivo)

> **Importante:** N�o abra `frontend/index.html` diretamente como arquivo (`file://`). Por ser uma aplica��o React + Vite, ela deve ser servida pelo servidor de desenvolvimento ou build de produ��o.

1. Instale as depend�ncias uma vez na pasta `frontend`:
   - Windows (PowerShell): `Set-Location frontend; npm.cmd install`
2. Com a API FastAPI rodando na porta `8000`, inicie o front-end:
   - Apenas neste computador: `npm.cmd run dev`  acesse `http://localhost:5173`
   - **Para v�rios dispositivos na mesma rede Wi-Fi (tablet Android, celular e computador):** `npm.cmd run dev:lan`
     - O Vite exibir� um endere�o `Network: http://192.168.x.x:5173`.
     - Como o Vite faz proxy de `/api` para `http://127.0.0.1:8000`, o tablet Android e os celulares na mesma rede Wi-Fi conseguem acessar o sistema diretamente por `http://<IP-DO-PC>:5173` sem expor segredos nem precisar configurar IP da API no aparelho.
3. **Instalar como aplicativo (PWA):**
   - No Chrome do tablet Android ou desktop, abra o endere�o do site e toque em **Instalar aplicativo** (ou *Adicionar � tela inicial*).
   - Por seguran�a operacional, o service worker faz cache apenas dos arquivos da interface e **nunca** simula confirma��o de pedidos ou baixa de estoque offline.
4. Em produ��o (build est�tico em `frontend/dist/` via `npm.cmd run build`), defina `VITE_API_URL` (veja `frontend/.env.example`) e inclua o dom�nio do front-end em `CORS_ORIGINS` no `.env` do backend.

### Rotas e telas implementadas no Front-end

- `/login`: autentica��o �nica da loja.
- `/`: painel operacional com KPIs de frangos (`congelados`, `frangueira`, `reservados`, `sem_reserva`), pedidos abertos e pr�via da fila.
- `/fila`: fila de prepara��o otimizada para tablet, respeitando a janela de 30 min para delivery agendado.
- `/pedidos`, `/pedidos/novo` e `/pedidos/:id`: cria��o de rascunho, sele��o do card�pio com disponibilidade, confirma��o, acompanhamento de status, cancelamento e pagamentos manuais (Pix / Cart�o).
- `/estoque`: saldos por local, abastecimento (`congelado -> frangueira`), entrada, sa�da manual e ajuste justificado + hist�rico.
- `/produtos` e `/clientes`: cadastro, edi��o e ativa��o/desativa��o de itens e clientes.

## API implementada

Todas as rotas abaixo, exceto `/health`, `/auth/login` e `/auth/refresh`, exigem `Authorization: Bearer <access_token>` da conta cujo UUID consta em `SHOP_AUTH_USER_ID`. A valida��o consulta Supabase Auth a cada requisi��o. Valores monet�rios enviados no JSON devem ser texto decimal, como `"29.90"`; respostas tamb�m usam texto para preservar centavos.

| �rea | Rotas |
|---|---|
| Autentica��o | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` |
| Clientes | `GET/POST /clientes`, `GET/PATCH /clientes/{id}` |
| Cat�logo | `GET/POST /produtos`, `GET/PATCH /produtos/{id}` |
| Estoque | `GET /estoque`, `GET/POST /estoque/movimentacoes` |
| Pedidos | `GET/POST /pedidos`, `GET/PATCH /pedidos/{id}`, `POST /pedidos/{id}/itens`, `PATCH/DELETE /pedidos/{id}/itens/{item_id}` |
| Fluxo do pedido | `POST /pedidos/{id}/confirmar`, `/preparar`, `/pronto`, `/sair`, `/concluir`, `/cancelar` |
| Pagamentos | `POST /pedidos/{id}/pagamentos`, `PATCH /pagamentos/{id}` |
| Opera��o | `GET /preparacao/fila`, `GET /dashboard` |

## Verifica��o e limites atuais

- **Backend:** `.venv\Scripts\python.exe -m pytest -q backend` (9 testes passando; login e `/auth/me` testados com Supabase Auth real; testes HTTP integrados com PostgreSQL dependem de `DATABASE_URL` no `.env`).
- **Front-end:** dentro de `frontend/`, execute `npm.cmd run typecheck`, `npm.cmd run test` e `npm.cmd run build`.
- Repetir confirma��o, prepara��o ou transi��o de status n�o aplica o efeito duas vezes no backend. Cria��es de pedido, pagamento e movimenta��o ainda n�o t�m chave de idempot�ncia persistida no schema atual.
- Decis�es operacionais ainda abertas: cancelamento depois da retirada, estorno financeiro efetivo, confirma��o da prontid�o f�sica, atrasos e opera��o durante queda de internet. O sistema n�o cria estados de frango pronto/assando, chatbot, integra��o Juma ou previs�o de demanda.
>>>>>>> a479f06 (Commit Inicial)

