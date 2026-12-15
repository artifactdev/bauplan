# Architecture

## Stack

- **TanStack Start** (React 19, Vite 8, SSR + server functions), TypeScript, Tailwind CSS v4, shadcn/ui, and `vite-plugin-pwa`.
- Runs locally as a Node server, directly or in Docker.
- App data, accounts, and settings are stored in **SQLite** (`node:sqlite`) under `DATA_DIR`; uploaded files are stored on the local filesystem under `UPLOADS_DIR`.
- Optional OIDC sign-in can contact an identity provider only when explicitly configured.

## Layers

```text
Pages (src/routes/_ws/*)              UI, forms (EntityDialog), filters
   │  useWorkspace / useMutations   (React Query, key ["ws"])
   ▼
Server functions (src/lib/*.functions.ts)
   data.functions.ts   getWorkspace, createRow, updateRow, deleteRow, uploadDocument
   auth.functions.ts   Setup, sign-in, users, OIDC, calendar subscription
   ocr.functions.ts    analyzeDocument
   │
   ▼
SQLite repository facade (src/server/repo.ts)
   ├─ database/migrations and file helpers
   ├─ workspace/project validation and push persistence
   └─ Paperless persistence
```

The workspace response includes the shared project list and rows for the selected project. Every non-project workspace row has a `project_id`; repository reads and mutations are scoped to that project, including validation of linked records. All approved members share access to all projects. The client remembers the selected project per account and keeps offline snapshots and queued changes project-scoped. Each project also stores its own link-preview preference; when enabled, screenshot requests for image-less idea links use thum.io and send the target URL to that provider. CalDAV has a project-specific path; the legacy `/api/caldav/` path remains bound to the existing (first) project.

The repository facade preserves the public repository API while delegating SQLite startup and file operations to `sqlite-db.ts` and `sqlite-files.ts`, and domain persistence to `paperless-repo.ts` and `push-repo.ts`. Shared project-reference checks live in `project-validation.ts` to keep domain modules independent of the facade. Client workspace reads, mutations, and offline synchronization are separated into `use-workspace.ts`, `use-workspace-mutations.ts`, and `use-offline-sync.ts`; `offline-workspace.ts` holds the shared cache merge and empty-state helpers.

The service worker precaches the generic app shell and versioned static assets only; it excludes `/api/*` and does not cache authenticated workspace responses or private files. `src/lib/offline-store.ts` stores account-keyed workspace snapshots, queued row changes, and upload blobs in IndexedDB. The offline identity marker is browser-profile local and is set only after a successful online session check. The `_ws` route can use that marker and cached snapshot while disconnected.

Queued row changes include the complete row seen before editing. The server applies each operation in a SQLite `BEGIN IMMEDIATE` transaction only if the current row still matches that base snapshot. `app_sync_operations` makes retries idempotent. A mismatch is retained as a conflict rather than overwritten; the user can discard it or explicitly rebase the local version. Uploads use a stable document ID so retries after a lost response do not create duplicate document rows. Sign-out clears the account's snapshot, changes, and queued files; pending work requires an explicit discard confirmation.

## Data model (`src/lib/schema.ts`)

The single source of truth for workspace tables and columns. Before the production server listens, a Nitro startup plugin opens SQLite and runs `src/server/migrations.ts`. Workspace tables are created and missing columns added from the shared schema; ordered private-schema/data migrations are tracked with SQLite `PRAGMA user_version`. Schema changes, backfills, and the version update commit in one `BEGIN IMMEDIATE` transaction. Migration 12 adds `project_id` to workspace tables, assigns existing rows to the existing project, and adds a first-project trigger to adopt unassigned starter rows when an installation has not created a project yet. Migration 13 adds a project-specific link-preview switch, off by default. Repository initialization uses the same migration gate for development and tests. A migration failure rolls back the transaction and prevents startup; databases with a newer version are rejected rather than downgraded. Released migration numbers are never edited, renumbered or deleted: when a feature is removed again, its migration stays as a no-op so installations that already recorded that version keep starting.

