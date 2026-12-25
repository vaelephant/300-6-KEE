-- NULL means unmeasured, not an empty text. The server backfills local files.
ALTER TABLE documents ADD COLUMN token_count bigint CHECK (token_count >= 0);
