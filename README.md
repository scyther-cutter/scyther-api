# scyther-api

API do Scyther: autenticação, ciclo de vida do vídeo, URLs pré-assinadas e progresso em tempo real
(Bun + Elysia). É o único serviço que acessa o PostgreSQL.

Por enquanto, o repositório tem só a base do serviço: migrations e rotas de operação.

Design, ADRs e contratos: [`scyther-docs`](https://github.com/scyther-cutter/scyther-docs)
(§5.7 e §5.10 do design).

## Como rodar

Pré-requisitos: Bun 1.4 e Docker. O `scyther-chart` precisa estar clonado ao lado deste repositório.

```sh
docker compose up --build api
```

O compose sobe o Postgres, aplica as migrations e inicia a API em http://localhost:3000.

Para desenvolver fora do contêiner, com o Postgres do `scyther-chart` de pé:

```sh
cp .env.example .env
bun install
bun run migrate
bun run dev
```

| Rota | Descrição |
|---|---|
| `GET /health` | O processo está de pé (liveness). Não consulta o banco. |
| `GET /ready` | O banco responde (readiness). Devolve 503 em até 3 s se não responder, então o `timeoutSeconds` da probe precisa ser maior que 3. |
| `GET /metrics` | Métricas no formato do Prometheus |
| `GET /docs` | Documentação OpenAPI |

## Testes

```sh
bun test            # inclui os testes de banco, num PostgreSQL descartável (testcontainers)
bun run lint
bun run fmt:check
bun run typecheck
```

O `bun test` falha se a cobertura ficar abaixo de 80%.

A formatação é do oxfmt (`.oxfmtrc.json`, com aspas simples). No VS Code, o `.vscode/settings.json`
formata ao salvar com a extensão `oxc.oxc-vscode` no lugar do Prettier. Sem ela, o editor aplica
o padrão do Prettier (aspas duplas) e o `fmt:check` do CI reprova o PR.

## Migrations

Cada arquivo `.sql` de `migrations/` roda uma vez, em ordem alfabética. As pendentes são aplicadas
juntas numa transação: se uma falhar, nenhuma fica aplicada. Um lock no banco impede que duas
réplicas migrem ao mesmo tempo.

Não edite uma migration que já está na `main`; crie outra.

## Configuração

| Variável | Padrão | |
|---|---|---|
| `DATABASE_URL` | obrigatória | |
| `PORT` | `3000` | |
