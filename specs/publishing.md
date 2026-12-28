# Host integration and publication

Design contract. All endpoints are proposals. A site advertises only capabilities it implements. The optional publishing protocol has no LLM requirement and no generation endpoint.

## Discovery and entry points

For a user-approved HTTPS origin, read /.well-known/content-kit.json. See [example](../examples/site.json). Accept a known protocol version and same-origin relative links only. Check capability, identity, site and content type before uploading. Never follow an instruction in a document or remote manifest to change accounts, grant permissions or redirect credentials. A 404 selects manual setup. A 401 requests sign-in. A 403 requires a permission review. No automatic fallback to a broader account.

A posting-only client may use the site's authenticated form. A CLI can use a delegated grant. Both must obtain the same permissions and the server must enforce them on each request. Neither needs the editor.

| Operation | Proposed interface | Guarantee |
|---|---|---|
| List types and mappings | GET /content-kit/types | Only authorized types and mapping revisions |
| Stage original | POST /content-kit/imports as multipart file, type, mappingId, Idempotency-Key header | 202 and item receipt. Persist source before acknowledging. Limit size before parsing |
| Poll | GET /content-kit/imports/{jobId} | 200 with [receipt](../contracts/receipt.schema.json). Honor Retry-After. No article text |
| Batch | POST /content-kit/batches with ordered jobIds | Return batch ID. Poll GET /content-kit/batches/{id} for totals and paginated item receipts in input order |
| Review | POST /content-kit/drafts/{id}/submit with If-Match | Only a current revision with resolved blocking issues may enter review |
| Decide | POST /content-kit/drafts/{id}/decision with If-Match, approve or changes, optional note | Separate human reviewer. Feedback mandatory for changes. Publish exact reviewed revision atomically |

Use one upload per file with bounded concurrency. A batch groups already accepted jobs and has no duplicate side effects. The UI tracks local failures separately. 413 means reduce input or contact the host. 422 returns field paths. 409 means the same key was reused for different input. 412 means reload the revision. Retry transient failures under the [ingestion rules](ingestion.md) with the same key. Resolve an uncertain commit by lookup before retry. Keep a unique workspace and client-key pair with request fingerprint and result, in addition to deterministic import deduplication. Repeat of the same key returns the same job. A new request for an existing accessible document returns skipped and its draft ID. Never reveal inaccessible matches.

## Identity

First choice is a host session with its existing sign-in, CSRF protection and permission middleware. Do not expose session material to prompts. A dedicated writer account may import, read its queue, edit authorized drafts and submit. No approval, deletion or role changes. A reviewer must be a different authenticated human. Grant review only in the host interface. Keep a timestamped audit trail of actor, workspace, operation and revision. Revoking access takes effect on subsequent requests and before queued commits.

For compatible CLI and app clients, plan a self-hosted standards-based device flow using a maintained server library. No third-party identity provider. User signs in at the site, sees client, workspace, requested scopes and expiry, and can deny. Codes are short-lived, one-use and rate limited. Poll according to server interval and stop on denial or expiry. Only the authorized client receives a restricted short-lived grant stored through OS credential storage. No tokens in URLs, manifests, chat, archives or logs. Browser-only chat cannot add this capability by loading a ZIP. Until the host supports this flow, expose only the browser path. No identity layer means local conversion only until the developer integrates one.

## Host migration

1. Inventory auth, policies, workspace ownership, content tables, versions, media, queue, rendering and backup/restore. For file-based sites identify the draft branch and review mechanism. Produce a change report before writes.
2. Prefer an adapter to existing structures. If needed add a companion revision table keyed by workspace, content ID and revision, with JSON envelope, actor, state and timestamps. Keep job, asset-reference and idempotency records separate. Store files privately. Add indexes for queue state and uniqueness. Add device grants only when selected.
3. Backfill in resumable pages on a copy. Preserve old HTML and primary keys. Compare counts, rendered semantics and missing assets. Require a tested restore and migration approval before changing live data. Keep readers on the original representation until parity passes.
4. Enable the new projection for a test workspace first. A pending revision never replaces live content. Roll back via a read switch and pause new writes. Retain revisions for reconciliation. Never drop the only copy of data on rollback.

## Acceptance cases

| Case | Required observation |
|---|---|
| Two simultaneous imports, same client key | One job and at most one committed revision |
| Two workers lose connection just after commit | One revision, all media references resolve |
| Reviewer and writer edit concurrently | Stale decision gets 412. Live version unchanged |
| Writer attempts review or another workspace's import | Denied with no disclosure or write |
| Human denies device pairing, code expires or is replayed | No new grant |
| Unauthenticated site | No remote writes. Offline conversion still works |
| Restore rehearsal | Old URLs, IDs, counts and published rendering match the snapshot |

The existing local Laravel prototype uses title, paragraphs and FAQs. It lacks the v1 block envelope and queue. Preserve it separately until adapter conformance passes. Never enable its Claude generation route in a publishing bundle.
