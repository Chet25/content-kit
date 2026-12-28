<?php

use Chet\Content\Bundle;
use Chet\Content\ContentProvider;
use Illuminate\Auth\GenericUser;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Application;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\ViewErrorBag;
use Laravel\Passport\PassportServiceProvider;

$loader = require $argv[1] ?? __DIR__.'/../vendor/autoload.php';
$loader->addPsr4('Chet\\Content\\', __DIR__.'/../src');
$base = defined('KIT_LAB_BASE') ? KIT_LAB_BASE : sys_get_temp_dir().'/content-kit-'.bin2hex(random_bytes(6));
if (! is_dir($base.'/bootstrap/cache')) {
    mkdir($base.'/bootstrap/cache', 0777, true);
}
file_put_contents($base.'/composer.json', '{}');
$app = Application::configure(basePath: $base)->withMiddleware()->withExceptions()->create();
$app->make(Kernel::class)->bootstrap();
app()->instance('env', 'testing');
config(['app.key' => str_repeat('x', 32), 'app.debug' => true,
    'database.default' => 'sqlite', 'database.connections.sqlite.database' => defined('KIT_QUEUE_DB') ? KIT_QUEUE_DB : ':memory:', 'database.connections.sqlite.busy_timeout' => 10000,
    'view.compiled' => $base, 'session.driver' => 'array', 'cache.default' => 'array',
    'content-kit.middleware' => ['web', 'auth']]);
$app->make(Illuminate\Contracts\Http\Kernel::class);
if (defined('KIT_PASSPORT_TEST')) {
    $app->register(PassportServiceProvider::class);
    config(['content-kit.device' => true, 'auth.guards.api' => ['driver' => 'passport', 'provider' => 'users']]);
}
$app->register(ContentProvider::class);
if (! defined('KIT_WORKER_ONLY') || ! KIT_WORKER_ONLY) {
    foreach (glob(__DIR__.'/../migrations/*.php') as $migration) {
        (require $migration)->up();
    }
}
Gate::define('content-write', fn ($user) => $user->id === 1);
Gate::define('content-review', fn ($user) => $user->id !== 3);
Gate::define('content-read', fn ($user) => $user->id !== 3);
function callKit($path, $status = 200, $data = null, $file = null, $user = 1)
{
    auth()->setUser(new GenericUser(['id' => $user]));
    $r = Request::create('/content-kit/'.$path, $data === null ? 'GET' : 'POST', $data ?? [], [], $file ? ['document' => $file] : [], ['HTTP_ACCEPT' => 'application/json']);
    app()->instance('request', $r);
    view()->share('errors', new ViewErrorBag);
    $res = app('router')->dispatch($r);
    if ($res->getStatusCode() !== $status) {
        throw new Exception($path.' '.$res->getStatusCode().' '.substr($res->getContent(), 0, 1200));
    }

    return json_decode($res->getContent(), true) ?? $res->getContent();
}
function checkKit($result)
{
    if (! $result) {
        throw new Exception('Unexpected result at line '.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS, 1)[0]['line']);
    }
}
function sample($name)
{
    global $argv;
    $path = ['178e' => 'image-inline', 'ab66' => 'runs-basic', '8637' => 'table-merged'][$name];
    $digest = json_decode(file_get_contents(__DIR__.'/../../../fixtures/checksums.json'), true)[$path.'.docx'];
    $file = $argv[2].'/'.$digest.'.zip';

    return new UploadedFile($file, 'article.zip', null, null, true);
}
if (defined('KIT_LAB_BASE') || (defined('KIT_WORKER_ONLY') && KIT_WORKER_ONLY)) {
    return;
}
checkKit(str_contains(callKit('desk'), 'Upload draft'));
callKit('desk', 403, null, null, 3);
callKit('drafts', 403, [], sample('178e'), 2);
callKit('drafts', 422, [], UploadedFile::fake()->createWithContent('bad.zip', 'no'));
$draft = callKit('drafts', 201, [], sample('178e'));
$url = 'articles/'.$draft['article'];
checkKit(! isset($draft['content']));
checkKit(callKit('drafts', 200, [], sample('178e'))['id'] === $draft['id']);
callKit($url, 404);
callKit('drafts/1/bundle', 403, null, null, 3);
checkKit(str_starts_with(callKit('drafts/1/bundle'), 'PK'));
callKit('drafts/1/submit', 200, []);
callKit('drafts/1/review', 403, ['decision' => 'approve']);
callKit('drafts/1/review', 200, ['decision' => 'approve'], null, 2);
$published = callKit($url);
checkKit(! isset($published['content']['meta']) && count($published['content']['assets']) === 1);
checkKit(str_starts_with(callKit($url.'/media/'.$published['content']['assets'][0]['id']), chr(137).'PNG'));
callKit('drafts', 201, ['base_id' => 1], sample('ab66'));
callKit('drafts', 409, ['base_id' => 1], sample('8637'));
callKit('drafts/2/submit', 200, []);
checkKit(str_contains(callKit('desk', 200, null, null, 2), 'Approve'));
callKit('drafts/2/review', 200, ['decision' => 'changes', 'feedback' => 'Edit'], null, 2);
checkKit(callKit($url)['version'] === 1);
callKit('drafts', 201, ['base_id' => 2], sample('8637'));
callKit('drafts/3/submit', 200, []);
callKit('drafts/3/review', 200, ['decision' => 'approve'], null, 2);
checkKit(callKit($url)['version'] === 3);
callKit($url.'/media/'.$published['content']['assets'][0]['id'], 404);
if (isset($argv[3])) {
    $browser = new UploadedFile($argv[3], 'browser.zip', null, null, true);
    callKit('drafts', 201, [], $browser);
    if (getenv('KIT_EXPECT_TOOLS')) {
        $clean = Bundle::read($argv[3]);
        checkKit($clean['blocks'][0]['data']['alignment'] === 'center');
        checkKit($clean['blocks'][1]['data']['code'] === "<demo>\n  exact");
        checkKit($clean['blocks'][2]['data']['items'][0]['checked'] === true);
        checkKit($clean['assets'][0]['alt'] === 'Pixel' && ! isset($clean['meta']));
    }
}
echo "Laravel bundle and review checks passed\n";
