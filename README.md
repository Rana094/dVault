# dVault

A modular monolith for private file storage, secure sharing and URL shortening.
The application provides a responsive React workspace with accounts, private files and folders, named-user permissions, share policies/redemption APIs, short links, admin controls and owner analytics. Server sessions and CSRF protect private operations; automated verification uses real PostgreSQL.

## Development setup

Requirements: Java 21, Node.js 24, PostgreSQL 17, and network access for the first dependency download. Maven 3.9.11 is downloaded by the committed Maven wrapper. Spring Boot is pinned to 3.5.16; React/TypeScript/Vite dependencies are pinned by `frontend/package-lock.json`.

Create a local PostgreSQL database and set `DB_URL`, `DB_USERNAME`, and `DB_PASSWORD` in your shell using `.env.example` as a reference. The application does not automatically load `.env` files. Never commit real credentials. Set `COOKIE_SECURE=true` behind HTTPS in production.

```powershell
$env:DB_URL='jdbc:postgresql://localhost:5432/dvault'
$env:DB_USERNAME='<your local database user>'
$env:DB_PASSWORD='<your local database password>'
cd frontend
npm ci
npm test
npm run build
cd ../backend
.\mvnw.cmd -B verify
.\mvnw.cmd spring-boot:run
```

On Linux/macOS use `export` for environment variables and `./mvnw` for Maven. For interactive frontend development run `npm run dev` inside `frontend`; Vite proxies `/api` and `/u` to port 8080. The frontend build is copied into the Spring Boot jar when built before Maven. Production uses the same origin; `java -jar backend/target/dvault-0.1.0-SNAPSHOT.jar` serves the built workspace at port 8080.

## Docker and Compose

`Dockerfile` builds the React frontend (`node:24-alpine`), packages the Spring Boot fat JAR (`eclipse-temurin:21-jdk-alpine`), and runs as a non-root user (`dvault`) on `eclipse-temurin:21-jre-alpine` with an `/api/health` healthcheck. `docker-compose.yml` starts PostgreSQL 17 and the application with named volumes `dvault_pgdata` (database state) and `dvault_storage` (local vault objects at `/var/lib/dvault/storage`).

1. Copy `.env.example` to `.env` and set non-placeholder `DB_USERNAME` and `DB_PASSWORD` (plus optional `STORAGE_MODE=s3` and `STORAGE_S3_*` variables for a private S3-compatible bucket).
2. Start cleanly: `docker compose up --build -d` and verify `docker compose ps` shows both `postgres` and `app` healthy, and `curl -fsS http://localhost:8080/api/health` returns `{"status":"UP"}`.
3. Verify restart durability: register/sign in, upload a file, run `docker compose restart` (or `docker compose down && docker compose up -d` without `-v`), then confirm the account, file metadata, and downloaded bytes remain intact.

## Optional monitoring (Prometheus and Grafana)

Actuator exposes only `/actuator/health` (`show-details=never`) and `/actuator/prometheus` (`read_only`), while public process health remains at `/api/health`. Both Actuator endpoints reject anonymous callers (`401`) and regular `USER` accounts (`403`). Authenticated `ADMIN` sessions can read both endpoints; when `METRICS_SCRAPE_TOKEN` (at least 16 UTF-8 bytes) is configured, `MetricsScrapeFilter` also authorizes `GET /actuator/prometheus` via constant-time Bearer token verification (`ROLE_METRICS_SCRAPER`) without granting access to `/api/**`.

`DvaultMetricsListener` listens to committed `ShortUrlClickEvent` and `ShareDownloadEvent` domain events (`AFTER_COMMIT`) and increments two low-cardinality Micrometer counters (`dvault_short_url_redirects_total` and `dvault_share_downloads_total`) with no user IDs, aliases, tokens, or emails as tags.

1. Set non-placeholder `METRICS_SCRAPE_TOKEN` (at least 16 characters) and `GRAFANA_ADMIN_PASSWORD` in `.env`.
2. Start the optional stack: `docker compose --profile monitoring up --build -d` (default `docker compose up --build -d` keeps Prometheus and Grafana disabled).
3. Verify Prometheus target `dvault-app` is `UP` at `http://127.0.0.1:9090/targets`, and open the pre-provisioned **dVault Application Overview** dashboard in Grafana at `http://127.0.0.1:3000`.

## Architecture and shared contracts

- Backend: Java 21 / Spring Boot, Spring Security, JPA, Flyway and PostgreSQL. Feature packages are `com.dvault.auth`, `user`, `vault`, `storage`, `sharing`, `shortener`, `analytics`, `admin`, `security`, and `common`. Add packages when implementing their features. Controllers call services; services own transactions and use repositories/adapters. Return DTOs, never entities or storage object keys.
- Frontend: React + TypeScript + Vite. `src/components.tsx` supplies labeled fields, a native focus-trapping dialog, loading and retryable error states. `src/api.ts` centralizes same-origin session requests and CSRF headers. No authentication tokens in localStorage.
- Database: PostgreSQL only; Hibernate validates the schema and Flyway manages changes. `V001__users_and_roles.sql` creates users, roles and the user_roles join table. USER and ADMIN are the project-approved roles; anonymous visitors are not stored as a role. Rana assigns the next globally increasing migration version in actual merge order; never edit an applied migration. ERD and resource API details will be added with their implementing modules.
- Session security: CSRF protection stays enabled, session cookies are HttpOnly and SameSite=Lax, anonymous requests cannot read private APIs. Registration always assigns USER. Login verifies BCrypt passwords, rotates the session ID and resets CSRF, then explicitly persists authentication in the server session. Logout invalidates the session and expires its cookie. Requests under `/api/admin/**` require ADMIN; status is rechecked for existing sessions so suspended/deleted accounts are denied. Framework-generated accounts, HTTP Basic, remember-me and browser form-login redirects are disabled. Idle sessions expire after 30 minutes.
- Errors: Authentication validation and security failures use `{status,code,message,path,timestamp,fieldErrors}`. `fieldErrors` maps field names to messages; timestamps use UTC ISO-8601. Validation is 400, authentication 401, authorization 403, missing resource 404, conflict 409, expired link 410, upload limit 413 and rate limit 429. Clients must also tolerate non-JSON proxy errors.

