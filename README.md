# scyther-api

API do Scyther: autenticação, ciclo de vida do vídeo, URLs pré-assinadas e progresso em tempo real
(Bun + Elysia). É o único serviço que acessa o PostgreSQL.

Por enquanto, o repositório tem só a base do serviço: migrations, rotas de operação, trace W3C e a
aplicação composta (`createApp` em `src/app.ts`), que monta tudo a partir da configuração.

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

Erros saem sempre como `{ "error": { "code", "message" } }`, com `code` estável em inglês e
`message` em português. O log de acesso registra método, caminho, status e duração, nunca a query
string nem o header `Authorization`.

## Testes

```sh
bun test            # sobe Postgres, RabbitMQ, Redis e RustFS descartáveis (testcontainers)
bun run lint
bun run fmt:check
bun run typecheck
```

O `bun test` falha se a cobertura ficar abaixo de 80%.

Os testes entram pela aplicação composta. O harness em `test/support/` sobe os quatro containers
uma vez por processo, cria um banco novo com as migrations para cada app e injeta um `Clock` de
teste. O RabbitMQ usa a topologia do `scyther-chart`, copiada para `test/fixtures/` por
`make sync-fixtures`.

A formatação é do oxfmt (`.oxfmtrc.json`, com aspas simples). No VS Code, o `.vscode/settings.json`
formata ao salvar com a extensão `oxc.oxc-vscode` no lugar do Prettier. Sem ela, o editor aplica
o padrão do Prettier (aspas duplas) e o `fmt:check` do CI reprova o PR.

## Contratos

`contracts/` é uma cópia dos contratos do `scyther-docs`, clonado ao lado. `make sync-contracts`
atualiza a cópia e `make check-contracts` confere se ela está igual (o CI roda a checagem quando o
secret `DOCS_TOKEN` existe). A cópia não passa pelo oxfmt, para continuar idêntica à original.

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
| `OTEL_EXPORTER_OTLP_ENDPOINT` | vazio | Endpoint OTLP/HTTP dos traces. Sem ele, os spans não são exportados. |
