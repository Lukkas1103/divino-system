# Frangueira — contexto integral do projeto

**Versão:** 1.1 | **Data:** 28/11/2026 | **Responsável:** Lucas  
**Finalidade:** documento de transferência de contexto para iniciar o backend no VS Code. Resume todas as decisões relevantes da conversa, inclusive as ideias descartadas. Não é uma transcrição literal. A última decisão do Lucas prevalece sobre sugestões anteriores.

## 1. Problema, objetivo e contexto real

A loja de frangos é uma empresa familiar com aproximadamente quatro funcionários. O estoque é controlado manualmente, sem planilha. O equipamento principal de operação é um tablet Android, mas também precisamos de acesso pelo computador. Todos usarão uma única conta da loja; não haverá perfis ou cadastros individuais de funcionários.

Objetivo futuro: receber pedidos pelo WhatsApp, interpretar o que foi solicitado, validar produtos e estoque, registrar o pedido para o preparador e solicitar um motoboy na hora certa, usando o aplicativo Juma. O atendimento presencial/manual deve funcionar independentemente do chatbot.

Fluxo final pretendido:

```mermaid
flowchart LR
 W[WhatsApp] --> C[Chatbot futuro]
 C --> B[Backend]
 T[Tablet Android] --> B
 P[Computador] --> B
 B --> D[(PostgreSQL)]
 B --> Q[Fila de preparação]
 Q --> J[Juma - futura integração]
```

## 2. Decisões e evolução da conversa

1. A ideia original era um chatbot de pedidos via WhatsApp, com verificação de estoque e chamada do motoboy.
2. Foi identificada a necessidade de criar antes um sistema operacional independente da IA; o chatbot será uma extensão.
3. Foi investigada a Juma: oferece integrações com plataformas como iFood e Anota Aí, e modalidade de retorno com maquininha. Não foi confirmada uma API pública para a loja ou para desenvolvedores independentes; confirmar acesso oficial e condições com a Juma antes de integrar. A plataforma Machine possui API, mas não está confirmado que seja a infraestrutura da Juma local.
4. O controle individual dos espetos, sensores, previsão de demanda e distinção entre frangos prontos/assando foram propostos e depois excluídos do MVP. Não incluir Machine Learning nesta etapa.
5. A opção recomendada para a interface foi uma aplicação web responsiva que evolua para PWA, instalável no Android e acessível em computador. Não há necessidade de app Android nativo separado.
6. O banco escolhido foi PostgreSQL 17 no Supabase. O plano gratuito permitia dois projetos ativos quando consultado; uma vaga foi usada para criar um projeto separado da concessionária. Não compartilhar schema nem recursos com o Multimarcas Torrijos.
7. O banco inicialmente tinha nove tabelas, incluindo usuários. Lucas esclareceu que só haverá uma conta da loja; a terceira migração removeu a tabela usuarios, as referências e parâmetros individuais. O banco atual tem oito tabelas, e nenhuma credencial ou conta de login da loja foi criada.
8. O próximo trabalho, que deve começar no VS Code, é o backend com FastAPI. Não iniciar o chatbot nem a integração Juma antes de a operação principal estar funcional.

## 3. Regras de negócio confirmadas

- O controle de frangos mostra apenas congelados, frangueira e reservados.
- Frangos saem do freezer direto para a frangueira (não criar estado de descongelamento).
- Todos os frangos fisicamente na frangueira compõem o estoque daquele local; não há como distinguir automaticamente prontos e assando.
- Frangos reservados permanecem fisicamente na frangueira. Reservados é compromisso de venda, não estoque físico adicional.
- Sem reserva = quantidade física da frangueira menos reservas ativas. Não significa necessariamente que já esteja assado.
- Reservar somente para o mesmo dia. Não reservar para amanhã, nem utilizar estoque congelado de amanhã como disponibilidade.
- Para delivery agendado, 30 minutos antes do horário solicitado o funcionário retira os frangos para preparação e chama o motoboy. A finalização leva cerca de três minutos; normalmente o motoboy chega depois.
- A baixa física acontece na retirada para preparação, não na confirmação do pedido nem na entrega final.
- Os pagamentos podem ser Pix ou cartão. A confirmação é independente da situação do pedido. Integração bancária automática não faz parte do MVP.
- Uma conta da loja, aproximadamente quatro funcionários; não introduzir cadastro individual de funcionários, cargos ou auditoria por pessoa. Ainda é preciso autenticar a loja; não tornar o sistema público.
- Todos os dispositivos e canais futuros usam o mesmo estoque e as mesmas regras; não escrever diretamente nas tabelas de estoque/reservas pelo frontend.