## API and authentication

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/health` | `200 {"status":"UP"}`; process health, no private details |
| GET | `/api/auth/csrf` | `200 {"headerName":"X-CSRF-TOKEN","token":"…"}`; session-bound, masked CSRF token |
| POST | `/api/auth/register` | JSON `{email,password}` → `201 {id,email,roles:["USER"]}`; does not sign in automatically |
| POST | `/api/auth/login` | JSON `{email,password}` → `200 {id,email,roles}` and rotated session |
| GET | `/api/auth/session` | `200 {id,email,roles}` for the current session, otherwise 401 |
| POST | `/api/auth/logout` | 204 after session invalidation; requires CSRF |

The client retrieves CSRF before mutation and sends the returned header with same-origin cookies. Call `refreshCsrf()` after successful login and logout, then use `request<T>()` for subsequent API calls. Successful 204 responses return `undefined`. Do not retry mutations automatically. `frontend/src/auth.ts` provides typed register/login/logout/session functions and refreshes CSRF after successful login/logout. Account forms, route guards and `/api/users/me` profile functionality are intentionally scheduled for the next account UI module.

Email is stripped and lowercased before storage/lookup, with a PostgreSQL unique constraint protecting concurrent registrations. Passwords require 12 or more characters and at most 72 UTF-8 bytes to avoid BCrypt truncation; passwords are not trimmed. DTOs reject extra fields (including client-supplied roles), redact their string representation, and never return passwords or hashes. Duplicate emails produce 409; invalid fields or malformed/extra JSON fields produce 400; invalid, missing or suspended login credentials use the same generic 401 message. Login, registration and logout require a real session CSRF token, including anonymous login requests. `GET /api/auth/csrf` must be called again after authentication changes.

There are no default accounts or public admin signup. Initial ADMIN access must be granted to an existing registered account by the lead through trusted database administration, using the existing ADMIN role and a `user_roles` row. No credentials belong in migrations. New grants require a fresh login; account suspension immediately invalidates existing sessions on their next request. The admin screen manages users and suspension through protected APIs. Login rate limiting and email verification are not implemented in this slice.

### Current database relations

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : grants
    users ||--o{ short_urls : owns
    users ||--o{ folders : owns
    folders ||--o{ folders : contains
    users ||--o{ files : owns
    folders ||--o{ files : stores
    files ||--o{ file_permissions : grants
    users ||--o{ file_permissions : receives
    files ||--o{ share_links : shares
    users ||--o{ share_links : creates
    users ||--o{ click_logs : owns
    users ||--o{ download_logs : owns
    users ||--o{ analytics_outbox : queues
    users {
        bigint id PK
        varchar email UK
        varchar password_hash
        varchar status
        timestamptz created_at
    }
    roles {
        bigint id PK
        varchar name UK
    }
    user_roles {
        bigint user_id PK,FK
        bigint role_id PK,FK
    }
    short_urls {
        bigint id PK
        bigint owner_id FK
        varchar alias UK
        varchar target_url
        timestamptz expires_at
        boolean active
    }
    folders {
        bigint id PK
        bigint owner_id FK
        bigint parent_id FK
        varchar name
        timestamptz created_at
    }
    files {
        bigint id PK
        bigint owner_id FK
        bigint folder_id FK
        varchar object_key UK
        varchar original_name
        varchar content_type
        bigint size_bytes
        timestamptz created_at
    }
    file_permissions {
        bigint id PK
        bigint file_id FK
        bigint grantee_id FK
        varchar permission
        timestamptz created_at
    }
    share_links {
        bigint id PK
        bigint file_id FK
        bigint owner_id FK
        varchar token_hash UK
        varchar code_hash UK
        varchar policy
        varchar password_hash
        timestamptz expires_at
        bigint max_downloads
        bigint download_count
        timestamptz revoked_at
    }
    click_logs {
        uuid event_id PK
        bigint owner_id FK
        bigint short_url_id
        timestamptz created_at
    }
    download_logs {
        uuid event_id PK
        bigint owner_id FK
        bigint share_id
        bigint file_id
        timestamptz created_at
    }
    analytics_outbox {
        uuid event_id PK
        varchar kind
        timestamptz occurred_at
        bigint owner_id FK
        bigint link_id
        bigint file_id
    }
```

Deleting a user cascades to `user_roles`, `short_urls`, `folders`, `files`, `file_permissions`, and `share_links`; deleting a referenced role is restricted. Deleting a file cascades to `file_permissions` and `share_links`. Service-level folder deletion rejects nonempty folders with `409 FOLDER_NOT_EMPTY`.

### Storage design and non-atomic compensation

`StorageProvider` demonstrates the **Adapter** pattern (`LocalStorageProvider` for named volumes and `S3StorageProvider` for private S3-compatible buckets), keeping `VaultFileService` decoupled from filesystem or AWS SDK APIs. Uploads acquire a per-user `FOR UPDATE` lock on `users` to enforce quotas transactionally, stream to storage with a hard byte cap, and then persist metadata; if metadata persistence fails, `VaultFileService` performs best-effort compensating `storage.delete(objectKey)` so no orphan object remains. Deletions flush metadata removal inside `@Transactional` before calling `storage.delete(objectKey)`, so a failed object deletion rolls back the database transaction rather than losing metadata.

## Short link management

The **Short links** navigation item provides an account-scoped create/list/detail/edit/delete screen with generated/custom aliases, expiration and active settings, pagination, validation, error/empty/loading states, and deletion confirmation. A signed-out session sees a sign-in notice; account forms remain in the account UI module. Public `/u/{alias}` redirects are implemented with expiry and active checks. Click events feed the owner analytics module described below.

