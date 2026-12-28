<?php

use Chet\Content\ImportWorker;
use Illuminate\Auth\GenericUser;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;

require __DIR__.'/smoke.php';
Gate::define('content-write', fn ($u) => in_array((string) $u->id, ['1', '4'], true));
config(['content-kit.resolve_user' => fn ($id) => new GenericUser(['id' => (int) $id]),
    'content-kit.converter' => realpath(__DIR__.'/../../../kit/import_docx.py'),
    'content-kit.python' => getenv('KIT_PYTHON') ?: 'python']);
$batch = (string) Str::uuid();
function enqueue($position, $file, $status = 202, $who = 1)
{
    global $batch;

    return callKit('imports', $status, ['batch' => $batch, 'position' => $position], $file, $who);
}
function word($name)
{
    return new UploadedFile(__DIR__.'/../../../fixtures/'.$name.'.docx', $name.'.docx', null, null, true);
}
function report()
{
    global $batch;

    return callKit('batches/'.$batch);
}
checkKit(str_contains(callKit('desk'), 'Queue imports'));
checkKit(str_contains(callKit('import'), 'Resume batch'));
callKit('import', 403, null, null, 2);
checkKit(str_contains(callKit('import'), 'DOCX'));
if (getenv('KIT_TEST_HTML')) {
    file_put_contents(getenv('KIT_TEST_HTML'), callKit('import'));
}
enqueue(0, word('runs-basic'), 403, 2);
$discovery = app('router')->dispatch(Request::create('/.well-known/content-kit.json'))->getData(true);
checkKit($discovery['protocol'] === '1.0' && $discovery['auth'] === ['session'] && in_array('docx', $discovery['formats'], true));
$first = enqueue(0, word('runs-basic'));
checkKit($first['state'] === 'queued');
checkKit(enqueue(0, word('runs-basic'))['jobId'] === $first['jobId']);
enqueue(0, word('table-merged'), 409);
callKit('imports/'.$first['jobId'], 404, null, null, 4);
callKit('batches/'.$batch, 404, null, null, 4);
enqueue(2, word('runs-basic'));
enqueue(3, sample('178e'));
enqueue(1, UploadedFile::fake()->createWithContent('bad.docx', 'not a Word file'));
checkKit(report()['counts']['queued'] === 4);
$before = DB::table('kit_versions')->count();
$worker = app(ImportWorker::class);
for ($i = 0; $i < 4; $i++) {
    checkKit($worker->once());
}
checkKit(! $worker->once());
$rows = report()['items'];
checkKit(array_column($rows, 'state') === ['succeeded', 'failed', 'skipped', 'skipped']);
checkKit($rows[0]['draftId'] === $rows[2]['draftId'] && $rows[1]['reason'] === 'NOT_DOCX');
checkKit(DB::table('kit_versions')->count() === $before + 1);
checkKit(DB::table('kit_imports')->whereNotNull('payload')->count() === 0);
checkKit(callKit('imports/'.$first['jobId'])['state'] === 'succeeded');
$stalled = enqueue(4, word('list-styles'));
DB::table('kit_imports')->where('job_id', $stalled['jobId'])->update(['state' => 'parsing', 'available_at' => now()->subMinute(), 'attempts' => 1]);
checkKit($worker->once());
checkKit(callKit('imports/'.$stalled['jobId'])['state'] === 'succeeded');
$denied = enqueue(5, word('3000-words'));
config(['content-kit.resolve_user' => fn ($id) => null]);
checkKit($worker->once());
checkKit(callKit('imports/'.$denied['jobId'])['reason'] === 'ACCESS_REVOKED');
$stop = enqueue(6, word('table-merged'));
callKit('batches/'.$batch.'/cancel', 404, [], null, 4);
callKit('batches/'.$batch.'/cancel', 200, []);
checkKit(callKit('imports/'.$stop['jobId'])['state'] === 'cancelled');
checkKit(report()['counts']['succeeded'] === 2);
checkKit(! $worker->once());
config(['content-kit.resolve_user' => fn ($id) => new GenericUser(['id' => (int) $id])]);
$retry = enqueue(7, word('3000-words'));
$script = config('content-kit.converter');
config(['content-kit.converter' => 'missing-worker']);
checkKit($worker->once());
checkKit(callKit('imports/'.$retry['jobId'])['state'] === 'queued');
checkKit(! $worker->once());
config(['content-kit.converter' => $script]);
DB::table('kit_imports')->where('job_id', $retry['jobId'])->update(['available_at' => now()->subMinute()]);
checkKit(Artisan::call('content-kit:work', ['--limit' => 1]) === 0);
checkKit(callKit('imports/'.$retry['jobId'])['state'] === 'succeeded');
checkKit(collect(report()['items'])->every(fn ($item) => ! isset($item['payload'])));
echo "Queue checks passed\n";
