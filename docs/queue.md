# Batch imports on Laravel

## Publisher

Sign into the writer account, open /content-kit/desk and choose **Queue imports**. Select individual article ZIPs or, when the site offers Word conversion, original DOCX files. Extract the outer batch ZIP first. Start with one sample. Keep originals and bookmark the batch page.

The browser sends one file at a time. Pausing stops further uploads while accepted files continue processing. Reopening the bookmark restores the report. To resume uploading, select the same files in exactly the same order and use the same ID. Accepted positions return previous receipts. A conflict stops the upload. Use a new batch if the set changes.

Cancel pending stops queued or parsing items already submitted. Created drafts survive. Do not submit more items to a cancelled batch. A file that never reached the server is absent from its report. Always reconcile the original file count with reported positions.

Review warnings, download each flagged bundle and compare to the original using the local desk. Submit only authorized drafts for separate human review. A duplicate may reference a revision that was already approved or archived.

## Site operator

The kit_imports migration adds a private staging table alongside kit_versions. One shared editorial team per installation. Batch ownership is enforced per authenticated user. Use a web user provider that can resolve writer IDs from a CLI worker. Gate checks must work independently of browser requests. Use the same primary database for both tables. Verify backup, restore and retention before deployment.

For optional Word support keep kit/ together outside the web root. Set CONTENT_KIT_CONVERTER to the absolute path to kit/import_docx.py and CONTENT_KIT_PYTHON to the full path to Python 3.10+. The worker runs its sibling host_worker.py with a 60-second timeout. Individual ZIPs need no Python.

Start a bounded drain with php artisan content-kit:work --limit=100. Configure the host scheduler or supervisor to invoke repeatedly. For example, in a Laravel schedule:

    Schedule::command('content-kit:work --limit=100')->everyMinute()->withoutOverlapping()

Run the normal Laravel scheduler. Ensure workers share the same database, auth provider, paths and configuration. A drain exits when no jobs are due. Subsequent invocations recover expired claims and delayed retries. No daemon runs automatically.

## Protocol

GET /.well-known/content-kit.json advertises formats and relative links. POST /content-kit/imports accepts multipart document, batch (UUID) and position (zero-based 0 to 9999). Replays with the same writer, batch and position must match the filename and source digest. Responses are 202 receipts. GET /content-kit/imports/{jobId} returns one receipt. GET /content-kit/batches/{batch}?page=1 returns counts, positions and items ordered by position, 100 per page. POST /content-kit/batches/{batch}/cancel uses the browser session and CSRF. CLI clients have separate routes. See device.md.

| State or reason | Action |
|---|---|
| queued | Check the scheduler and retry eligibility |
| parsing | A replacement worker can reclaim work after the 150-second lease expires |
| succeeded | Check draft ID and warnings |
| skipped | Identical bundle already recorded for this writer. Use the recorded draft ID |
| ACCESS_REVOKED | Restore access or pair again, then start a new batch |
| INVALID_BUNDLE | Check ZIP type, unsupported blocks, image formats and file size |
| WORKER_ERROR | Check server settings. Transient retries become eligible after 2, 8 and 32 seconds |
| cancelled or terminal failure | Requeue only affected items under a new batch ID |

The commit transaction checks the lease, writer permission and optional grant before insert. Terminal items clear staging bytes. Committed bundles remain private. Metadata including filenames and digests stays in the database. Configure retention and monitor disk space. Base64 storage adds overhead and abrupt kills may leave temporary files. Limit trusted input and total queue depth. Multi-tenant isolation, scheduled cleanup, production-scale concurrency and non-SQLite database tests remain pending.