All `/api/urls` operations require a session, and mutations require CSRF. The owner comes exclusively from the authenticated principal. Another account receives 404 for detail/update/delete and cannot see the resource in its list. Request bodies cannot select an owner.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/api/urls` | 201 with resource DTO and Location pointing to its detail endpoint |
| GET | `/api/urls?page=0&size=10` | 200 `{content,page,size,totalElements,totalPages}`, newest ID first; maximum size 100 |
| GET | `/api/urls/{id}` | 200 owner resource DTO, otherwise 404 |
| PUT | `/api/urls/{id}` | 200 updated resource DTO; full replacement of destination/expiry/active settings |
| DELETE | `/api/urls/{id}` | 204 after owner-scoped deletion |

Create/update JSON: `{targetUrl,alias?,expiresAt?,active?}`. Response: `{id,alias,targetUrl,expiresAt,active}`. Only HTTP(S) destinations with a valid host are accepted; credentials, literal control characters, backslashes, malformed URLs and invalid ports are rejected. Destinations are parsed locally and never fetched by the server.

Aliases are stripped/lowercased and must match `[a-z0-9][a-z0-9_-]{2,31}`. A blank create alias generates 12 hexadecimal characters using SecureRandom, retrying occupied candidates up to eight times. Aliases are globally unique in PostgreSQL; collisions, including insert/update races, return 409. A blank update alias preserves the existing alias. Expiration is optional/null or a future UTC ISO-8601 instant; the screen converts local datetime input to UTC. `active` defaults to true when omitted. Validation errors return 400, anonymous requests 401, CSRF failures 403, and concealed missing/non-owned resources 404.

`V002__short_urls.sql` adds a many-to-one owner relation to users and an owner/id listing index. Deleting an account cascades its short URL metadata; no object storage is involved. V002 follows the integrated V001 and must retain the next available migration version at merge review. Redirect validation is implemented by RedirectService; V007 adds the analytics tables.

## Analytics event agreement for implementation

Alok publishes typed click/download events; Rana owns persistence/listeners. Each event carries a UUID `eventId`, UTC `occurredAt`, `ownerId` and `linkId`; downloads also carry `fileId`. No token, code, password or target URL belongs in an event. Publishers emit within their domain transaction, and analytics listeners process only after successful commit in their own transaction. Analytics persistence must enforce unique event IDs for idempotency; a failed listener must not turn a completed redirect/download into a reported failure. The analytics module must document and test recovery of failed event persistence before release. Clicks count accepted redirects; download counts represent atomically reserved authorized attempts, including failed streams. Sharing owns reservation enforcement; analytics never authorizes access. R6 implements this contract through the durable event queue described below.

## Owner analytics and Observer delivery

Database/transaction failures return a standard 503 `ANALYTICS_UNAVAILABLE` error without connection details. GET `/api/analytics` uses only the authenticated account, returning `{clicks,downloads,pendingEvents,files,usedBytes,shortLinks,shares}` with no-store. An owner ID supplied by a client never selects another account. Counts are all-time accepted short-link redirects and authorized share-download reservations (including storage/stream failures); previews, denied/expired requests and direct vault downloads do not count. The Overview screen displays real usage and activity, an empty state, recovery backlog and retryable errors. Refresh retrieves a current snapshot.

Observer participants are Alok's typed event publishers, `AnalyticsObserver`, `AnalyticsDelivery` and the log repositories. Publishers depend only on Spring events; analytics does not authorize sharing. A BEFORE_COMMIT observer captures identifiers/time in `analytics_outbox` in the action's transaction, so rolled-back actions leave no event. If capture fails, the original transaction fails before completion; an action is never acknowledged without its event being captured. AFTER_COMMIT invokes a separate bean with REQUIRES_NEW to insert ClickLog/DownloadLog and remove the queued event atomically. UUID primary keys and PostgreSQL ON CONFLICT make delivery retries idempotent. Post-commit failures are caught and produce a generic warning; the successful redirect/reservation retains its result.

Recovery reads the oldest 100 pending database events every 60 seconds and retries each in its own transaction. Restarting the app retains pending events; no memory-only event queue or external broker is required. Repeated delivery, parallel replicas and a crash between insert/delete cannot duplicate a count. Pending counts remain visible until recovery succeeds; operators should inspect the generic warnings and database availability if a backlog persists. `dvault.analytics.retry-delay-ms` changes the delay and `dvault.analytics.recovery-enabled=false` disables scheduling for deterministic tests only. Tests inject a failure after log insertion, verify rollback retains the committed queue row and the redirect still returns 302, then recover using a new recovery instance and verify exactly one count.

Additive migration V007 creates `click_logs`, `download_logs` and `analytics_outbox`, each linked to its owner with ON DELETE CASCADE. Source link/file IDs intentionally have no foreign key: deleting a file/share/short URL preserves historical counts; deleting the owner removes their history and pending events. Rows contain UUIDs, numeric IDs and timestamps, never tokens, codes, passwords, object keys or target URLs. No events from before this migration are reconstructed. Statistics use a consistent read-only database snapshot. Integration tests also cover rollback/no-transaction suppression, replay deduplication, real HTTP redirects/streams, failed-storage counting and account isolation/suspension.

## Public share redemption and download (A4)

POST `/api/public/shares/redeem` and POST `/api/public/shares/download` accept JSON `{token?,code?,password?}` with exactly one credential. Fetch `/api/auth/csrf` first and send its header with same-origin cookies; CSRF is required even for guests. Never put passwords, codes or tokens in query parameters. Redeem returns `{filename,sizeBytes,policy,expiresAt}` without consuming a slot. Download rechecks all rules and returns a streamed octet-stream attachment with no-store, no-referrer and nosniff headers. The recipient UI is A5.

Token lookup hashes the raw token; code lookup normalizes uppercase and uses the stable HMAC key. Password policy uses BCrypt; restricted policy uses the authenticated account and I4's actual read-grant query. Owner/grantee private-file endpoints remain separate; knowing a share ID is insufficient. Missing/unknown credentials return 404, denied password/grant 403, expired/revoked/limit 410, invalid body 400 and rate limit 429 with Retry-After. Suspended logged-in users remain rejected by the session status filter.

The bounded in-memory limiter allows 20 valid-body attempts per remote IP per minute across redeem/download (configurable via `dvault.sharing.attempts-per-minute`), including successes; it ignores spoofable forwarded headers. It caps active IP buckets at 10,000 and expires old windows. Limits reset on process restart and are per replica: a trusted shared edge limiter is required before scaling behind proxies. No public GET redemption/download route exists, and no credentials are logged.

Download reservation takes a PostgreSQL pessimistic row lock, revalidates policy/expiry/revocation/limit, increments download_count and publishes ShareDownloadEvent inside the same transaction. Share updates/deletes take the same row lock to avoid stale counters. The reservation commits before object storage opens; failed reads/streams still consume the authorized slot. Storage failures before streaming return generic 503 without leaking object keys. R6 listeners must process the typed UUID/time/owner/link/file event AFTER_COMMIT with idempotent persistence. A4 does not persist analytics. Concurrent-limit and failed-storage integration tests exercise these semantics.

## Share configuration (A3)

The Shares screen creates an owner-only share for an uploaded file. Choose PUBLIC, PASSWORD or RESTRICTED, optional future UTC expiry/download limit and optional share code. Credentials are revealed only in the creation response (no-store); list/detail/update never return tokens, codes or hashes. Hide credentials after saving them. Public redemption/download is now provided by the A4 APIs described above; recipient forms remain A5. Restricted policy input never creates a read grant.

Authenticated API: POST `/api/shares` -> 201 `{share,token,code}`; GET `/api/shares?page=0&size=10` -> `{content,page,size,totalElements,totalPages}`; GET/PUT/DELETE `/api/shares/{id}` -> 200/200/204. Mutation input is `{fileId,policy,password?,expiresAt?,maxDownloads?,codeEnabled?,revoked?}`. PUT preserves credentials, cannot change file or code-enabled state, retains an existing PASSWORD hash when password is blank, and can revoke irreversibly with `revoked:true`. Replacing a password requires 12 characters minimum and 72 UTF-8 bytes maximum. View fields: `{id,fileId,policy,expiresAt,maxDownloads,downloadCount,revokedAt,codeEnabled}`. Non-owners receive 404; unauthenticated 401; CSRF denial 403; invalid input 400. Pagination is bounded at 100.

Factory: ShareLinkFactory centralizes SecureRandom token/code generation, SHA-256 token digest, HMAC-SHA256 code digest and BCrypt password configuration. Tokens use 32 random bytes, codes 10 random bytes represented as 20 uppercase hexadecimal characters. Optional code creation requires a private stable `SHARE_CODE_HMAC_KEY` of at least 32 UTF-8 bytes; otherwise code-enabled creation returns 503, while token-only creation works. Changing that key invalidates existing codes. Never log or commit credentials. A4 code redemption uses the bounded attempt limiter described above.

Strategy: ShareAccessPolicy selects public, BCrypt password or authenticated-read-grant checks. ShareAccessService applies expiry/revocation/download-limit gates before every strategy, preventing bypass. Its internal context must be built only from server-verified identity and I4 grants, never request flags. A4 atomically reserves download counts before streaming; policy strategies themselves never increment counts. Policy and Factory tests cover both allowed and denied contexts.

`V004__share_links.sql` adds file/owner foreign keys, unique digests, policy/password and positive-limit constraints and owner/file indexes. File/user deletion cascades share metadata. Migration version is provisional until Rana coordinates merge order with Issac's unmerged V004 folders migration; final versions must be globally unique before merge and applied migrations must remain immutable.

## Object storage adapter

`com.dvault.storage.StorageProvider` defines the Adapter contract for generating server-controlled object keys (`vault/{ownerId}/{uuid}`), streaming uploads and downloads without buffering entire payloads, checking existence, and deleting objects. `LocalStorageProvider` writes atomically via a temporary file inside `STORAGE_LOCAL_DIR` (default `./storage/vault`) and blocks path traversal. `S3StorageProvider` streams to a private S3-compatible bucket (`STORAGE_MODE=s3` with `STORAGE_S3_BUCKET`, `STORAGE_S3_REGION`, `STORAGE_S3_ACCESS_KEY`, `STORAGE_S3_SECRET_KEY`, optional `STORAGE_S3_ENDPOINT`, and `STORAGE_S3_PATH_STYLE`) without public ACLs. Both adapters enforce `STORAGE_MAX_FILE_SIZE_BYTES` (default `26214400` bytes / 25 MiB) and clean up partial or mismatched uploads.

## Vault file management

The **My vault** workspace screen provides drag-and-drop and file-picker uploads with progress tracking, per-user quota display (`STORAGE_USER_QUOTA_BYTES`, default `262144000` bytes / 250 MiB), download links, rename/move dialogs, and delete confirmation. All `/api/files` routes require an authenticated session, and mutations require CSRF.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/api/files` | `multipart/form-data` (`file`, optional `folderId`) -> `201` file DTO (`objectKey` omitted) and `Location` |
| GET | `/api/files?page=0&size=10` | `200` `{content,page,size,totalElements,totalPages,usedBytes,quotaBytes}` |
| GET | `/api/files/{id}` | `200` owner file DTO, otherwise `404` |
| GET | `/api/files/{id}/download` | `200` streamed bytes with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff` |
| PATCH | `/api/files/{id}` | `200` updated file DTO (`originalName`, `folderId`, `clearFolder`) |
| DELETE | `/api/files/{id}` | `204` after deleting metadata and stored object |

`V003__files.sql` creates the `files` table (`id`, `owner_id` FK to `users` `ON DELETE CASCADE`, nullable `folder_id`, unique `object_key`, `original_name`, `content_type`, `size_bytes`, `created_at`). Quota checks lock the owner row transactionally; if metadata persistence fails after `StorageProvider.put`, the service triggers compensating object deletion.

## Folder organization

`V005__folders.sql` adds the `folders` table (`id`, `owner_id` FK to `users` `ON DELETE CASCADE`, self-referential `parent_id` `ON DELETE CASCADE`, `name`, `created_at`) and links `files.folder_id` to `folders.id` with `ON DELETE CASCADE` (service-level `DELETE /api/folders/{id}` still rejects nonempty folders with `409`). All `/api/folders` routes require authentication and CSRF on mutations.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/api/folders` | `201` created folder DTO `{id,parentId,name,createdAt}` |
| GET | `/api/folders?parentId=` | `200` `{current,breadcrumbs,folders}` for root or owned folder |
| GET | `/api/folders/{id}` | `200` owner folder DTO, otherwise `404` |
| PATCH | `/api/folders/{id}` | `200` renamed/moved folder DTO; rejects self/descendant cycles with `409` |
| DELETE | `/api/folders/{id}` | `204` after deleting empty folder; rejects nonempty folders with `409` |