### Exemplo de movimentação

| Evento | Congelados | Frangueira | Reservados | Sem reserva |
|---|---:|---:|---:|---:|
| Inicial | 50 | 20 | 0 | 20 |
| Confirmar pedido de 2 frangos | 50 | 20 | 2 | 18 |
| Confirmar pedido de 3 frangos | 50 | 20 | 5 | 15 |
| Retirar os 2 para preparação | 50 | 18 | 3 | 15 |
| Abastecer com 10 | 40 | 28 | 3 | 25 |
| Cancelar reserva de 3 antes da retirada | 40 | 28 | 0 | 28 |

Valores exclusivamente fictícios para ilustrar as regras.

## 4. Escopo e prioridades

### MVP
- Cadastro de produtos e preços, ativar/desativar.
- Estoque congelado e frangueira; reserva calculada; movimentações, correções justificadas, histórico.
- Registrar pedido manual, origem, itens, valores e taxa de entrega; retirada ou delivery; endereço; agendamento no mesmo dia.
- Listar pedidos e fila de preparação; permitir confirmação, início da preparação, pronto, saída e conclusão; cancelar antes da retirada.
- Pix/cartão, registrar situação do pagamento manualmente.
- Interface responsiva para tablet Android e computador; autenticação de uma conta da loja; dashboard operacional simples.

### Depois do MVP
- Integração WhatsApp Cloud API oficial, chatbot com LLM e ferramentas para consultar cardápio/estoque, coletar dados, validar e confirmar via backend. Não inventar preço/disponibilidade.
- Agendamento persistente de tarefas, acionamento oficial da Juma, status de entrega, prevenção de duplicidades, tratamento de falhas, intervenção humana.
- Quando necessário, integração de confirmação Pix e notificações. Não priorizar agora.

### Fora do escopo atual
Machine Learning, predição, otimização de espetos, sensores, estoque pronto/assando, controle de funcionário individual, aplicativo Android nativo, microsserviços e infraestrutura excessiva.

## 5. Arquitetura técnica proposta

- Backend: Python + FastAPI, Pydantic, SQLAlchemy/driver PostgreSQL ou cliente Supabase no servidor. Pytest para testes.
- Banco: PostgreSQL/Supabase existente.
- Frontend posterior: React + TypeScript + Tailwind, PWA responsiva; navegador/instalação no Android e desktop.
- Git/GitHub; migrations versionadas. Se usar Alembic, não duplicar alterações já aplicadas no Supabase: estabelecer baseline/introspecção.
- Uma API central, não microsserviços. Não usar chave privilegiada no navegador.
- Não exigir operação offline completa no MVP. Em caso de perda de conexão, não fingir que um pedido foi confirmado; refletir falha e permitir operação manual.

### Projeto do banco (já criado e testado)

- Nome: frangueira
- Projeto ref: kfvjdbgzhqkeskpvxfwx
- Região: sa-east-1 (São Paulo)
- URL do painel: https://supabase.com/dashboard/project/kfvjdbgzhqkeskpvxfwx/editor
- URL base padrão de API: https://kfvjdbgzhqkeskpvxfwx.supabase.co
- PostgreSQL 17; custo cotado na criação: US$ 0/mês. Plano gratuito pode pausar com inatividade; planejar disponibilidade para produção.
- Não há dados reais ou fictícios persistidos. O projeto Multimarcas Torrijos não foi modificado.
- Credenciais não constam deste documento. Obter configuração no painel; guardar em .env fora do Git.
- A conta da loja não foi criada. Implementar autenticação futura com Supabase Auth ou mecanismo seguro equivalente e autorização em cada rota; não usar credenciais de banco como login.

## 6. Modelo atual do banco (schema public)

Todas as PKs id são UUID com default gen_random_uuid(). Campos de data são timestamptz; usar America/Sao_Paulo para regras do dia. Campos monetários NUMERIC(12,2), nunca float no cálculo do backend. PK = chave primária; FK = chave estrangeira; ? = campo admite NULL.


### `clientes` — Cadastro básico do comprador

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador único |
| `nome` | TEXT | Obrigatório, não vazio |
| `telefone` | TEXT ? | Contato; não é exclusivo |
| `criado_em` | TIMESTAMPTZ | Default now() |

### `produtos` — Cardápio e preço atual

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador |
| `nome` | TEXT | Obrigatório, não vazio |
| `descricao` | TEXT ? | Descrição |
| `preco` | NUMERIC(12,2) | Maior ou igual a zero |
| `tipo_estoque` | TEXT | frango, geral (default), sem_controle |
| `ativo` | BOOLEAN | Default true |
| `criado_em` | TIMESTAMPTZ | Default now() |

