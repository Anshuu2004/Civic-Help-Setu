# Draft sync revision contract

POST `/api/civic-draft-sync` now requires a nonnegative integer `baseRevision` and an idempotency key (up to 128 characters). Use zero only for initial creation. Keep the returned server revision separately from editable payload fields; `payload.revision` is not a write precondition.

On HTTP 409, retrieve the current draft through the existing authenticated list endpoint. Its `_conflict` contains a conflict ID, server/client revisions and the payload snapshots. Send `baseRevision`, `conflictId`, strategy and a fresh idempotency key to `/resolve`. KEEP_LOCAL/KEEP_REMOTE use the server-held conflict snapshots; MANUAL_MERGE additionally requires a screened object payload. A newer write/conflict invalidates the resolution precondition. Never automatically retry with an advanced base revision.

`createCivicDraftSyncClient` is an injectable transport for these preconditions; supply the existing session token callback. It surfaces 409 instead of silently overwriting. The pre-existing local-only citizen draft engine remains a separate storage path.

Successful write/resolve receipts are bounded in memory and replay the original response without applying the mutation twice. Reusing a key for different input returns 409. This retains the existing single-instance, in-memory store limitation: it does not claim durability or distributed compare-and-swap across serverless instances. A future durable store must implement the same preconditions transactionally.

Offline checks: `npx vitest run tests/civic-draft-handler.test.js tests/civic-draft-revisions.test.js tests/civic-draft-sync.test.js src/services/civicDraftSyncExtension.test.js`. Auth is stubbed in handler tests; no Clerk key is required.