## Named-user file permissions

`V006__file_permissions.sql` adds `file_permissions` (`file_id` FK `ON DELETE CASCADE`, `grantee_id` FK `ON DELETE CASCADE`, `permission` `'READ'`, unique `(file_id, grantee_id)`). `FilePermissionService` exposes `hasReadGrant(fileId, userId)` and `hasReadAccess(fileId, userId)` for sharing integration. Owners manage grants; grantees receive read-only access and cannot rename, move, delete, or reshare.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/api/files/{fileId}/permissions` | Owner-only `{email}` -> `201` `{id,fileId,granteeId,granteeEmail,permission,createdAt}` |
| GET | `/api/files/{fileId}/permissions` | Owner-only `200` list of active grants |
| DELETE | `/api/files/{fileId}/permissions/{granteeId}` | Owner-only `204` revoke |
| GET | `/api/shared-files?page=0&size=10` | `200` paginated `{content,page,size,totalElements,totalPages}` of files shared with caller |
| GET | `/api/shared-files/{fileId}/download` | `200` streamed attachment download for owner or grantee, otherwise `404` |

## Verification and collaboration

Run `./mvnw -B verify` from `backend/` (after the frontend build) to execute full-context MockMvc tests against the PostgreSQL configured in the environment. There is no H2 fallback. Frontend checks are `npm ci`, `npm test` and `npm run build`. CI runs **Backend verification** with a fresh PostgreSQL 17 service and **Frontend verification** on PRs targeting develop/main and pushes to those branches. Required checks must be configured after the first successful workflow run, before merging. Integration tests count separately from service unit tests. Registration service tests cover password hashing/USER-only assignment, duplicate-email refusal, and a concurrent unique-constraint failure. PostgreSQL integration checks cover registration, validation and role injection, case-insensitive duplicates, real CSRF tokens, login persistence/session rotation, logout, admin authorization and suspension of existing sessions. CI starts on a clean database; local R2 verification also upgrades the previously initialized R1 database through Flyway. Applied migration checksums remain validated on subsequent startup.

Work uses scoped feature branches and PRs to `develop`, independent approval, resolved conversations, and merge commits. No direct protected-branch writes, automatic merging or deployment is part of this foundation. Containerization and gated main-only Render deployment are later work; no deployment is claimed.

## Public short-link redirects

`GET /u/{alias}` returns 302 and a validated HTTP(S) Location for active, unexpired links without authentication. Missing aliases return 404; inactive, expired or unsafe stored destinations return 410 with the standard API error. Responses use no-store to recheck expiry/revocation on every request and no-referrer to avoid leaking the alias to the destination. Targets are never fetched by the server. The owner UI displays a public link and active/expired/inactive state.

RedirectService publishes ShortUrlClickEvent containing eventId, occurredAt, ownerId and linkId inside its transaction only after validation. R6 analytics must consume AFTER_COMMIT in a separate transaction and deduplicate event IDs. The analytics module persists these events after commit and retries queued failures. Rejected links emit no click event. Spring events decouple the shortener from analytics persistence (Observer integration).

## Account workspace

The workspace now restores the server session, offers registration/sign-in/sign-out forms and guards private navigation until authenticated. Registration requires a separate sign-in. Profile reads `GET /api/users/me` (401 anonymously, 200 with `{id,email,roles}` for the current account). Passwords and hashes are never returned. CSRF is refreshed after sign-in/sign-out; protected API 401 responses return the workspace to sign-in. The Overview dashboard reads actual owner statistics from /api/analytics. No browser token storage is used.

## Administration

ADMIN accounts can open Administration to view paginated users and real aggregate user/file/storage totals. `GET /api/admin/users?page=0&size=10`, `GET /api/admin/summary` and `PATCH /api/admin/users/{id}/status` (`{status:"ACTIVE"|"SUSPENDED"}`) require ADMIN; status changes also require CSRF. No passwords, hashes or object keys appear in responses. Self-suspension returns 409, missing users 404, invalid pagination 400. The existing per-request status filter rejects suspended accounts and invalidates their sessions on their next request. Reactivation permits a new login. Admin status does not grant private-file read access. The UI asks for confirmation before changing status. No public admin provisioning or role editing was added.

## Gated CI and Render configuration

PRs to develop/main and pushes to those branches run Frontend verification, PostgreSQL-backed Backend verification and Docker verification. Docker CI builds the multi-stage image, waits for compose health, checks `/api/health`, restarts the app and checks health again; its volumes are disposable. Require all three verification checks in branch protection. Only a verified push to main triggers Render deployment, serialized without canceling an active deployment. No PR receives deploy secrets and no pull_request_target workflow is used.

Configure a Git-backed Render Docker web service using repository root Dockerfile and branch main. Disable Render native auto-deploy to prevent duplicate triggers. Set health path `/api/health`, runtime `SERVER_PORT=8080`, `COOKIE_SECURE=true`, PostgreSQL DB_URL/DB_USERNAME/DB_PASSWORD, and private durable S3 storage settings from `.env.example` (STORAGE_MODE=s3). Never use the ephemeral Render filesystem for production files. Set a stable private SHARE_CODE_HMAC_KEY if codes are enabled. Configure any costs and resources manually.

GitHub Actions secrets: RENDER_DEPLOY_HOOK_URL and RENDER_API_KEY. Repository variables: RENDER_SERVICE_ID and RENDER_PUBLIC_URL (HTTPS origin). The deployment script validates main-push context, invokes the hook with the verified commit SHA, waits for that commit's deploy to become live through the Render API, then checks public health. Hook acceptance alone is not deployment success. Missing configuration fails explicitly. No deployment has been performed or claimed by this configuration PR; production credentials, service setup and actual release/smoke evidence remain required.

Render references: https://render.com/docs/deploy-hooks and https://api-docs.render.com/reference/list-deploys.

## Share management and recipient screens

The owner Shares screen lists paginated shares, loads details, edits policy/password/expiry/download limit, and confirms irreversible revocation. POST `/api/shares/{id}/revoke` is owner-only and CSRF protected; it is idempotent and preserves all settings, including past expiry, counters and credential hashes. Code generation remains creation-only. Existing passwords can be retained with a blank replacement. Revoked shares cannot be reactivated.

The public recipient screen is `/s`. Creation reveals a recipient URL `/s#<token>` once; the fragment stays in the browser and is never sent in the page request. Tokens/codes/passwords are sent only in same-origin CSRF-protected POST bodies, never browser storage. Recipients can paste a same-origin share URL, raw token or code, preview the authorized filename/size, then download an attachment. Passwords are optional for public shares; restricted shares offer sign-in and require an owner-granted read permission. Expired, revoked/limit, denied, missing, rate-limited and storage failures have explicit messages. Downloads revalidate access and reserve a slot; preview does not. Browser downloads materialize a blob (bounded by the configured server file-size limit), then revoke the object URL. The server continues streaming. Recipient links are private credentials: send them only to intended recipients. Analytics event contracts remain unchanged; A5 adds no analytics persistence.

