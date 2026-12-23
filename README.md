# scyther-api

API do Scyther: autenticação, ciclo de vida do vídeo, URLs pré-assinadas e progresso em tempo real
(Bun + Elysia). É o único serviço que acessa o PostgreSQL.

Por enquanto, o repositório tem a base do serviço (migrations, rotas de operação, trace W3C e a
aplicação composta, `createApp` em `src/app.ts`, que monta tudo a partir da configuração), a
conta do usuário (cadastro, login e `/me`) e o upload do vídeo direto ao S3, da criação à
confirmação. O pedido de processamento já é gravado na outbox, mas ainda não é publicado.

Design, ADRs e contratos: [`scyther-docs`](https://github.com/scyther-cutter/scyther-docs)
(§5.7 e §5.10 do design).

## Como rodar

Pré-requisitos: Bun 1.4 e Docker. O `scyther-chart` precisa estar clonado ao lado deste repositório.

```sh
docker compose up --build api
```

O compose sobe o Postgres e o S3 local (RustFS), cria o bucket, aplica as migrations e inicia a API
em http://localhost:3000.

Para desenvolver fora do contêiner, com o Postgres e o S3 do `scyther-chart` de pé:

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
| `POST /auth/register` | Cria a conta com `name`, `email` e `password`. Responde 201, ou 409 `EMAIL_TAKEN`. |
| `POST /auth/login` | Devolve `{ token, expiresAt }`, ou 401 `INVALID_CREDENTIALS`. |
| `GET /me` | Dados de quem está autenticado. Exige `Authorization: Bearer <token>`. |
| `POST /videos` | Cria o vídeo e devolve as URLs pré-assinadas das partes. Exige token. Responde 201, ou 413 `TOO_LARGE`. |
| `POST /videos/:id/complete` | Confirma o upload com `parts: [{ partNumber, etag }]` e devolve o vídeo em `QUEUED`. Exige token. Erros: 404 `VIDEO_NOT_FOUND`, 409 `UPLOAD_EXPIRED`, 422 `SIZE_MISMATCH`. |

## Autenticação

O e-mail é guardado com trim e em minúsculas, então `Ana@X.com` e ` ana@x.com` são a mesma conta.
A senha tem de 8 a 72 caracteres e é guardada com argon2id; o nome, de 1 a 100.

O login devolve um JWT HS256 com `sub` igual ao id do usuário, válido por `JWT_TTL_SECONDS`. Não
há refresh. E-mail inexistente e senha errada recebem a mesma resposta, e, quando o e-mail não
existe, a API verifica a senha contra um hash fictício, para o tempo de resposta não revelar se a
conta existe.

O token vai sempre no header `Authorization: Bearer`, nunca na URL. Sem token, com token
adulterado ou expirado, as rotas protegidas respondem 401 `UNAUTHORIZED`. Dados inválidos no corpo
respondem 422 `VALIDATION_ERROR`.

Erros saem sempre como `{ "error": { "code", "message" } }`, com `code` estável em inglês e
`message` em português. O log de acesso registra método, caminho, status e duração, nunca a query
string nem o header `Authorization`.

## Upload

`POST /videos` recebe `filename` (1 a 255 caracteres), `sizeBytes`, `contentType` (`video/*`), `fps`
(0.1 a 5, padrão 1) e `frameFormat` (`PNG` ou `JPEG`, padrão `JPEG`). Responde 201 com o vídeo em
`PENDING_UPLOAD` e `upload: { partSize, parts: [{ partNumber, url }] }`.

O upload é sempre multipart, mesmo com uma parte só. O cliente envia cada pedaço de `partSize` bytes
(o último pode ser menor) num `PUT` para a URL da parte e guarda o `ETag` da resposta. As URLs valem
15 minutos. O arquivo vai para `uploads/{userId}/{videoId}/source`; o nome original só é guardado no
banco e nunca entra na chave.

A URL pré-assinada é assinada com o host, então a API usa dois clientes S3: um fala com
`S3_ENDPOINT` e o outro só assina, com `S3_PUBLIC_ENDPOINT`. No compose, a API acessa `s3:9000` e o
navegador recebe URLs de `localhost:9000`. Os dois clientes só calculam checksum quando o S3 exige,
porque o SDK incluiria na URL o CRC32 de um corpo vazio e o S3 recusaria a parte.

### Confirmação

`POST /videos/:id/complete` conclui o multipart, confere o tamanho real com o declarado e, numa
transação só, coloca o vídeo em `QUEUED` e grava o `cmd.video.process` na tabela `outbox`, com o
`traceparent` da requisição. O vídeo expira 7 dias depois do `LastModified` do source, o mesmo prazo
do lifecycle do bucket.

A confirmação pode ser repetida. Com o vídeo já em `QUEUED` ou além, a resposta é o estado atual, sem
novo pedido. Se o S3 concluiu o multipart mas a API caiu antes de gravar, a repetição encontra o
source e segue daí. Confirmações simultâneas geram um pedido só, porque o `UPDATE` exige que o vídeo
ainda esteja em `PENDING_UPLOAD`.

| Situação | Resposta | Vídeo |
|---|---|---|
| O multipart não existe mais e não há source | 409 `UPLOAD_EXPIRED` | continua em `PENDING_UPLOAD` |
| Tamanho diferente do declarado | 422 `SIZE_MISMATCH` | vai para `FAILED`, e o source é apagado |
| Partes que o S3 não reconhece | 422 `VALIDATION_ERROR` | continua em `PENDING_UPLOAD` |
| Vídeo inexistente ou de outra pessoa | 404 `VIDEO_NOT_FOUND` | — |

## Testes

```sh
bun test            # sobe Postgres, RabbitMQ, Redis e RustFS descartáveis (testcontainers)
bun run lint
bun run fmt:check
bun run typecheck
```

O `bun test` falha se a cobertura ficar abaixo de 80%.

Há dois tipos de teste. Os unitários ficam ao lado do código (`*.test.ts` em `src/`) e testam
value objects, a máquina de estados do vídeo, casos de uso, controllers, o serviço de token, o guard e o readiness com os fakes de
`test/support/fakes.ts`. Os de integração ficam em `test/` e entram pela aplicação composta.

As instâncias únicas (configuração, conexão com o Postgres, repositórios, storage S3, hasher, serviço de token e
relógio) ficam em `src/container.ts` e são lidas do ambiente na primeira importação. As rotas montam
os controllers e casos de uso a partir delas. As classes não importam o container, para os testes
unitários poderem injetar fakes.

Os testes de integração entram pela aplicação composta. O harness em `test/support/` sobe os quatro containers
uma vez por processo, cria um banco com as migrations, preenche `DATABASE_URL`, `JWT_SECRET` e as `S3_*` e só
então importa a aplicação. O tempo é controlado com `setSystemTime` do `bun:test`. O RabbitMQ usa a topologia do `scyther-chart`, copiada para `test/fixtures/` por
`make sync-fixtures`.

A formatação é do oxfmt (`.oxfmtrc.json`, com aspas simples). No VS Code, o `.vscode/settings.json`
formata ao salvar com a extensão `oxc.oxc-vscode` no lugar do Prettier. Sem ela, o editor aplica
o padrão do Prettier (aspas duplas) e o `fmt:check` do CI reprova o PR.

## Contratos

Os testes validam o pedido gravado na outbox contra o schema de `contracts/`, com Ajv.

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
| `JWT_SECRET` | obrigatória | Chave HS256 dos tokens, com pelo menos 32 caracteres. O compose usa uma chave fixa de desenvolvimento. |
| `JWT_TTL_SECONDS` | `3600` | Validade do token. |
| `S3_BUCKET` | obrigatória | |
| `S3_REGION` | `us-east-1` | |
| `S3_ENDPOINT` | vazio (AWS) | `http://s3:9000` no compose. |
| `S3_PUBLIC_ENDPOINT` | igual ao `S3_ENDPOINT` | Host das URLs pré-assinadas, como o navegador o enxerga. |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | vazio | As duas juntas ou nenhuma. Sem elas, valem as credenciais padrão do SDK. |
| `S3_FORCE_PATH_STYLE` | `false` | `true` para o RustFS. |
| `MAX_VIDEO_BYTES` | `2147483648` (2 GiB) | Acima disso, 413 `TOO_LARGE`. |
| `UPLOAD_PART_BYTES` | `16777216` (16 MiB) | Tamanho de cada parte; o S3 exige pelo menos 5 MiB. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | vazio | Endpoint OTLP/HTTP dos traces. Sem ele, os spans não são exportados. |
