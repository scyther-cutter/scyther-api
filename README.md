# scyther-api

API do Scyther: autenticação, ciclo de vida do vídeo, URLs pré-assinadas e progresso em tempo real
(Bun + Elysia). É o único serviço que acessa o PostgreSQL.

Por enquanto, o repositório tem a base do serviço (migrations, rotas de operação, trace W3C e a
aplicação composta, `createApp` em `src/app.ts`, que monta tudo a partir da configuração), a
conta do usuário (cadastro, login e `/me`), o upload do vídeo direto ao S3, da criação à
confirmação, com renovação das URLs, a publicação dos pedidos de processamento no RabbitMQ, a aplicação dos eventos do
worker ao status do vídeo, a listagem, o detalhe com o progresso, o download do `.zip` e da miniatura, o
reprocessamento, a exclusão, o acompanhamento ao vivo por SSE, o limite de tentativas do login e as varreduras periódicas.

Design, ADRs e contratos: [`scyther-docs`](https://github.com/scyther-cutter/scyther-docs)
(§5.7 e §5.10 do design).

## Como rodar

Pré-requisitos: Bun 1.4 e Docker. O `scyther-chart` precisa estar clonado ao lado deste repositório.

```sh
docker compose up --build api
```

O compose sobe o Postgres, o RabbitMQ, o Redis e o S3 local (RustFS), cria o bucket, aplica as migrations e inicia a API
em http://localhost:3000.

Para processar os vídeos, suba também o worker, pelo compose do repositório dele. Os dois usam o mesmo
projeto e dividem a infraestrutura:

```sh
docker compose -f ../scyther-worker/compose.yaml up --build worker
```

### Caminho principal

Do cadastro ao download, com o worker real. Precisa de `curl`, `jq` e do `scyther-worker` clonado ao
lado, de onde sai o vídeo de exemplo. Rode na raiz deste repositório:

```sh
docker compose up --build --wait api
docker compose -f ../scyther-worker/compose.yaml up --build --wait worker

API=http://localhost:3000
VIDEO=../scyther-worker/test/testdata/sample.mp4
EMAIL="ana-$(date +%s)@example.com"
JSON='content-type: application/json'

curl -fsS --retry 10 --retry-all-errors "$API/ready"
curl -fsS "$API/auth/register" -H "$JSON" \
  -d "{\"name\":\"Ana\",\"email\":\"$EMAIL\",\"password\":\"senha-de-teste\"}"
TOKEN=$(curl -fsS "$API/auth/login" -H "$JSON" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"senha-de-teste\"}" | jq -r .token)
AUTH="authorization: Bearer $TOKEN"

CREATED=$(curl -fsS "$API/videos" -H "$AUTH" -H "$JSON" \
  -d "{\"filename\":\"sample.mp4\",\"contentType\":\"video/mp4\",\"sizeBytes\":$(($(wc -c < "$VIDEO")))}")
ID=$(echo "$CREATED" | jq -r .video.id)
ETAG=$(curl -fsS -T "$VIDEO" -o /dev/null -D - "$(echo "$CREATED" | jq -r '.upload.parts[0].url')" \
  | tr -d '\r' | awk 'tolower($1) == "etag:" { print $2 }')
curl -fsS "$API/videos/$ID/complete" -H "$AUTH" -H "$JSON" \
  -d "$(jq -n --arg etag "$ETAG" '{ parts: [{ partNumber: 1, etag: $etag }] }')"

until curl -fsS "$API/videos/$ID" -H "$AUTH" | jq -e '.status == "COMPLETED" or .status == "FAILED"'; do
  sleep 1
done
curl -fsS "$API/videos/$ID" -H "$AUTH" | jq
curl -fsS "$API/videos?status=COMPLETED" -H "$AUTH" | jq

curl -fsSL "$API/videos/$ID/download" -H "$AUTH" -o frames.zip
curl -fsSL "$API/videos/$ID/thumbnail" -H "$AUTH" -o thumb.jpg
```

O exemplo cabe numa parte só. Um arquivo maior que `partSize` vai em pedaços, um para cada URL de `parts`.

### Fora do contêiner

Para desenvolver fora do contêiner, com o Postgres, o RabbitMQ, o Redis e o S3 do `scyther-chart` de pé:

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
| `POST /auth/login` | Devolve `{ token, expiresAt }` e grava o cookie de sessão, ou 401 `INVALID_CREDENTIALS`. Com tentativas demais, 429 `TOO_MANY_ATTEMPTS` com `Retry-After`. |
| `POST /auth/logout` | Apaga o cookie de sessão. Responde 204, com ou sem sessão válida. |
| `GET /me` | Dados de quem está autenticado. Exige token. |
| `POST /videos` | Cria o vídeo e devolve as URLs pré-assinadas das partes. Exige token. Responde 201, ou 413 `TOO_LARGE`. |
| `POST /videos/:id/parts` | Devolve URLs novas para as partes de `partNumbers`. Exige token. Erros: 404 `VIDEO_NOT_FOUND`, 409 `UPLOAD_EXPIRED`. |
| `POST /videos/:id/complete` | Confirma o upload com `parts: [{ partNumber, etag }]` e devolve o vídeo em `QUEUED`. Exige token. Erros: 404 `VIDEO_NOT_FOUND`, 409 `UPLOAD_EXPIRED`, 422 `SIZE_MISMATCH`. |
| `GET /videos` | Lista os vídeos de quem está autenticado, do mais recente ao mais antigo. Aceita `limit`, `cursor` e `status`. Exige token. |
| `GET /videos/events` | Progresso e mudanças de status ao vivo, por SSE. Exige token. |
| `GET /videos/:id` | Vídeo com o último progresso. Exige token. Responde 404 `VIDEO_NOT_FOUND`. |
| `GET /videos/:id/download` | Redireciona (302) para o `.zip`. Exige token. Erros: 404 `VIDEO_NOT_FOUND`, 409 `NOT_READY`, 410 `EXPIRED`. |
| `GET /videos/:id/thumbnail` | Redireciona (302) para a miniatura, com os mesmos erros do download. |
| `POST /videos/:id/reprocess` | Coloca de novo na fila um vídeo `FAILED` ou `COMPLETED`, com `fps` e `frameFormat` opcionais. Exige token. Responde 202. Erros: 404 `VIDEO_NOT_FOUND`, 409 `NOT_REPROCESSABLE`, 410 `EXPIRED`. |
| `DELETE /videos/:id` | Exclui o vídeo e os arquivos dele. Exige token. Responde 204. Erros: 404 `VIDEO_NOT_FOUND`, 409 `VIDEO_ACTIVE`. |

## Autenticação

O e-mail é guardado com trim e em minúsculas, então `Ana@X.com` e ` ana@x.com` são a mesma conta.
A senha tem de 8 a 72 caracteres e é guardada com argon2id; o nome, de 1 a 100.

O login devolve um JWT HS256 com `sub` igual ao id do usuário, válido por `JWT_TTL_SECONDS`. Não
há refresh. E-mail inexistente e senha errada recebem a mesma resposta, e, quando o e-mail não
existe, a API verifica a senha contra um hash fictício, para o tempo de resposta não revelar se a
conta existe.

O token vai no header `Authorization: Bearer` ou no cookie de sessão, nunca na URL. Sem token, com token
adulterado ou expirado, as rotas protegidas respondem 401 `UNAUTHORIZED`. Se o header veio, só ele vale:
um Bearer inválido responde 401 mesmo com um cookie válido. Dados inválidos no corpo respondem 422
`VALIDATION_ERROR`.

### Cookie de sessão

O login também grava o token em `scyther_session`, com `HttpOnly`, `SameSite=Strict`, `Path=/` e `Max-Age`
igual a `JWT_TTL_SECONDS`. O JavaScript da página não consegue ler o cookie, e o navegador o envia sozinho no
download, na miniatura e no `EventSource`. O front e a API precisam estar na mesma origem.

O atributo `Secure` vem ligado. Num endereço HTTP, o navegador descarta o cookie, então use
`COOKIE_SECURE=false`, como no compose.

`POST /auth/logout` apaga o cookie, mas não revoga o token, que vale até expirar.

Erros saem sempre como `{ "error": { "code", "message" } }`, com `code` estável em inglês e
`message` em português. O log de acesso registra método, caminho, status e duração, nunca a query
string, o header `Authorization` nem os cookies.

### Limite de tentativas do login

Cada tentativa conta por IP e por e-mail no Redis, em janelas fixas que começam na primeira
tentativa. Quem passa do limite recebe 429 `TOO_MANY_ATTEMPTS`, com os segundos até o fim da janela
no header `Retry-After`, mesmo que a senha esteja certa. Um login bem-sucedido zera o contador do
e-mail, mas não o do IP. Tentativas de um IP já bloqueado não contam para o e-mail.

O IP é o último endereço do `X-Forwarded-For`, o que o ingress acrescenta; os anteriores vêm do
cliente e são ignorados. Sem o header, como no acesso direto pelo compose, vale só o limite por e-mail.
O ingress precisa enxergar o IP real do cliente: se o Service dele fizer SNAT
(`externalTrafficPolicy: Cluster`), muitos usuários dividem o mesmo contador.

Com o Redis fora do ar, o login continua funcionando sem limite e a API registra o aviso
`Rate limit not applied`. As chaves guardam o hash do e-mail e do IP, nunca o valor.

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

### Renovação das URLs

Um envio que passa de 15 minutos, ou que ficou sem rede, pede URLs novas só para as partes que faltam, com
`POST /videos/:id/parts` e `{ "partNumbers": [3, 4] }`. A resposta é 200 `{ partSize, parts: [{ partNumber, url }] }`,
com URLs válidas por mais 15 minutos. O multipart é o mesmo, então as partes já enviadas continuam valendo e entram na
confirmação com o `ETag` que receberam.

| Situação | Resposta |
|---|---|
| Vídeo inexistente ou de outra pessoa | 404 `VIDEO_NOT_FOUND` |
| Vídeo fora de `PENDING_UPLOAD` | 409 `UPLOAD_EXPIRED` |
| Lista vazia, número repetido ou além da última parte | 422 `VALIDATION_ERROR` |

O `partSize` vem de `UPLOAD_PART_BYTES`, e não do vídeo. Se essa configuração mudar no meio de um envio, a renovação
traz um `partSize` diferente do original ou recusa a parte com 422, e o arquivo precisa ser enviado de novo.

A renovação confere só o status do vídeo, sem consultar o S3. Se o multipart já não existe e o vídeo ainda está em
`PENDING_UPLOAD`, a resposta é 200, mas o `PUT` da parte falha no S3.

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
| O multipart não existe mais e não há source | 409 `UPLOAD_EXPIRED` | continua em `PENDING_UPLOAD`, até a varredura |
| O vídeo já foi abandonado pela varredura | 409 `UPLOAD_EXPIRED` | continua em `ABANDONED` |
| Tamanho diferente do declarado | 422 `SIZE_MISMATCH` | vai para `FAILED`, e o source é apagado |
| Partes que o S3 não reconhece | 422 `VALIDATION_ERROR` | continua em `PENDING_UPLOAD` |
| Vídeo inexistente ou de outra pessoa | 404 `VIDEO_NOT_FOUND` | — |

A métrica `scyther_api_videos_queued_total` conta os pedidos de processamento aceitos: cada vídeo que a
confirmação leva a `QUEUED` e cada [reprocessamento](#reprocessamento) aceito somam 1. Confirmações repetidas,
pedidos recusados e o reenvio de vídeos parados pela [varredura](#varreduras) não somam. É um contador por
réplica (use `sum`), e alimenta o painel "Solicitados" do `scyther-chart`. Se a app cair logo depois do commit,
aquele pedido fica fora da conta, embora seja processado.

## Consulta e download

`GET /videos` responde `{ items, nextCursor }`. O `limit` vai de 1 a 100 (padrão 20) e o `status` filtra
por um status. Para a página seguinte, envie o `nextCursor` em `cursor`, com o mesmo `status`; na última
página ele é `null`. A paginação é por posição (`created_at`, `id`), então um vídeo novo não desloca as
páginas seguintes. O cursor é opaco, e um inválido responde 422 `VALIDATION_ERROR`.

Além dos dados do envio, o vídeo traz, quando existem, `expiresAt`, o resultado (`frameCount`,
`durationSeconds` e `zipSizeBytes`) e o motivo da falha (`error: { code, message }`).

`GET /videos/:id` acrescenta `progress: { percent, updatedAt }`, lido da chave `video:{id}:progress` que o
worker grava no Redis. Sem progresso guardado, ou sem resposta do Redis em 1 s, o campo não vem. O progresso
anterior ao último `queued_at` também fica de fora, aqui e no SSE: é de antes de um reprocessamento, e o worker o
guarda por 1 h.

`/download` e `/thumbnail` respondem 302 para uma URL pré-assinada de 5 minutos, com o host de
`S3_PUBLIC_ENDPOINT`. Um vídeo `COMPLETED` com `expiresAt` vencido já responde 410 `EXPIRED`, mesmo antes
de o status mudar, porque o lifecycle do bucket pode ter apagado os arquivos.

O `.zip` baixa com o nome do vídeo: `aula 1.mp4` vira `aula 1.zip`, e um nome sem extensão só ganha o `.zip`. O nome
vai na própria URL assinada, que faz o S3 responder `Content-Disposition: attachment` com o `filename*` em UTF-8 e um
`filename` em ASCII, em que acentos, aspas, `\` e `%` viram `_`. A miniatura continua sem nome, para abrir na página.

## Reprocessamento

`POST /videos/:id/reprocess` coloca de novo na fila um vídeo `FAILED` ou `COMPLETED`. O corpo pode ser omitido, e
`fps` e `frameFormat` não informados continuam como estão. Numa transação só, o vídeo volta para `QUEUED` com novo
`queued_at`, o `reprocess_count` sobe, o resultado e o erro são limpos, e outro `cmd.video.process` vai para a
`outbox`, com `messageId` novo. O `expires_at` não muda, porque depende do source.

| Situação | Resposta |
|---|---|
| `PENDING_UPLOAD`, `QUEUED`, `PROCESSING` ou `ABANDONED` | 409 `NOT_REPROCESSABLE` |
| `FAILED` por `SIZE_MISMATCH`, porque o source foi apagado | 409 `NOT_REPROCESSABLE` |
| `EXPIRED`, ou `FAILED`/`COMPLETED` com `expires_at` vencido | 410 `EXPIRED` |
| Vídeo inexistente ou de outra pessoa | 404 `VIDEO_NOT_FOUND` |

De dois pedidos simultâneos, um responde 202 e o outro, 409. O `reprocess_count` identifica a execução: vai
no campo `execution` do pedido, e o worker o repete nos eventos. Um evento de outra execução é descartado, mesmo
que tenha ocorrido depois do reprocessamento. Num evento sem o campo, vale o horário: é descartado se o
`occurredAt` for anterior ao `queued_at`. Cada execução grava o `.zip` na própria chave.

## Exclusão

`DELETE /videos/:id` apaga o source, o `.zip` e a miniatura do S3 e remove a linha do banco. Os arquivos que não
existem são ignorados. Em `PENDING_UPLOAD`, o multipart é abortado antes. Em `QUEUED` ou `PROCESSING`, a resposta é
409 `VIDEO_ACTIVE`, porque o worker pode estar trabalhando no vídeo.

- O `.zip` e a miniatura de todas as execuções são apagados pelas chaves fixas
  `outputs/{userId}/{videoId}/{execution}/frames.zip` e `thumb.jpg`, de 0 ao `reprocess_count`, e pelas antigas, sem
  a execução. As do banco não bastam: um reprocessamento limpa as colunas, mas os arquivos da execução anterior
  continuam no S3.
- A linha fica travada enquanto os arquivos são apagados. Um reprocessamento pedido no mesmo instante espera e
  responde 404, em vez de ir para a fila sem o source.
- Os arquivos são apagados um por vez, com o source por último, para que uma falha no meio não deixe na listagem um
  vídeo que aceita reprocessamento sem ter o source.
- Se o S3 falhar, ou se uma das chamadas passar de 10 s, a resposta é 500 e o vídeo continua na listagem, para a
  pessoa tentar de novo. Até lá, o `.zip` ou a miniatura podem já ter sido apagados.
- Um evento do worker que chega depois recebe ack e vai para o log, com `VIDEO_NOT_FOUND`.

## Tempo real

`GET /videos/events` responde `text/event-stream` com os vídeos de quem está autenticado:

| Evento | `data` |
|---|---|
| `ready` | `{}`, quando as mudanças passam a chegar. Consulte `GET /videos` a cada `ready` |
| `status` | O vídeo, no mesmo formato de `GET /videos`, a cada mudança de status |
| `progress` | `{ videoId, percent, updatedAt }` |

```sh
curl -N "$API/videos/events" -H "$AUTH"
```

Depois do `ready` vem o último progresso de cada vídeo em `QUEUED` ou `PROCESSING` que já tenha algum. O
`id` identifica o evento, mas não há replay por `Last-Event-ID`: o que mudou antes do `ready` só aparece em
`GET /videos`. O `ready` se repete na mesma conexão quando o Redis volta de uma queda. A cada 15 s vai um
comentário `: heartbeat`.

O aviso do Redis só diz qual vídeo mudou. O `status` enviado é o do banco naquele momento, então um aviso
atrasado de outra réplica não faz o status voltar, e o mesmo status pode chegar duas vezes.

O `EventSource` do navegador não envia o header `Authorization`, mas envia o [cookie de
sessão](#cookie-de-sessão). A API encerra a conexão ao receber SIGTERM e quando não consegue ler
os vídeos no banco, e o cliente deve reconectar também nesses casos.

Qualquer réplica atende qualquer conexão. Cada réplica tem uma única conexão Redis de assinatura,
compartilhada pelos SSE abertos nela: `user:{userId}:videos` fica assinado enquanto a pessoa está
conectada, e `video:{id}:progress`, só enquanto o vídeo está ativo. O cliente Redis do Bun não refaz as
assinaturas quando reconecta, então a app abre outra conexão, assina tudo de novo e repete o snapshot. Um
`PING` a cada 15 s descobre a conexão que caiu sem avisar.
Sem o Redis, o SSE continua aberto, só com heartbeats, e volta sozinho.

A métrica `scyther_api_sse_connections` conta as conexões abertas por réplica (use `sum`).

## Publicação dos pedidos

Um relay roda em loop dentro da própria app e publica as linhas pendentes da `outbox` na exchange
`scyther.events`, em lotes de 100. Cada lote é uma transação com `FOR UPDATE SKIP LOCKED`, então
várias réplicas publicam ao mesmo tempo sem disputar a mesma linha. O `published_at` só é gravado
depois do confirm do RabbitMQ. Com a outbox vazia, o relay espera `OUTBOX_POLL_INTERVAL_MS`.

A linha continua pendente, e é tentada de novo no próximo intervalo, quando:

- o broker está fora do ar, recusa a mensagem ou não confirma em `AMQP_PUBLISH_TIMEOUT_MS` (a conexão é
  descartada e reaberta no intervalo seguinte);
- o broker bloqueia quem publica, por alarme de memória ou disco. A conexão fica aberta e nada é enviado
  até ele liberar, para não acumular cópias do mesmo pedido;
- nenhuma fila recebe a routing key. A mensagem vai com `mandatory`, porque o RabbitMQ confirma até o
  que ele descarta por falta de fila.

A entrega é *at-least-once*: se a API cair entre o confirm e o commit, o pedido sai de novo com o mesmo
`message_id`. No SIGTERM, a app termina o lote em andamento antes de sair. O `/ready` não depende do
RabbitMQ, porque a API continua aceitando uploads sem ele.

| Métrica | Valor |
|---|---|
| `scyther_api_outbox_pending_messages` | Quantas linhas estão pendentes |
| `scyther_api_outbox_oldest_pending_seconds` | Idade, em segundos, da linha pendente mais antiga, contada do `created_at`. Com a outbox vazia, `0` |

Os dois valores vêm do banco, então são os mesmos em todas as réplicas: use `max`, não `sum`. Sem acesso ao
banco, eles viram `NaN`. A idade alimenta o alerta `ScytherOutboxPendente`, do `scyther-chart`.

## Eventos do worker

A app consome `scyther-api.inbox` e aplica `evt.video.processing-started`, `completed` e `failed` à
máquina de estados. O `messageId` vai para `processed_events` na mesma transação da mudança de status,
então uma mensagem repetida não tem efeito. O ack só sai depois do commit.

| Situação | O que acontece |
|---|---|
| `messageId` já processado | ack |
| `execution` diferente do `reprocess_count` do vídeo, transição inválida ou vídeo inexistente | ack, com log e métrica |
| Mensagem malformada ou de outra `version` | direto para `scyther-api.inbox.dlq` |
| Falha ao aplicar, como o Postgres fora ou sem responder em 10 s | `.retry.5s`, depois `.retry.30s`, depois `.dlq` |

As tentativas são contadas no header `x-api-attempt` (ausente = 1), e o corpo é republicado sem mudança.
O `attempt` do envelope é do worker e não é usado aqui. Se a fila de espera não confirmar a mensagem, a
app a segura e tenta de novo, em vez de devolvê-la, para não gastar o `x-delivery-limit` da fila.

Depois de cada mudança de status, inclusive na confirmação do upload, o vídeo é publicado no canal Redis
`user:{userId}:videos`, no mesmo formato das respostas HTTP. Sem o Redis, só esse aviso se perde: a app
espera até 1 s, registra no log e segue. O aviso perdido não é reenviado depois, para não chegar atrás de um
status mais novo. O aviso e a métrica também se perdem se a app cair logo depois do commit, porque a
reentrega é tratada como repetida; o status no banco continua certo.

Métricas, que são contadores por réplica (use `sum`): `scyther_api_videos_completed_total`,
`scyther_api_videos_failed_total` (falhas do processamento, sem o `SIZE_MISMATCH` do upload) e
`scyther_api_events_discarded_total{reason}`, com `STALE_EVENT`, `INVALID_TRANSITION` ou
`VIDEO_NOT_FOUND`.

## Varreduras

Quatro varreduras rodam dentro da própria app, cada uma no seu loop, a cada `SWEEP_INTERVAL_MS`. A primeira
rodada só acontece depois de um intervalo, para uma app que acabou de voltar consumir antes os eventos que se
acumularam.

| Varredura | O que faz |
|---|---|
| `abandon-stale-uploads` | Vídeo em `PENDING_UPLOAD` há mais de `ABANDON_AFTER_HOURS`: aborta o multipart e passa para `ABANDONED` |
| `expire-videos` | Vídeo `COMPLETED` ou `FAILED` com `expires_at` vencido: passa para `EXPIRED` |
| `requeue-stuck-videos` | Vídeo em `QUEUED` cujo último pedido foi publicado há mais de `STUCK_QUEUED_MINUTES`: grava outro pedido na outbox, com `messageId` novo |
| `prune-messages` | Apaga as linhas da outbox publicadas e as de `processed_events` com mais de `RETENTION_DAYS` |

Cada rodada segura um advisory lock com o nome da varredura, preso à transação. A réplica que não consegue o
lock pula a rodada, e o lock se solta sozinho se a conexão cair. Fora a limpeza, cada rodada trata até 100
vídeos, dos mais antigos aos mais novos. O que falha fica para a rodada seguinte, sem impedir os outros.

- O multipart é abortado antes da mudança de status, para que uma falha do S3 seja tentada de novo. Se a pessoa
  confirmar o upload no mesmo instante, vale quem gravar primeiro.
- O reenvio não muda o `queued_at`, porque os eventos do pedido original seriam descartados como antigos. Ele
  atualiza o `updated_at`, e a contagem de `STUCK_QUEUED_MINUTES` recomeça daí.
- Um pedido que ainda está na outbox não é refeito, e o prazo conta da publicação dele. Assim, a volta do
  RabbitMQ depois de uma queda longa não republica tudo em dobro.
- `ABANDONED` e `EXPIRED` são avisados no SSE como qualquer mudança de status.

O log `Sweep finished` traz a varredura (`sweep`) e quantos itens ela tratou (`affected`).

## Testes

```sh
bun test            # sobe Postgres, RabbitMQ, Redis e RustFS descartáveis (testcontainers)
bun run lint
bun run fmt:check
bun run typecheck
```

O `bun test` falha se a cobertura ficar abaixo de 80%.

Há dois tipos de teste. Os unitários ficam ao lado do código (`*.test.ts` em `src/`) e testam
value objects, a máquina de estados do vídeo, casos de uso, controllers, o cursor da listagem, a leitura do progresso, as assinaturas do Redis, o limitador de tentativas, a leitura do IP do cliente, o relay da outbox, as varreduras, a leitura e o retry dos eventos do worker, o serviço de token, o cookie de sessão, o guard e o readiness com os fakes de
`test/support/fakes.ts`. Os de integração ficam em `test/` e entram pela aplicação composta.

As instâncias únicas (configuração, conexão com o Postgres, repositórios, lock das varreduras, storage S3, hasher, serviço de token, cookie de sessão,
relógio, outbox, publicador AMQP, Redis, leitor de progresso, publicador de status, limitadores do login, assinante do Redis e conexões SSE) ficam em `src/container.ts` e são lidas do ambiente na primeira importação. As rotas montam
os controllers e casos de uso a partir delas. As classes não importam o container, para os testes
unitários poderem injetar fakes.

Os testes de integração entram pela aplicação composta. O harness em `test/support/` sobe os quatro containers
uma vez por processo, cria um banco com as migrations, preenche `DATABASE_URL`, `JWT_SECRET`, as `S3_*` e as do RabbitMQ e só
então importa a aplicação. A aplicação fala com o Postgres, o RabbitMQ e o Redis por proxies TCP, que os testes
derrubam para simular a queda de cada um. O tempo é controlado com `setSystemTime` do `bun:test`. O RabbitMQ usa a topologia do `scyther-chart`, copiada para `test/fixtures/` por
`make sync-fixtures`.

A formatação é do oxfmt (`.oxfmtrc.json`, com aspas simples). No VS Code, o `.vscode/settings.json`
formata ao salvar com a extensão `oxc.oxc-vscode` no lugar do Prettier. Sem ela, o editor aplica
o padrão do Prettier (aspas duplas) e o `fmt:check` do CI reprova o PR.

## Contratos

Os testes validam o pedido gravado na outbox contra o schema de `contracts/`, com Ajv, e publicam os
`examples/` dos eventos na exchange para conferir o status do vídeo.

`contracts/` é uma cópia dos contratos do `scyther-docs`, clonado ao lado. `make sync-contracts`
atualiza a cópia e `make check-contracts` confere se ela está igual. O CI compara com a
`main` do `scyther-docs`, então uma mudança de contrato entra primeiro lá. A cópia não passa pelo oxfmt, para continuar idêntica à original.

## CI

Roda em todo PR e a cada push na `main` (`.github/workflows/ci.yml`):

| Job | O que faz |
|---|---|
| `quality` | Lint, formatação, tipos, testes com o mínimo de cobertura e análise no SonarCloud |
| `contracts` | Confere a cópia dos contratos com a do `scyther-docs` |
| `image` | Constrói a imagem e reprova vulnerabilidades altas e críticas que já têm correção (Trivy) |
| `publish` | Só na `main`: envia ao ECR a mesma imagem que o Trivy aprovou, com os 12 primeiros caracteres do commit e `latest` |

O SonarCloud precisa do secret `SONAR_TOKEN`. O `publish` precisa das credenciais da sessão do AWS Academy, gravadas por
`make github-secrets` do `scyther-infra`. Sem elas, o passo é pulado com um aviso, e o job passa.

O `publish` é um job separado para que as credenciais da AWS não fiquem no mesmo runner que o scanner de terceiros.

## Migrations

Cada arquivo `.sql` de `migrations/` roda uma vez, em ordem alfabética. As pendentes são aplicadas
juntas numa transação: se uma falhar, nenhuma fica aplicada. Um lock no banco impede que duas
réplicas migrem ao mesmo tempo.

Não edite uma migration que já está na `main`; crie outra.

## Configuração

| Variável | Padrão | |
|---|---|---|
| `DATABASE_URL` | obrigatória | |
| `AMQP_URL` | obrigatória | `amqp://` ou `amqps://`. A topologia é a do `scyther-chart`; a API não cria filas. |
| `AMQP_PUBLISH_TIMEOUT_MS` | `5000` | Prazo para o RabbitMQ confirmar cada mensagem e para o consumidor conectar e desconectar. |
| `AMQP_PREFETCH` | `10` | Eventos do worker tratados ao mesmo tempo por réplica. |
| `REDIS_URL` | obrigatória | |
| `OUTBOX_POLL_INTERVAL_MS` | `1000` | Espera do relay entre uma consulta e outra com a outbox vazia ou depois de uma falha. |
| `SWEEP_INTERVAL_MS` | `60000` | Espera de cada varredura entre uma rodada e outra. |
| `ABANDON_AFTER_HOURS` | `24` | Prazo para confirmar o upload. |
| `STUCK_QUEUED_MINUTES` | `30` | Tempo em `QUEUED`, desde a publicação do último pedido, até ele ser refeito. |
| `RETENTION_DAYS` | `7` | Retenção das linhas publicadas da outbox e dos eventos processados. Não muda a expiração dos vídeos. |
| `PORT` | `3000` | |
| `JWT_SECRET` | obrigatória | Chave HS256 dos tokens, com pelo menos 32 caracteres. O compose usa uma chave fixa de desenvolvimento. |
| `JWT_TTL_SECONDS` | `3600` | Validade do token e do cookie de sessão. |
| `COOKIE_SECURE` | `true` | Atributo `Secure` do cookie de sessão. Use `false` quando o endereço for HTTP. |
| `LOGIN_LIMIT_PER_IP` | `10` | Tentativas de login por IP em cada janela. |
| `LOGIN_LIMIT_PER_EMAIL` | `5` | Tentativas de login por e-mail em cada janela. |
| `LOGIN_WINDOW_SECONDS` | `900` | Duração da janela dos dois limites. |
| `S3_BUCKET` | obrigatória | |
| `S3_REGION` | `us-east-1` | |
| `S3_ENDPOINT` | vazio (AWS) | `http://s3:9000` no compose. |
| `S3_PUBLIC_ENDPOINT` | igual ao `S3_ENDPOINT` | Host das URLs pré-assinadas, como o navegador o enxerga. |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | vazio | As duas juntas ou nenhuma. Sem elas, valem as credenciais padrão do SDK. |
| `S3_FORCE_PATH_STYLE` | `false` | `true` para o RustFS. |
| `MAX_VIDEO_BYTES` | `2147483648` (2 GiB) | Acima disso, 413 `TOO_LARGE`. |
| `UPLOAD_PART_BYTES` | `16777216` (16 MiB) | Tamanho de cada parte; o S3 exige pelo menos 5 MiB. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | vazio | Endpoint OTLP/HTTP dos traces. Sem ele, os spans não são exportados. |