## Vault demo and regression verification

1. **Clean startup**: Start with `docker compose up --build -d` (or local `sh mvnw spring-boot:run` with PostgreSQL env vars) and confirm `GET /api/health` returns `200 {"status":"UP"}`.
2. **Folder navigation & upload/download**: Sign in, open **My vault**, create nested folders (`Demo` -> `Specs`), verify breadcrumbs (`Root / Demo / Specs`), upload a file via drag-and-drop, verify the quota bar updates, and download the file to confirm byte equality.
3. **Named-user permissions**: Open **Permissions** on the file, grant `READ` access to a second registered user, sign in as the grantee, and download from **Shared with me** (verifying rename/delete/reshare controls are absent and API mutations return `404`).
4. **Restart durability**: Run `docker compose restart` (preserving `dvault_pgdata` and `dvault_storage` named volumes) and confirm uploaded files and metadata remain downloadable.
5. **Automated regression**: `VaultRegressionSmokeTest` verifies end-to-end CSRF-authenticated registration/login, nested folder creation and breadcrumbs, multipart upload, SHA-256 download equality, named-user permission sharing/download, restarted `LocalStorageProvider` persistence, and cleanup.

## Sharing design patterns (Factory and Strategy)

### Factory pattern: `ShareLinkFactory`

- **Problem:** Creating a share requires generating high-entropy secrets (`SecureRandom`), storing only non-reversible digests (`SHA-256` for 32-byte tokens, `HMAC-SHA256` with `SHARE_CODE_HMAC_KEY` for 10-byte uppercase codes), validating password byte bounds (`12` chars min, `72` UTF-8 bytes max), and BCrypt-hashing passwords while revealing raw secrets only once. Scattering this across controllers or services risks inconsistent digesting or accidental secret leaks.
- **Participants:** `ShareService` (client), `ShareLinkFactory` (factory), `ShareLinkFactory.Generated` (redacted one-time credential carrier), `ShareLink` (product entity), `PasswordEncoder` (collaborator).
- **Flow:** `ShareService.create()` delegates to `ShareLinkFactory.create(owner, file, input)`, which constructs `ShareLink`, computes digests and policy configuration (`configure`), and returns `Generated(link, token, code)` whose `toString()` redacts secrets. Updates reuse `configure()` without regenerating credentials.
- **SOLID benefit:** Single Responsibility isolates credential generation/hashing from HTTP and persistence orchestration; Open/Closed lets credential formats or policy validation evolve in one place.
- **Verified tests:** `ShareFactoryTest` (2 unit tests) and `ShareIntegrationTest` (6 integration tests).

