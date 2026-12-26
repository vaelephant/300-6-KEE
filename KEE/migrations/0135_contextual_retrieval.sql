-- Generated context is retrieval metadata. Evidence and original vectors remain untouched.
ALTER TABLE knowledge_bases ADD COLUMN context_level int NOT NULL DEFAULT 0
    CHECK (context_level BETWEEN 0 AND 2);
ALTER TABLE documents ADD COLUMN context_level int NOT NULL DEFAULT 0,
    ADD COLUMN context_state text NOT NULL DEFAULT 'idle',
    ADD COLUMN context_model text,
    ADD COLUMN context_run uuid;
ALTER TABLE chunks ADD COLUMN context_prefix text, ADD COLUMN context_embedding vector;
