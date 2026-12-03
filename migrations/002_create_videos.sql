CREATE TABLE videos (
  id                uuid        PRIMARY KEY,
  user_id           uuid        NOT NULL REFERENCES users (id),
  original_filename text        NOT NULL CHECK (char_length(original_filename) BETWEEN 1 AND 255),
  content_type      text        NOT NULL,
  size_bytes        bigint      NOT NULL CHECK (size_bytes > 0),
  fps               numeric     NOT NULL CHECK (fps BETWEEN 0.1 AND 5),
  frame_format      text        NOT NULL CHECK (frame_format IN ('PNG', 'JPEG')),
  status            text        NOT NULL DEFAULT 'PENDING_UPLOAD' CHECK (
    status IN ('PENDING_UPLOAD', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED', 'ABANDONED')
  ),
  source_key        text        NOT NULL,
  zip_key           text,
  zip_size_bytes    bigint,
  thumbnail_key     text,
  frame_count       integer,
  duration_seconds  numeric,
  error_code        text,
  error_message     text,
  attempts          integer     NOT NULL DEFAULT 0,
  queued_at         timestamptz,
  started_at        timestamptz,
  completed_at      timestamptz,
  expires_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX videos_user_id_created_at_idx ON videos (user_id, created_at DESC);
CREATE INDEX videos_status_updated_at_idx ON videos (status, updated_at);