```mermaid
classDiagram
    class ShareService {
        +create(owner, input) Created
        +update(owner, id, input) View
    }
    class ShareLinkFactory {
        -SecureRandom random
        -PasswordEncoder passwords
        -String codeKey
        +create(owner, file, input) Generated
        ~configure(share, input) void
        ~codeDigest(code) String
    }
    class ShareLink {
        +Policy policy
        +String tokenHash
        +String codeHash
        +String passwordHash
        +Instant expiresAt
        +Long maxDownloads
        +long downloadCount
        +Instant revokedAt
    }
    ShareService --> ShareLinkFactory : delegates creation
    ShareLinkFactory --> ShareLink : builds & configures
```

### Strategy pattern: `ShareAccessPolicy` and `ShareAccessService`

- **Problem:** Shares support three distinct authorization rules (`PUBLIC`, `PASSWORD`, `RESTRICTED`), yet every share must unconditionally enforce expiration, revocation, and download limits before checking policy-specific rules. Embedding branching logic inside controllers or letting strategies skip common gates risks bypass vulnerabilities.
- **Participants:** `ShareRedemptionService` (caller that derives server-side identity and `FilePermissionService.hasReadGrant` context), `ShareAccessService` (context/gatekeeper), `ShareAccessPolicy` (strategy interface), and concrete strategies `PublicAccess`, `PasswordAccess`, and `RestrictedAccess`.
- **Flow:** `ShareAccessService.check(share, context)` enforces expiry (`410 SHARE_EXPIRED`), revocation and max-download limits (`410 SHARE_UNAVAILABLE`) first, then selects the matching `ShareAccessPolicy` via `ShareAccessPolicy.forPolicy(share.policy, passwords)` and evaluates `allows(share, context)` (`403 SHARE_DENIED` on failure).
- **SOLID benefit:** Open/Closed and Single Responsibility keep each policy rule small, isolated, and independently testable while guaranteeing invariant lifecycle checks cannot be bypassed.
- **Verified tests:** `SharePolicyTest` (4 unit tests), `ShareRedemptionIntegrationTest` (8 integration tests), and `SharingAndRedirectLifecycleIntegrationTest` (3 end-to-end integration tests).

