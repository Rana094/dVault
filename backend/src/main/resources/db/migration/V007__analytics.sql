-- Event IDs and source identifiers intentionally contain no credentials or target URLs.
-- Source IDs have no FK: historical counts survive a file/share/short-link deletion.
-- Owner deletion removes both history and pending work.
CREATE TABLE click_logs (
 event_id UUID PRIMARY KEY,
 owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 short_url_id BIGINT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_click_owner_time ON click_logs(owner_id,created_at DESC);
CREATE TABLE download_logs (
 event_id UUID PRIMARY KEY,
 owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 share_id BIGINT NOT NULL,
 file_id BIGINT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_download_owner_time ON download_logs(owner_id,created_at DESC);
CREATE TABLE analytics_outbox (
 event_id UUID PRIMARY KEY,
 kind VARCHAR(8) NOT NULL CHECK (kind IN ('CLICK','DOWNLOAD')),
 occurred_at TIMESTAMPTZ NOT NULL,
 owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 link_id BIGINT NOT NULL,
 file_id BIGINT,
 CHECK ((kind='CLICK' AND file_id IS NULL) OR (kind='DOWNLOAD' AND file_id IS NOT NULL))
);
CREATE INDEX idx_analytics_pending ON analytics_outbox(occurred_at,event_id);
CREATE INDEX idx_analytics_pending_owner ON analytics_outbox(owner_id);