### `estoque` — Quantidade física por produto e local

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador |
| `produto_id` | UUID FK | produtos.id |
| `local` | TEXT | congelado, frangueira, geral |
| `quantidade` | INTEGER | Não negativa; default 0 |
| `atualizado_em` | TIMESTAMPTZ | Default now(); atualizado nas operações |

### `pedidos` — Registro geral da venda

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador |
| `numero` | BIGINT UNIQUE | Identity; gerado automaticamente |
| `cliente_id` | UUID FK ? | clientes.id; opcional |
| `origem` | TEXT | presencial (default), telefone, whatsapp |
| `tipo_entrega` | TEXT | retirada (default), delivery |
| `status` | TEXT | rascunho (default), confirmado, em_preparacao, pronto, saiu_para_entrega, concluido, cancelado |
| `endereco_entrega` | TEXT ? | Obrigatório para confirmação de delivery |
| `horario_agendado` | TIMESTAMPTZ ? | Data e hora solicitadas |
| `taxa_entrega` | NUMERIC(12,2) | Default 0; não negativa |
| `valor_total` | NUMERIC(12,2) | Default 0; calculado na confirmação |
| `observacoes` | TEXT ? | Instruções gerais |
| `criado_em` | TIMESTAMPTZ | Default now() |
| `confirmado_em` | TIMESTAMPTZ ? | Momento da confirmação |
| `inicio_preparacao_em` | TIMESTAMPTZ ? | Momento da baixa física |
| `cancelado_em` | TIMESTAMPTZ ? | Momento do cancelamento |

### `itens_pedido` — Composição de cada pedido

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador |
| `pedido_id` | UUID FK | pedidos.id |
| `produto_id` | UUID FK | produtos.id |
| `quantidade` | INTEGER | Maior que zero |
| `preco_unitario` | NUMERIC(12,2) | Preço histórico; não negativo |
| `observacoes` | TEXT ? | Instruções específicas |

### `reservas` — Compromissos de venda; não estoque separado

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador |
| `item_pedido_id` | UUID FK UNIQUE | itens_pedido.id |
| `estoque_id` | UUID FK | estoque.id |
| `quantidade` | INTEGER | Maior que zero |
| `status` | TEXT | ativa (default), consumida, cancelada |
| `criado_em` | TIMESTAMPTZ | Default now() |
| `encerrado_em` | TIMESTAMPTZ ? | Data de consumo/cancelamento |

### `movimentacoes_estoque` — Histórico das alterações físicas

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador |
| `produto_id` | UUID FK | produtos.id |
| `origem` | TEXT ? | congelado, frangueira, geral; NULL na entrada |
| `destino` | TEXT ? | congelado, frangueira, geral; NULL na saída |
| `quantidade` | INTEGER | Maior que zero |
| `tipo` | TEXT | entrada, saida, transferencia, ajuste, preparacao |
| `pedido_id` | UUID FK ? | pedidos.id; retirada vinculada |
| `motivo` | TEXT ? | Obrigatório para ajuste pela função |
| `criado_em` | TIMESTAMPTZ | Default now() |

### `pagamentos` — Controle financeiro independente do status do pedido

| Campo | Tipo | Regra / finalidade |
|---|---|---|
| `id` | UUID PK | Identificador |
| `pedido_id` | UUID FK | pedidos.id |
| `forma` | TEXT | pix, cartao |
| `valor` | NUMERIC(12,2) | Maior que zero |
| `status` | TEXT | pendente (default), confirmado, cancelado, estornado |
| `pago_em` | TIMESTAMPTZ ? | Data da confirmação |
| `criado_em` | TIMESTAMPTZ | Default now() |

Relações: clientes 1:N pedidos (cliente opcional); pedidos 1:N itens_pedido, pagamentos e movimentacoes_estoque (vínculo opcional em movimentos); produtos 1:N itens_pedido, estoque e movimentacoes_estoque; estoque 1:N reservas; item_pedido 1:0..1 reserva. UNIQUE(produto_id, local) em estoque. Não existe tabela usuarios, campo usuario_id nem p_usuario.

## 7. Views e funções SQL

### Views (security_invoker)
- `disponibilidade_estoque`: estoque_id, produto_id, nome, tipo_estoque, local, quantidade_fisica, reservados, sem_reserva. Reservados = SUM das reservas ativas daquele estoque. Sem reserva = físico − reservados. Consultar local frangueira para frangos; geral para outros produtos controlados.
- `fila_preparacao`: id, numero, tipo_entrega, status, horario_agendado, horario_previsto_preparacao, endereco_entrega, observacoes. Filtra confirmado, em_preparacao, pronto e saiu_para_entrega. Delivery: horario_agendado − 30 min; retirada: mantém horário. Sem agendamento, NULL. Não dispara ações nem garante que os frangos estejam prontos.