```mermaid
classDiagram
    class ShareRedemptionService {
        +redeem(input, userId) Preview
        +reserve(input, userId) Download
    }
    class ShareAccessService {
        +check(share, context) void
    }
    class ShareAccessPolicy {
        <<interface>>
        +allows(share, context) boolean
        +forPolicy(policy, passwords) ShareAccessPolicy
    }
    class PublicAccess {
        +allows(share, context) boolean
    }
    class PasswordAccess {
        +allows(share, context) boolean
    }
    class RestrictedAccess {
        +allows(share, context) boolean
    }
    ShareRedemptionService --> ShareAccessService : builds server context
    ShareAccessService --> ShareAccessPolicy : enforces gates then delegates
    ShareAccessPolicy <|.. PublicAccess
    ShareAccessPolicy <|.. PasswordAccess
    ShareAccessPolicy <|.. RestrictedAccess
```

```mermaid
flowchart TD
    A["Redeem or Download request"] --> B["Lookup by token SHA-256 or code HMAC-SHA256 (404 if missing)"]
    B --> C{"Expired? (expiresAt <= now)"}
    C -- Yes --> D["410 SHARE_EXPIRED"]
    C -- No --> E{"Revoked or downloadCount >= maxDownloads?"}
    E -- Yes --> F["410 SHARE_UNAVAILABLE"]
    E -- No --> G["Select ShareAccessPolicy strategy"]
    G --> H["PUBLIC: allow"]
    G --> I["PASSWORD: BCrypt match"]
    G --> J["RESTRICTED: authenticated userId + I4 readGrant"]
    H --> K["Authorized (preview or atomic reservation + ShareDownloadEvent)"]
    I -- Match --> K
    I -- Mismatch --> L["403 SHARE_DENIED"]
    J -- Granted --> K
    J -- Not granted --> L
```

## Sharing and shortener verification and demo evidence (A7)

### Actual A3 Red/Green CI evidence

