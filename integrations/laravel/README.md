# Laravel review adapter · 0.2 preview

For a single trusted editorial team on a test installation. Requires PHP 8.3+, ZIP, fileinfo, Laravel 12 or 13, session login, database and a backup. The smoke harness uses SQLite. The previous experimental package shares namespace and routes. Do not install both.

## Integration

Copy this entire directory to packages/content-kit in the host application. From that application run

    composer config repositories.content-kit path packages/content-kit
    composer require "chet25/content-kit-laravel:@dev"
    php artisan route:list --path=content-kit
    php artisan migrate --pretend

Inspect the migration before applying it. It adds kit_versions with the full private ZIP encoded in base64, sanitized block projection, hash, review state and actor IDs. Existing articles and login tables remain unchanged. For an isolated test database with no other pending migrations, run php artisan migrate. Verify request and upload limits in your web server and PHP.

In the host AppServiceProvider import Illuminate\Support\Facades\Gate and define the following gates in boot(). Replace the example IDs with your own role checks. Assign each reviewer a dedicated human account.

    Gate::define('content-read', fn ($u) => in_array((string) $u->getAuthIdentifier(), ['10', '20'], true));
    Gate::define('content-write', fn ($u) => (string) $u->getAuthIdentifier() === '10');
    Gate::define('content-review', fn ($u) => (string) $u->getAuthIdentifier() === '20');

Readers can download all private drafts. Writers can submit any draft and revise any current article. Authenticated site users can read the approved projection and its referenced images. Do not use this model for tenants who must not share access.

## Exercise a complete review

1. Open desk.html locally. Import a simple DOCX and choose Save bundle. The browser and Python tools both create stored ZIPs. Keep the original DOCX separately. Never upload an outer batch or a recompressed archive.
2. Sign in as writer. Open /content-kit/desk and upload a single ZIP under 4 MiB. Copy the JSON receipt and reopen the desk. Repeating identical bytes for that writer and base ID returns the existing receipt. A different writer or a recompressed file is a different request.
3. Submit the selected draft. Sign in separately as reviewer. Download the bundle, open in Document desk and compare with the original, including warnings and metadata. Approve or request changes. Revision uploads use the latest numeric ID even when the last review requested changes.
4. Fetch /content-kit/articles/{articleUUID} as an authenticated user. Expect 404 before first approval. Approval changes this projection only. Connecting it to public pages requires a site adapter. Render as escaped text. The media URLs require the same authenticated session.

## Limits

A second migration creates kit_imports. Use [queue instructions](../../docs/queue.md) for worker setup, Word conversion and restart behaviour. Read [optional device integration](../../docs/device.md) before enabling Passport. GET /.well-known/content-kit.json is public and contains configuration capabilities only. Publication still requires a separate reviewer. The projection supports paragraphs, headings, lists, tables, PNG/JPEG/GIF/WebP images, dividers, quotes, literal code and flat checklists. Unsupported custom or opaque blocks return 422. Private originals and media bytes can contain sensitive data. The upload gate does not remove EXIF or guarantee files are safe. Use only trusted internal uploads. Concurrent duplicate handling and database portability require further tests. No production rollout has been performed.

From a source checkout generate the fixture ZIPs using python kit/import_docx.py fixtures --out articles. Run php integrations/laravel/tests/smoke.php /path/to/host/vendor/autoload.php articles. Optionally pass an additional individual ZIP as the third argument. This harness simulates users and does not exercise real session login or production CSRF.

For queue integration use tests/queue.php and tests/concurrent.php with the same arguments as smoke.php, omitting the optional third ZIP. The optional tests/device.php requires a host autoloader with Passport 13 installed. The test user records, signing material and authorization state are disposable. Set KIT_TEST_HTML to a private temporary path before queue.php and run node checks/queue.cjs from the source root to simulate browser polling and cancellation against a mocked transport.

To uninstall, pause writes, export every revision and restore the previous reader. Back up kit_versions before any migration rollback. Both migration down methods drop their respective tables. Stop workers and back up kit_imports and kit_versions first. Only roll it back on a disposable test database after verifying the migration batch. Remove the host gates, package and Composer path repository. Do not roll back unrelated migrations.
