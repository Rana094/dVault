ALTER TABLE share_links
    ADD COLUMN encrypted_token TEXT,
    ADD COLUMN encrypted_code TEXT;

ALTER TABLE short_urls
    ADD COLUMN share_id BIGINT REFERENCES share_links(id) ON DELETE SET NULL;

CREATE INDEX idx_short_urls_share_id ON short_urls(share_id) WHERE share_id IS NOT NULL;