- **Red CI run (failing test before fix):** [Actions run 47158995342](https://github.com/Rana094/dVault/actions/runs/47158995342) on PR #33 (commit `7f3d9f5`) — `SharePolicyTest.expiredSharesAreDeniedAcrossAllPolicies` genuinely failed prior to enforcing expiry across all strategies.
- **Green CI run (after fix):** [Actions run 47159443362](https://github.com/Rana094/dVault/actions/runs/47159443362) on PR #33 (fix commit `03fcdf2`) — enforcing expiration before every access strategy turned both Backend and Frontend verification green.

### Verified sharing and shortener test totals

| Scope | Test classes | Executed tests |
| --- | --- | ---: |
| Sharing & shortener unit tests | `ShortUrlServiceTest` (3), `RedirectServiceTest` (4), `ShareFactoryTest` (2), `SharePolicyTest` (4), `RedemptionRateLimiterTest` (1) | 14 |
| Sharing & shortener PostgreSQL integration tests | `ShortUrlIntegrationTest` (15), `ShareIntegrationTest` (6), `ShareRedemptionIntegrationTest` (8), `SharingAndRedirectLifecycleIntegrationTest` (3) | 32 |
| Sharing & shortener frontend tests | `ShortLinks.test.tsx` (7), `Shares.test.tsx` (3), `ShareManager.test.tsx` (2), `RecipientShare.test.tsx` (8) | 20 |

Combined repository verification after A7 (including merged I6 persistence tests): **103 backend tests** (36 unit, 67 PostgreSQL integration) and **42 frontend tests** across 11 Vitest files, with zero failures, errors or skips.

### Sharing and shortener demo checklist

1. **Short URL lifecycle & analytics:** Sign in, create a custom alias under **Short links**, open `/u/{alias}` anonymously (`302` with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`), confirm **Overview** (`GET /api/analytics`) increments `clicks`, deactivate or expire the link (`410 URL_UNAVAILABLE`, no extra click), and delete it (`404`, historical clicks preserved).
2. **Guest (`PUBLIC`) & `PASSWORD` share flows:** Upload a file in **My vault**, create a `PUBLIC` share (`maxDownloads=1`) and a `PASSWORD` share with code enabled, copy the one-time `/s#<token>` link and 20-character code, then hide credentials. Open `/s` without signing in: preview (`POST /api/public/shares/redeem`) leaves `downloadCount` and analytics at `0`; download (`POST /api/public/shares/download`) streams the exact file bytes and increments owner `downloads`; a second download hits `410 SHARE_UNAVAILABLE`. Test wrong password (`403 SHARE_DENIED`) vs valid password with the code (`200` preview and download).
3. **Restricted (`RESTRICTED`) & revocation/expiry lifecycle:** Create a `RESTRICTED` share; confirm anonymous and ungranted users receive `403`. Grant read access to a second user in **My vault**, sign in as that user on `/s`, preview and download (`200`, owner `downloads` increments). Revoke the read grant (`403`), then revoke the share via `POST /api/shares/{id}/revoke` (`410 SHARE_UNAVAILABLE`). For an expired share (`410 SHARE_EXPIRED`), clear or extend expiry in **Shares** to verify reactivation works while revoked shares remain permanently locked.

## System architecture and design patterns overview

```mermaid
flowchart LR
    SPA["React + TypeScript SPA (same-origin)"] --> SEC["Spring Security + CSRF + AccountStatusFilter"]
    SEC --> AUTH["auth / user / admin"]
    SEC --> VAULT["vault (files, folders, permissions)"]
    SEC --> SHARE["sharing (policies, factory, redemption)"]
    SEC --> URL["shortener (CRUD, /u/{alias} redirect)"]
    SEC --> ANA["analytics (owner dashboard API)"]

    VAULT --> ADAPTER["StorageProvider (Adapter)"]
    ADAPTER --> LOCAL["LocalStorageProvider (Docker volume)"]
    ADAPTER --> S3["S3StorageProvider (private S3 bucket)"]

    SHARE --> EVENTS["Spring ApplicationEvents"]
    URL --> EVENTS
    EVENTS --> OBS["AnalyticsObserver + analytics_outbox (Observer)"]
    OBS --> DB[("PostgreSQL 17 + Flyway V001-V007")]

    AUTH --> DB
    VAULT --> DB
    SHARE --> DB
    URL --> DB
    ANA --> DB
```

| Pattern | Owner | Key participants | Purpose & SOLID benefit | Verified tests |
| --- | --- | --- | --- | --- |
| **Adapter** | Issac (`IsaacAneek`) | `StorageProvider`, `LocalStorageProvider`, `S3StorageProvider` | Decouples `VaultFileService` from local filesystem vs AWS S3 SDK details while enforcing streaming and size limits. | `LocalStorageProviderTest`, `S3StorageProviderTest`, `VaultPersistenceIntegrationTest` |
| **Factory** | Alok (`2207098-ABTurjo`) | `ShareLinkFactory`, `ShareLinkFactory.Generated`, `ShareLink` | Centralizes `SecureRandom` token/code creation, SHA-256/HMAC-SHA256 digests, and BCrypt password validation with one-time reveal. | `ShareFactoryTest`, `ShareIntegrationTest` |
| **Strategy** | Alok (`2207098-ABTurjo`) | `ShareAccessService`, `ShareAccessPolicy`, `PublicAccess`, `PasswordAccess`, `RestrictedAccess` | Enforces invariant expiry/revocation/limit gates before delegating to policy-specific authorization checks. | `SharePolicyTest`, `ShareRedemptionIntegrationTest`, `SharingAndRedirectLifecycleIntegrationTest` |
| **Observer** | Rana (`Rana094`) + Alok publishers | `ShortUrlClickEvent`, `ShareDownloadEvent`, `AnalyticsObserver`, `AnalyticsDelivery`, `AnalyticsRecovery` | Decouples shortener/sharing from analytics via transactional `analytics_outbox` capture, `AFTER_COMMIT` idempotent delivery, and scheduled recovery. | `AnalyticsServiceTest`, `AnalyticsIntegrationTest` |

## Release verification, smoke checks and final evidence (R7)

### Automated release smoke verifier

Run the reusable smoke script against any local, Docker Compose, or deployed Render origin (no credentials are stored in the repository):

```powershell
# Safe read-only smoke against production or staging (health, SPA, CSRF, 401 guards, 404 redirect)
python .github/scripts/release_smoke.py --base-url https://your-service.onrender.com

# Full write-flow smoke against a disposable/staging environment only (adds register, login, short-link redirect, cleanup, logout)
python .github/scripts/release_smoke.py --base-url http://127.0.0.1:8080 --check-write-flow
```

Offline unit tests for both deployment and smoke scripts run automatically in CI via `python3 -m unittest discover -s .github/scripts -p "test_*.py"`.

### Verified full-suite test totals (R7)

| Suite | Executed tests | Status |
| --- | ---: | --- |
| Backend service & domain unit tests (Rana 10, Issac 12, Alok 14) | 36 | Passed (0 failures/errors/skips) |
| Backend PostgreSQL 17 controller/integration tests (Rana 31, Issac 9, Alok 32) | 72 | Passed (0 failures/errors/skips) |
| **Combined backend Maven verify (`./mvnw -B verify`)** | **108** | **Passed** |
| Frontend Vitest suite (`npm test` across 12 test files) | 45 | Passed + TypeScript/Vite build green |
| CI/release Python script unit tests (`unittest`) | 9 | Passed (`test_deploy_render.py` 5, `test_release_smoke.py` 4) |
| Packaged JAR live `release_smoke.py --check-write-flow` | 7 checks | Passed (`health:200:UP`, SPA `/` & `/s`, CSRF, 401 guards, 404 redirect, register/login/short-link/redirect/logout) |

### Production release & demo readiness checklist

1. **Branch protection & CI gates:** Verify all PRs merge into `develop` via independent approval and green **Frontend verification**, **Backend verification**, and **Docker verification** checks, then promote `develop` -> `main` via a separate reviewed release PR.
2. **Render production configuration (required before claiming live production health):** Configure GitHub Actions secrets `RENDER_DEPLOY_HOOK_URL` and `RENDER_API_KEY`, repository variables `RENDER_SERVICE_ID` and `RENDER_PUBLIC_URL` (HTTPS), Render runtime `COOKIE_SECURE=true`, PostgreSQL credentials (rotated if ever exposed), private durable S3 bucket settings (`STORAGE_MODE=s3`, `STORAGE_S3_*`), and a 32+ byte `SHARE_CODE_HMAC_KEY`. Disable Render native auto-deploy so only green `main` pushes trigger deployment.
3. **Post-deploy production verification:** Wait for the main-push `Render deployment` job to verify commit parity and `/api/health`, then run `python3 .github/scripts/release_smoke.py --base-url "$RENDER_PUBLIC_URL"` and record the live URL and smoke result.
4. **15-minute presentation flow:** Rana (5 min: architecture, session/CSRF/RBAC security, admin suspension, analytics Observer, CI/CD & release verification), Issac (5 min: `StorageProvider` Adapter, ERD & migrations, Docker restart durability, vault/folder/permissions tests), Alok (5 min: URL shortener & redirects, `ShareLinkFactory` & `ShareAccessPolicy` Strategy, A3 red/green CI, sharing lifecycle tests, and optional Prometheus/Grafana monitoring).
