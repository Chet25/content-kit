<?php

// Only a disposable Laravel app with synthetic accounts, a fresh key and in-memory SQLite.
define('KIT_PASSPORT_TEST', true);
require __DIR__.'/smoke.php';

use Chet\Content\ImportWorker;
use Illuminate\Foundation\Auth\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Passport\ClientRepository;
use Laravel\Passport\Contracts\OAuthenticatable;
use Laravel\Passport\HasApiTokens;

class KitUser extends User implements OAuthenticatable
{
    use HasApiTokens;

    protected $table = 'users';

    public $timestamps = false;
}
checkKit(app('router')->getRoutes()->match(Request::create('/content-kit/device/imports', 'POST'))->uri() === 'content-kit/device/imports');
config(['auth.guards.api' => ['driver' => 'passport', 'provider' => 'users'], 'auth.providers.users.model' => KitUser::class]);
auth()->forgetGuards();
$vendor = dirname($argv[1]);
foreach (glob($vendor.'/laravel/passport/database/migrations/*.php') as $migration) {
    (require $migration)->up();
}
DB::statement('CREATE TABLE users (id INTEGER PRIMARY KEY)');
DB::table('users')->insert(['id' => 1]);
$key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
openssl_pkey_export($key, $private);
config(['passport.private_key' => $private, 'passport.public_key' => openssl_pkey_get_details($key)['key']]);
unset($private,$key);
$client = app(ClientRepository::class)->createDeviceAuthorizationGrantClient('Test desktop', false);
config(['content-kit.device_client' => $client->id]);
function dispatchKit($url, $method = 'GET', $data = [], $headers = [], $files = [])
{
    $r = Request::create($url, $method, $data, [], $files, ['HTTP_ACCEPT' => 'application/json'] + $headers);
    app()->instance('request', $r);
    auth()->shouldUse('web');
    auth()->guard('web')->setUser(KitUser::findOrFail(1));
    if (str_starts_with($url, '/content-kit/device')) {
        auth()->guard('api')->forgetUser();
    }

    return app('router')->dispatch($r);
}
function pairRequest()
{
    global $client;
    $res = dispatchKit('/oauth/device/code', 'POST', ['client_id' => $client->id, 'scope' => 'content:import']);
    checkKit($res->getStatusCode() === 200);
    $pair = json_decode($res->getContent(), true);
    checkKit(parse_url($pair['verification_uri'], PHP_URL_PATH) === '/oauth/device');
    $view = dispatchKit('/oauth/device/authorize?'.http_build_query(['user_code' => $pair['user_code']]));
    checkKit(str_contains($view->getContent(), 'Test desktop') && str_contains($view->getContent(), 'Allow imports'));

    return $pair;
}
function pollKit($pair)
{
    global $client;

    return dispatchKit('/oauth/token', 'POST', ['client_id' => $client->id, 'grant_type' => 'urn:ietf:params:oauth:grant-type:device_code', 'device_code' => $pair['device_code']]);
}
checkKit(str_contains(dispatchKit('/oauth/device')->getContent(), 'user_code'));
$pair = pairRequest();
checkKit(dispatchKit('/oauth/device/authorize', 'DELETE', ['auth_token' => session('authToken')])->isRedirect());
checkKit(pollKit($pair)->getStatusCode() >= 400);
$pair = pairRequest();
checkKit(dispatchKit('/oauth/device/authorize', 'POST', ['auth_token' => session('authToken')])->isRedirect());
$res = pollKit($pair);
checkKit($res->getStatusCode() === 200);
$authorization = ['HTTP_AUTHORIZATION' => 'Bearer '.json_decode($res->getContent(), true)['access_token']];
$url = '/content-kit/device/imports';
$upload = ['batch' => (string) Str::uuid(), 'position' => 0];
checkKit(dispatchKit($url, 'POST', $upload, [], ['document' => sample('178e')])->getStatusCode() === 401);
$res = dispatchKit($url, 'POST', $upload, $authorization, ['document' => sample('178e')]);
checkKit($res->getStatusCode() === 202);
$id = json_decode($res->getContent(), true)['jobId'];
checkKit(dispatchKit($url.'/'.$id, 'GET', [], $authorization)->getStatusCode() === 200);
config(['content-kit.device_client' => 'different']);
checkKit(dispatchKit($url.'/'.$id, 'GET', [], $authorization)->getStatusCode() === 403);
config(['content-kit.device_client' => $client->id]);
$activeJob = DB::table('kit_imports')->where('job_id', $id)->first();
checkKit(! empty($activeJob->grant_ref));
checkKit(app(ImportWorker::class)->once());

checkKit(DB::table('kit_imports')->where('job_id', $id)->value('state') === 'skipped');
$upload['position'] = 1;
$res = dispatchKit($url, 'POST', $upload, $authorization, ['document' => sample('ab66')]);
checkKit($res->getStatusCode() === 202);
$id = json_decode($res->getContent(), true)['jobId'];
DB::table('oauth_access_tokens')->update(['revoked' => true]);
checkKit(dispatchKit($url.'/'.$id, 'GET', [], $authorization)->getStatusCode() === 401);
$count = DB::table('kit_versions')->count();
checkKit(app(ImportWorker::class)->once());
checkKit(DB::table('kit_imports')->where('job_id',$id)->value('reason') === 'ACCESS_REVOKED');
checkKit(DB::table('kit_versions')->count() === $count);
echo "Device flow passed\n";