### Contratos SQL atuais (RPCs privilegiadas no servidor)

```sql
-- p_motivo é opcional, exceto ajustes. Retorna UUID da movimentação.
movimentar_estoque(p_produto uuid, p_origem text, p_destino text,
                   p_quantidade integer, p_tipo text,
                   p_motivo text DEFAULT NULL) RETURNS uuid

confirmar_pedido(p_pedido uuid) RETURNS void
iniciar_preparacao(p_pedido uuid) RETURNS void
cancelar_pedido(p_pedido uuid) RETURNS void
```

- movimentar_estoque: cria saldos por local quando ainda não existirem; valida tipo de estoque e origem/destino; bloqueia retirada superior ao saldo sem reserva; atualiza saldos e grava histórico. Origem NULL na entrada; destino NULL na saída. Transferência do congelado para frangueira. Ajuste requer motivo.
- confirmar_pedido: somente rascunho com itens; produtos ativos; dia do pedido agendado igual ao dia de confirmação em America/Sao_Paulo; delivery exige endereço. Reserva cada item com estoque controlado a partir de frangueira (frango) ou geral (outros). Produto sem_controle não gera reserva. Calcula total = SUM(quantidade × preco_unitario) + taxa_entrega e altera para confirmado. O backend deve obter o preço do catálogo no registro do item, não aceitar preço enviado livremente pelo cliente. Ainda não há bloqueio do horário passado no mesmo dia nem validação de prazo de preparo.
- iniciar_preparacao: exige confirmado; baixa as quantidades das reservas no estoque físico, muda reservas para consumida e registra movimentos vinculados ao pedido; altera status e timestamp. Não chama a Juma.
- cancelar_pedido: permite rascunho ou confirmado; cancela reservas ativas e atualiza status. Não estorna pagamento. Cancelamento após retirada é tratamento manual a definir.
- Trigger itens_apenas_rascunho chama proteger_itens_pedido(); bloqueia inserção/alteração/exclusão de itens após confirmação e impede mover item para outro pedido. Alteração de pedido confirmado ainda não definida.
- SELECT FOR UPDATE protege reservas e saídas concorrentes. Cada função é transacional. O backend deve utilizá-las em vez de mutações diretas de estoque ou reservas. Não alterar campos críticos de pedidos confirmados diretamente.
- RLS habilitado em 8 tabelas, privilégios anon/authenticated revogados nas tabelas e views; execução das 4 RPCs exclusiva para service_role (ou usuário privilegiado do banco). Sem políticas de acesso direto ao frontend, intencional. Backend valida login da loja e mantém segredo somente no servidor.

Exemplo de SQL administrativo **somente em ambiente de teste**:
```sql
-- Use UUID de produto já cadastrado, tipo_estoque = 'frango'.
select public.movimentar_estoque(:produto_id, null, 'congelado', 50, 'entrada');
select public.movimentar_estoque(:produto_id, 'congelado', 'frangueira', 20, 'transferencia');
-- Crie rascunho e itens antes da confirmação; valores :... são parâmetros.
select public.confirmar_pedido(:pedido_id);
select public.iniciar_preparacao(:pedido_id);
```

## 8. Estado e verificação do banco

Migrações já aplicadas:
- 20261129012434 — estrutura_inicial_frangueira
- 20261129012536 — operacoes_transacionais_estoque_pedidos
- 20261129021418 — simplificar_conta_unica_loja

A última removeu usuarios, usuario_id de pedidos e movimentacoes_estoque, e p_usuario das funções; também removeu os dois índices associados a usuario_id. Restam 10 índices adicionais, além dos automáticos de PK/UNIQUE. As 8 tabelas têm zero registros. RLS ativo; diagnóstico INFO de RLS sem políticas é esperado nessa arquitetura. Foram verificados transferência, reservas, rejeição por insuficiência, retirada, cancelamento, total e agendamento mesmo dia. Após simplificação, novo teste de estoque, confirmação e preparo passou; dados de teste revertidos. Teste simultâneo real em dois dispositivos ainda pendente.

## 9. Roadmap para iniciar no VS Code

