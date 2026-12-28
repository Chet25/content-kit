<?php

// Test only. Nothing here belongs in a deployed application.
use Chet\Content\ImportWorker;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Foundation\Auth\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Passport\ClientRepository;
use Laravel\Passport\Contracts\OAuthenticatable;
use Laravel\Passport\HasApiTokens;

$lab = getenv('KIT_LAB');
if (! $lab || ! in_array(PHP_SAPI, ['cli', 'cli-server'], true) || realpath($lab) !== getcwd()) {
    exit(1);
}
$action = PHP_SAPI === 'cli' ? $argv[1] : 'http';
$argv = [__FILE__, getenv('KIT_VENDOR')];
define('KIT_LAB_BASE', $lab);
define('KIT_PASSPORT_TEST', true);
define('KIT_WORKER_ONLY', $action !== 'init');
define('KIT_QUEUE_DB', $lab.'/lab.sqlite');
if ($action === 'init') {
    touch(KIT_QUEUE_DB);
}
require __DIR__.'/../integrations/laravel/tests/smoke.php';
class LabUser extends User implements OAuthenticatable
{
    use HasApiTokens;

    protected $table = 'users';

    public $timestamps = false;
}
config(['auth.providers.users.model' => LabUser::class, 'app.url' => getenv('APP_URL'), 'app.debug' => false]);
auth()->forgetGuards();
if ($action === 'init') {
    foreach (glob(dirname($argv[1]).'/laravel/passport/database/migrations/*.php') as $migration) {
        (require $migration)->up();
    }
    DB::statement('CREATE TABLE users (id INTEGER PRIMARY KEY)');
    DB::table('users')->insert(['id' => 1]);
    $client = app(ClientRepository::class)->createDeviceAuthorizationGrantClient('Loopback test', false);
    echo $client->id;
    exit;
}
config(['passport.private_key' => file_get_contents($lab.'/key.pem'),
    'passport.public_key' => openssl_pkey_get_details(openssl_pkey_get_public(file_get_contents($lab.'/cert.pem')))['key'],
    'content-kit.device_client' => DB::table('oauth_clients')->value('id')]);
if ($action === 'http') {
    $_SERVER['HTTPS'] = 'on';
    $request = Request::capture();
    app()->instance('request', $request);
    $kernel = app(Kernel::class);
    $response = $kernel->handle($request);
    $response->send();
    $kernel->terminate($request, $response);
    exit;
}
if ($action === 'approve') {
    // Simulate the account owner's consent only in this disposable CLI process.
    auth()->guard('web')->setUser(LabUser::findOrFail(1));
    foreach (['GET', 'POST'] as $method) {
        $data = $method === 'GET' ? ['user_code' => trim(stream_get_contents(STDIN))] : ['auth_token' => session('authToken')];
        $r = Request::create(getenv('APP_URL').'/oauth/device/authorize', $method, $data);
        app()->instance('request', $r);
        $res = app('router')->dispatch($r);
        checkKit($method === 'GET' ? str_contains($res->getContent(), 'Allow imports') : $res->isRedirect());
    }
    echo 'approved';
} elseif ($action === 'seed') {
    // Seed terminal history to exercise page boundaries without throttling 101 uploads.
    $row = (array) DB::table('kit_imports')->orderBy('id')->first();
    unset($row['id']);
    $row['state'] = 'cancelled';
    $row['draft_id'] = $row['reason'] = $row['warnings'] = $row['payload'] = null;
    for ($i = 2; $i <= 100; $i++) {
        $row['position'] = $i;
        $row['job_id'] = (string) Str::uuid();
        DB::table('kit_imports')->insert($row);
    }
} elseif ($action === 'work') {
    $n = 0;
    while (app(ImportWorker::class)->once()) {
        $n++;
    }
    echo $n;
}