| Table       | Purpose                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------- |
| projects    | Projects (name, address, total budget, time period)                                             |
| trades      | Project-scoped trades with budget and color                                                     |
| cost_items  | Project-scoped cost items with planned amount                                                   |
| offers      | Quotes, including requests (status requested/received/accepted/rejected, contact, request date) |
| invoices    | Contractor invoices (contact, due date, paid)                                                   |
| expenses    | General expenses/receipts with status                                                           |
| documents   | Files with category, tags, links                                                                |
| tasks       | Tasks                                                                                           |
| events      | Calendar events (start/end, optional times)                                                     |
| ideas       | Collections                                                                                     |
| idea_images | Images attached to ideas (kept separate from documents)                                         |
| contacts    | Contractor/company contacts                                                                     |

Task prerequisites live in `tasks.dependencies` as validated JSON records
`{ source: "task" | "event", id, lag_days }`; event sources must be Work entries
in the same project. `src/lib/task-dependencies.ts` owns parsing, graph validation,
planned sequencing/readiness checks and typed reference cleanup. Task links must be
acyclic; Work events are leaf sources. `events.work_completed` is an explicit
boolean marker, independent of calendar dates. Missing legacy columns mean no
prerequisites and incomplete Work.

Deletion consent contains the affected task IDs and their dependency snapshots.
Repository deletion verifies this snapshot and removes incoming links in the same
transaction/savepoint as the source record. Offline deletion carries the same
consent and updates cached references; changed links become synchronization
conflicts requiring renewed confirmation. Restore validates the complete graph.
The CalDAV write path preserves Work metadata and rejects external deletion of
referenced Work, since calendar clients cannot confirm removal of task prerequisites.

### File storage

Uploaded files live below `UPLOADS_DIR` (default `DATA_DIR/uploads`) in readable folders, built by `src/lib/storage-paths.ts`:

```
documents/<Category>/<uuid>-<name>     documents (fallback folder "Sonstiges")
collections/<Collection>/<uuid>-<name> idea images (fallback folder "Allgemein")
```

Folder names are transliterated to safe ASCII (`Küche` → `Kueche`). `storage_path` is managed by the server only: client patches cannot change it. When a document's category, an idea's collection or an image's idea changes, `organizeUploads` in `src/server/uploads.ts` updates the row and moves the file (reverting on failure) and removes empty folders. It also runs at startup and after a restore, which moves files from older flat layouts. Migration 9 converts image documents that belong to exactly one idea and are not used anywhere else into `idea_images` rows. The Paperless file guard allows linked documents to change folder, but never their file name.

Authentication and app settings use the local `app_users`, `app_sessions`, and `app_settings` tables.

Portable backups are created and validated in `src/server/backup.ts` through admin/setup server functions in `src/lib/data.functions.ts`. A versioned ZIP contains SQLite table data and uploads; it intentionally omits active `app_sessions`. Restore validates archive paths, schema rows, file sizes, and SHA-256 hashes before replacing database rows in a transaction and swapping the upload directory. Setup restore is guarded by a transaction-level empty-user check to avoid racing initial admin creation.

Private appearance preferences live in `app_user_appearance`, keyed by authenticated user ID, with its DDL defined in `src/lib/schema.ts`. This table is deliberately outside the shared Workspace registry. Approved-user server functions in `data.functions.ts` read/write validated palette and mode values through the repository; account deletion removes the associated preferences. Existing accounts without a row use Current + System.

