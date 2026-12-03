CREATE TABLE outbox (
  id           uuid        PRIMARY KEY,
  message_id   uuid        NOT NULL UNIQUE,
  routing_key  text        NOT NULL,
  payload      jsonb       NOT NULL,
  headers      jsonb       NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE INDEX outbox_pending_idx ON outbox (created_at) WHERE published_at IS NULL;
