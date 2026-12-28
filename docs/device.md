# Self-hosted device sign-in

Optional for desktop and CLI publishers. Browser sessions and local conversion work without Passport. This uses Laravel Passport on the same site as the content database. No external identity provider or model subscription is needed.

## Site operator

Use a disposable host first. Follow [Laravel Passport setup](https://laravel.com/docs/13.x/passport) for your release. The test used Laravel 13.49, Passport 13.14 and PHP 8.4. Use normal session login and the Passport api guard pointing to the same user provider. Review migrations, access lifetime and revocation. Keep the device grant enabled.

The preview supplies the Passport device views for a dedicated site. Enabling it affects **all Passport device approvals in the host**. Other device clients cannot be approved through these views. Merge the views and scopes manually before enabling on a shared installation. Reserve content:import for this client, set a short site-appropriate grant lifetime and verify the final scopes after all providers have booted. Configure revocation of grants and associated refresh tokens. The CLI does not use refresh tokens.

After confirming that the session queue works, create a public device client on the host with

    php artisan passport:client --device --public

Set CONTENT_KIT_DEVICE_CLIENT to its public ID and CONTENT_KIT_DEVICE=true on the host. Rebuild configuration and route caches and restart workers. Permission requires the configured client, content:import scope, a current writer and valid grant. Use HTTPS and the default /oauth path. Verify generated URLs behind any reverse proxy. Only the site operator supplies the trusted origin and public client ID.

This enables POST /content-kit/device/imports and GET for individual imports and batch status under the same device prefix. No device route approves, deletes, publishes or cancels. Disabling CONTENT_KIT_DEVICE and rebuilding caches removes these routes. Revoke outstanding authorizations through Passport independently.

## Publisher

Extract paired-cli.zip. Use Python 3.10+ and substitute your host and public client ID.

    python kit/device.py https://cms.example.org CLIENT_ID article.docx follow-up.docx
    python kit/device.py https://cms.example.org CLIENT_ID --batch BATCH_UUID
    python kit/device.py https://cms.example.org CLIENT_ID article.docx follow-up.docx --batch BATCH_UUID

Visit the exact site printed in your terminal, sign in yourself, compare the displayed code, client and requested permission, then approve only if everything matches. Every fresh process pairs again. No API key, saved login or environment file is needed on the publisher machine. Never share codes or credentials with an agent.

Keep the batch ID. Standard output contains JSON receipts. Pairing instructions go to standard error. The first command queues work, the second reads a snapshot, and the third repeats an interrupted upload. Reuse the same filenames, input order and contents. An expired or revoked grant stops pending items at processing time. Use a new batch for terminal failures after resolving the cause. Keep batches within the grant lifetime. Files go to the selected site only. Redirects are refused. Use individual ZIPs if the site does not advertise DOCX.

A replay returns existing receipts for matching positions. It cannot replace a job's original grant or restart a cancelled or failed job. The CLI emits those receipts and exits with status 1 after the upload loop if it encountered either terminal state. Review the affected positions before submitting them in a new batch. A successful queue request still requires a later status check. Query mode reports states as data, including failures.

Queries read 100 receipts per page and pause for 61 seconds after 55 pages when more remain. Other activity may share the site's limit. If the batch changes size or a page is incomplete, discard partial query output and query again after uploads finish. States can change between pages while processing continues.

## Verification

The isolated PHP harness exercises Passport with synthetic identities, in-memory SQLite and temporary signing material. It checks denial, approval, missing credentials, wrong client, upload, receipt read, revocation and revoked pending work. The source checkout includes a local HTTPS rehearsal. With Python 3.10+, OpenSSL on PATH, PHP with SQLite, and a disposable Composer installation of Laravel and Passport, run from the source root

    python checks/https_device.py /path/to/vendor/autoload.php

The harness creates a temporary certificate and database, binds only to loopback and simulates consent with a synthetic user. Two identical DOCX uploads exercise the real client and worker. Another 99 seeded receipts exercise pagination and cancellation. This test uses a local TLS relay and the PHP development server. It does not exercise a real browser login or production hosting. Verify login, proxy, session protection, expiry and revocation before rollout.