Private navigation preferences live in `app_user_navigation`, also outside Workspace, with DDL in `src/lib/schema.ts`. Approved-user server functions use only the authenticated account ID; the repository validates the complete ordered page list and hidden subset before storing JSON. Account deletion removes these preferences. User-scoped React Query data refreshes on sign-in, reload, and window focus. Settings edits remain local drafts until explicitly saved; failures retain the draft and leave the confirmed navigation unchanged. Desktop and mobile derive visible links from the same ordered list, with the first four on the mobile bar and the rest under More. Settings cannot be hidden. This is presentation customization, not access control.

Saved analysis views live in `app_user_analysis_views` (one JSON document per account, DDL in `src/lib/schema.ts`, migration 11), also outside Workspace. The repository validates them with `analysisViewsSchema` (unique ids, at most 20, valid default) before storing and falls back to an empty list if stored data is corrupt. They are part of backups (optional key `analysisViews`, so older backups still restore) and are removed with the account. The analysis itself runs client-side on the loaded Workspace and needs no extra data endpoint.

The root appearance provider applies semantic CSS tokens using `data-theme` and `.dark` on the document element, including dialogs and notifications. A small pre-paint script applies the validated `bauplan.appearance` browser cache to prevent a light-mode flash. This cache intentionally survives sign-out for login/setup; an approved account's preferences load before workspace content and override it. User-scoped React Query state refreshes on window focus and visibility changes, with in-flight saves protected against stale refreshes. Other devices do not receive live pushes: last successful write wins. System mode tracks the local OS without writing the resolved light/dark value back to the account.

Appearance controls stay enabled during persistence to preserve native radio keyboard focus. The provider serializes writes and coalesces intermediate choices, previews the newest selection immediately, and rolls back to the latest confirmed value on failure. Chart tokens are independent of theme accents to prevent duplicate series colors; the budget chart also uses patterns and labeled legends. Semantic status foreground/background tokens are opaque pairs rather than opacity-derived badge fills. Decorative borders and interactive boundaries have separate contrast roles. `theme-accessibility.test.ts` checks text (4.5:1), interactive/focus cues and chart/background contrast (3:1), and distinct chart tokens across all eight palette/mode combinations. These checks are regression guards, not a full WCAG certification.

OCR settings are private `app_settings` data, never included in the Workspace. Admin-only server functions in `data.functions.ts` manage the local engine and language models. `tesseract.js` recognizes images and locally rasterized scanned PDF pages; PDF.js extracts existing page text first. Language models are explicitly downloaded to `DATA_DIR/ocr-models` and reused offline. Legacy service URLs and credentials are ignored and removed when settings are saved. OCR text remains transient; the existing rule-based extractor handles business fields. See [local OCR](ocr.md).

`cleanRow()` only lets known columns through and normalizes numbers/booleans.

The optional Paperless connector uses personal encrypted API tokens outside the shared Workspace. Access goes through authenticated data server functions and repository methods. Administrators manage private per-user grants; members default to denied, administrators have implicit access, and pending users have none. APIs, worker claims and import commits check access. Revocation removes credentials and automation and pauses exports without deleting local documents or accepted task IDs. Grants are excluded from portable backups and cleared on restore. Documents retain local copies plus unique source links; explicit export jobs track Paperless consumption separately from upload acceptance. Opt-in personal tag-import rules use durable leases and five-minute server-side passes, with transactional source-ID and SHA-256 content deduplication. Rules are removed on disconnect/instance change and excluded from portable backups. Shared linkage state supports presence filters, while live search and verification use only the requesting member's credentials. See [Paperless integration](paperless.md).

## Routing

