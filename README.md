# dVault

A modular monolith for private file storage, secure sharing and URL shortening.
The application currently provides a responsive React workspace, registration and session authentication APIs, CSRF protection, and automated verification. Account forms/profile screens and domain features are subsequent modules; navigation shows release status rather than fabricated file or analytics data.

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

There are no default accounts or public admin signup. Initial ADMIN access must be granted to an existing registered account by the lead through trusted database administration, using the existing ADMIN role and a `user_roles` row. No credentials belong in migrations. New grants require a fresh login; account suspension immediately invalidates existing sessions on their next request. Admin role/user management endpoints are subsequent work. Login rate limiting and email verification are not implemented in this slice.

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
```

Deleting a user cascades to `user_roles`, `short_urls`, `folders`, `files`, `file_permissions`, and `share_links`; deleting a referenced role is restricted. Deleting a file cascades to `file_permissions` and `share_links`. Service-level folder deletion rejects nonempty folders with `409 FOLDER_NOT_EMPTY`.

### Storage design and non-atomic compensation

`StorageProvider` demonstrates the **Adapter** pattern (`LocalStorageProvider` for named volumes and `S3StorageProvider` for private S3-compatible buckets), keeping `VaultFileService` decoupled from filesystem or AWS SDK APIs. Uploads acquire a per-user `FOR UPDATE` lock on `users` to enforce quotas transactionally, stream to storage with a hard byte cap, and then persist metadata; if metadata persistence fails, `VaultFileService` performs best-effort compensating `storage.delete(objectKey)` so no orphan object remains. Deletions flush metadata removal inside `@Transactional` before calling `storage.delete(objectKey)`, so a failed object deletion rolls back the database transaction rather than losing metadata.

## Short link management

The **Short links** navigation item provides an account-scoped create/list/detail/edit/delete screen with generated/custom aliases, expiration and active settings, pagination, validation, error/empty/loading states, and deletion confirmation. A signed-out session sees a sign-in notice; account forms remain in the account UI module. Public `/u/{alias}` redirects are implemented with expiry and active checks. Click events are published; analytics persistence is scheduled for R6.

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

`V002__short_urls.sql` adds a many-to-one owner relation to users and an owner/id listing index. Deleting an account cascades its short URL metadata; no object storage is involved. V002 follows the integrated V001 and must retain the next available migration version at merge review. No analytics persistence or redirect behavior is claimed.

## Analytics event agreement for implementation

Alok publishes typed click/download events; Rana owns persistence/listeners. Each event carries a UUID `eventId`, UTC `occurredAt`, `ownerId` and `linkId`; downloads also carry `fileId`. No token, code, password or target URL belongs in an event. Publishers emit within their domain transaction, and analytics listeners process only after successful commit in their own transaction. Analytics persistence must enforce unique event IDs for idempotency; a failed listener must not turn a completed redirect/download into a reported failure. The analytics module must document and test recovery of failed event persistence before release. Clicks count accepted redirects; download counts represent atomically reserved authorized attempts, including failed streams. Sharing owns reservation enforcement; analytics never authorizes access. These are proposed integration contracts for peer review, not claims of implemented analytics.

## Share configuration (A3)

The Shares screen creates an owner-only share for an uploaded file. Choose PUBLIC, PASSWORD or RESTRICTED, optional future UTC expiry/download limit and optional share code. Credentials are revealed only in the creation response (no-store); list/detail/update never return tokens, codes or hashes. Hide credentials after saving them. Public redemption/download is not exposed yet; A4 adds the receiver flow and server-side permission lookup after I4 is merged. Restricted policy input never creates a read grant.

Authenticated API: POST `/api/shares` -> 201 `{share,token,code}`; GET `/api/shares?page=0&size=10` -> `{content,page,size,totalElements,totalPages}`; GET/PUT/DELETE `/api/shares/{id}` -> 200/200/204. Mutation input is `{fileId,policy,password?,expiresAt?,maxDownloads?,codeEnabled?,revoked?}`. PUT preserves credentials, cannot change file or code-enabled state, retains an existing PASSWORD hash when password is blank, and can revoke irreversibly with `revoked:true`. Replacing a password requires 12 characters minimum and 72 UTF-8 bytes maximum. View fields: `{id,fileId,policy,expiresAt,maxDownloads,downloadCount,revokedAt}`. Non-owners receive 404; unauthenticated 401; CSRF denial 403; invalid input 400. Pagination is bounded at 100.

Factory: ShareLinkFactory centralizes SecureRandom token/code generation, SHA-256 token digest, HMAC-SHA256 code digest and BCrypt password configuration. Tokens use 32 random bytes, codes 10 random bytes represented as 20 uppercase hexadecimal characters. Optional code creation requires a private stable `SHARE_CODE_HMAC_KEY` of at least 32 UTF-8 bytes; otherwise code-enabled creation returns 503, while token-only creation works. Changing that key invalidates existing codes. Never log or commit credentials. No code redemption exists yet; A4 must rate-limit attempts before exposing it.

Strategy: ShareAccessPolicy selects public, BCrypt password or authenticated-read-grant checks. ShareAccessService applies expiry/revocation/download-limit gates before every strategy, preventing bypass. Its internal context must be built only from server-verified identity and I4 grants, never request flags. A4 must atomically reserve download counts before streaming; this slice does not increment counts or authorize public downloads. Policy and Factory tests cover both allowed and denied contexts.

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

RedirectService publishes ShortUrlClickEvent containing eventId, occurredAt, ownerId and linkId inside its transaction only after validation. R6 analytics must consume AFTER_COMMIT in a separate transaction and deduplicate event IDs. This slice does not persist counts or claim analytics delivery/retry. Rejected links emit no click event. Spring events decouple the shortener from analytics persistence (Observer integration).

## Account workspace

The workspace now restores the server session, offers registration/sign-in/sign-out forms and guards private navigation until authenticated. Registration requires a separate sign-in. Profile reads `GET /api/users/me` (401 anonymously, 200 with `{id,email,roles}` for the current account). Passwords and hashes are never returned. CSRF is refreshed after sign-in/sign-out; protected API 401 responses return the workspace to sign-in. Dashboard metrics remain unavailable until the analytics module supplies real values. No browser token storage is used.

## Administration

ADMIN accounts can open Administration to view paginated users and real aggregate user/file/storage totals. `GET /api/admin/users?page=0&size=10`, `GET /api/admin/summary` and `PATCH /api/admin/users/{id}/status` (`{status:"ACTIVE"|"SUSPENDED"}`) require ADMIN; status changes also require CSRF. No passwords, hashes or object keys appear in responses. Self-suspension returns 409, missing users 404, invalid pagination 400. The existing per-request status filter rejects suspended accounts and invalidates their sessions on their next request. Reactivation permits a new login. Admin status does not grant private-file read access. The UI asks for confirmation before changing status. No public admin provisioning or role editing was added.
