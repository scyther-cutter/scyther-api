ALTER TABLE videos ADD COLUMN upload_id text;
ALTER TABLE videos RENAME COLUMN attempts TO reprocess_count;