- `/setup` – initial setup, `/auth` – sign-in.
- `_ws` – layout without its own path (client-side); checks sign-in/setup and renders navigation. Pages: `/`, `/budget`, `/angebote`, `/ausgaben`, `/dokumente`, `/aufgaben`, `/kalender`, `/sammlungen`, `/kontakte`, `/kredit`, `/analyse`, `/einstellungen`. `/analyse` keeps its section and non-default filters in the URL search params and lazy-loads the chart code.
- Server routes: `/api/files/*` (SQLite files), `/api/oidc/*` (self-hosted OIDC), `/api/public/calendar/*` (iCal).
- `src/server.ts` dispatches `/api/caldav/*` and `/.well-known/caldav` before TanStack's handler,
  because CalDAV needs nonstandard HTTP methods (`PROPFIND`, `REPORT`). The protocol handler
  authenticates existing local credentials through `calendarAccess` in `data.functions.ts`, then
  uses the SQLite repository. Conditional calendar writes are atomic. `events.caldav_uid` and
  `events.caldav_data` preserve client UIDs and properties alongside the web app's editable fields.
  Derived tasks/quote deadlines use a separate read-only collection. See [calendar integration](calendar-feed.md).

## Key modules

| File                                   | Purpose                                                                                                                                                                                                   |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/calc.ts`                      | Budget calculations                                                                                                                                                                                       |
| `src/lib/credit-calc.ts`               | Credit repayment and affordability calculations, re-exported by `calc.ts`                                                                                                                                 |
| `src/lib/expense-list.ts`              | Pure expense filtering, sorting and totals used by the expenses page                                                                                                                                      |
| `src/lib/analysis.ts`                  | Analysis page: filter schema, expense/invoice ledger, aggregations (series, funnel, due buckets, plan vs. forecast, offers, tasks, timeline, data quality) and the saved-view schema; builds on `calc.ts` |
| `src/lib/analysis-export.ts`           | Excel-friendly CSV export                                                                                                                                                                                 |
| `src/lib/events.ts`                    | Multi-day events, validation, labels                                                                                                                                                                      |
| `src/lib/ics.ts`                       | iCal generation                                                                                                                                                                                           |
| `src/lib/ocr-parse.ts` / `scan-map.ts` | Rule-based recognition / form mapping                                                                                                                                                                     |
| `src/lib/ocr-structured.ts`            | TSE receipt QR, GiroCode, IBAN/VAT ID and e-invoice XML parsers                                                                                                                                           |
| `src/lib/ocr.ts` / `src/server/ocr/`   | OCR contracts, private settings, encryption, preflight, provider adapters                                                                                                                                 |
| `src/components/app/EntityDialog.tsx`  | Generic form (fields, scan, "+ New", optional date fields)                                                                                                                                                |
| `src/components/app/EntityField.tsx`   | Reusable field rendering used by the generic entity form                                                                                                                                                  |
| `src/components/app/diary/`            | Diary display and editor dialog components extracted from `DiaryPage.tsx`                                                                                                                                 |
| `src/components/app/InvoicesTable.tsx` | Invoice table with filters, totals, sorting                                                                                                                                                               |
| `src/hooks/use-workspace.ts`           | Workspace query and cache lifecycle                                                                                                                                                                       |
| `src/hooks/use-workspace-mutations.ts` | Workspace mutations and optimistic cache updates                                                                                                                                                          |
| `src/hooks/use-offline-sync.ts`        | Offline queue synchronization and conflict handling                                                                                                                                                       |
| `src/server/repo.ts`                   | Stable SQLite repository facade; domain operations live in focused `*-repo.ts` modules                                                                                                                    |
| `src/server/auth-core.ts`              | Core auth logic (hashing, OIDC decision)                                                                                                                                                                  |
| `src/i18n/index.ts`                    | Translation setup and language switching                                                                                                                                                                  |

## Internationalization (i18n)

- Uses i18next + react-i18next, initialized in `src/i18n/index.ts`.
- Translations are JSON files at `src/locales/<lang>/<namespace>.json` and are loaded automatically.
- Supported languages: German (default) and English.
- The language is selected during first-run setup and in Settings, and stored per browser in localStorage (key `bauplan.lang`); if nothing is stored, the browser language is used.
- Amounts remain in euros; number and date formats follow the selected language (`src/lib/format.ts`).
- To add a language, add a folder with the same JSON files and an entry in `LANGUAGES`.