Estrutura sugerida, não criada ainda:
```text
frangueira/
  README.md
  FRANGUEIRA_CONTEXTO.md
  .env.example
  .gitignore
  backend/
    app/
      main.py
      config.py
      db.py
      routers/
      schemas/
      services/
    tests/
    requirements.txt (ou pyproject.toml)
  frontend/ (futuro)
```

1. Criar repositório Git e ambiente virtual Python; instalar FastAPI, servidor ASGI, Pydantic, cliente/driver PostgreSQL, ferramentas de teste; fixar versões verificadas.
2. Configurar conexão com o projeto frangueira (segredos em .env, nunca commit). Criar healthcheck local sem expor credenciais. Escolher conexão SQL com transações ou RPC via Supabase no servidor; não misturar arbitrariamente.
3. Implementar autenticação de conta única da loja; validar sessão nas rotas; nenhum cadastro por funcionário.
4. Implementar produtos e estoque, usando movimentar_estoque e leitura de disponibilidade_estoque.
5. Implementar rascunho e itens, snapshot de preços, confirmação via RPC, reserva, fila, preparação, cancelamento. Validar status, dia e endereço; não confiar em preço/total do cliente. Implementar transições restantes com cuidado, incluindo pronto/saída/conclusão e lógica para mudanças após confirmação.
6. Implementar pagamentos manuais e validação de totais, status e timestamps. Não registrar dados de cartão.
7. Testar integração API/BD, incluindo confirmação concorrente, repetição de requisições, consistência em falha e acesso não autorizado; usar dados de teste e limpeza controlada.
8. Desenvolver interface PWA somente depois de API estável. Validar usabilidade no tablet e computador.
9. Somente após piloto funcional, integrar WhatsApp e depois Juma. Verificar API oficial, credenciais, cotação, retorno de maquininha e idempotência. Não automatizar chamadas reais durante testes.

### Endpoints propostos (não implementados)
| Método | Rota | Ação |
|---|---|---|
| GET | /health | Estado da API |
| POST | /auth/login | Autenticar loja, se esta rota for necessária no mecanismo escolhido |
| GET/POST | /produtos | Listar/cadastrar |
| PATCH | /produtos/{id} | Atualizar catálogo |
| GET | /estoque | Saldos, reservas, sem reserva |
| POST | /estoque/movimentacoes | RPC movimentar_estoque |
| GET/POST | /pedidos | Listar/criar rascunho |
| GET/PATCH | /pedidos/{id} | Consultar/editar rascunho |
| POST | /pedidos/{id}/itens | Adicionar item no rascunho |
| POST | /pedidos/{id}/confirmar | RPC confirmar_pedido |
| GET | /preparacao/fila | View fila_preparacao |
| POST | /pedidos/{id}/preparar | RPC iniciar_preparacao |
| POST | /pedidos/{id}/cancelar | RPC cancelar_pedido |
| POST | /pedidos/{id}/pagamentos | Registrar pagamento |
| PATCH | /pagamentos/{id} | Confirmação manual |

## 10. Informações ainda não fornecidas

- Nome comercial, cardápio real e valores, produtos além de frango, saldo inicial.
- Canais usados atualmente além do WhatsApp, funcionamento de retirada no balcão, taxa de entrega e cálculo por bairro/distância, horário de funcionamento, antecedência típica de pedidos no mesmo dia.
- Se usa WhatsApp Business, como o pagamento Pix é validado e uso da maquininha, o fluxo específico de cartão.
- Acesso à API Juma na região e requisitos/contrato. Não supor que esteja disponível.
- Como verificar prontidão física sem distinguir assando/pronto no banco, pedidos atrasados, alterações/cancelamento após preparação e interrupção de internet. Decidir com a loja, não inventar.
- Dados para criar login da loja (não incluir senha em arquivo).
- Não precisamos levantar capacidade de espetos ou tempo de assar para o MVP.

## 11. Referências técnicas da pesquisa
- Supabase: https://supabase.com/pricing
- RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
- WhatsApp oficial: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview
- PWA: https://developer.mozilla.org/pt-BR/docs/Web/Progressive_web_apps
- Juma para empresas: https://www.jumaentregas.com.br/empresas/
- Machine API (relação com Juma não confirmada): https://suporte.machine.global/hc/pt-br/articles/14914022418075-API-da-Machine

## 12. Instrução de continuidade para o assistente de código

Leia este documento antes de implementar. Trate o banco hospedado como existente: não recrie tabelas, não modifique o Multimarcas Torrijos, não insira dados reais nem altere o schema sem necessidade. O próximo objetivo é a API FastAPI do MVP, construída e testada incrementalmente. Siga os requisitos confirmados, mantenha as funcionalidades futuras fora do escopo e sinalize decisões operacionais ainda abertas.
