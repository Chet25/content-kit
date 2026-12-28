<?php

// Overlap two workers on the same file-backed disposable database.
use Chet\Content\ImportWorker;
use Illuminate\Auth\GenericUser;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;

$child = isset($argv[3]) && $argv[3] === 'worker';
$path = $child ? $argv[4] : tempnam(sys_get_temp_dir(), 'kit-race');
define('KIT_QUEUE_DB', $path);
define('KIT_WORKER_ONLY', $child);
require __DIR__.'/smoke.php';

config(['content-kit.resolve_user' => fn ($id) => new GenericUser(['id' => (int) $id]),
    'content-kit.converter' => realpath(__DIR__.'/../../../kit/import_docx.py'),
    'content-kit.python' => getenv('KIT_PYTHON') ?: 'python']);
if ($child) {
    $worker = app(ImportWorker::class);
    $n = 0;
    while ($worker->once()) {
        $n++;
    }
    echo 'tasks='.$n;
    exit;
}

try {
    $batch = (string) Str::uuid();
    $file = __DIR__.'/../../../fixtures/list-styles.docx';
    for ($i = 0; $i < 12; $i++) {
        $upload = new UploadedFile($file, 'list-styles.docx', null, null, true);
        callKit('imports', 202, ['position' => $i, 'batch' => $batch], $upload);
    }
    $start = DB::table('kit_versions')->count();
    $workers = [];
    for ($i = 0; $i < 2; $i++) {
        $proc = new Process([PHP_BINARY, __FILE__, $argv[1], $argv[2], 'worker', $path]);
        $proc->start();
        $workers[] = $proc;
    }
    foreach ($workers as $proc) {
        $proc->wait();
        checkKit($proc->isSuccessful() && preg_match('/tasks=[1-9]/', $proc->getOutput()));
        echo $proc->getOutput().PHP_EOL;
    }
    $report = callKit('batches/'.$batch);
    checkKit($report['counts']['succeeded'] === 1 && $report['counts']['skipped'] === 11);
    checkKit(DB::table('kit_versions')->count() === $start + 1);
    checkKit(DB::table('kit_imports')->whereNotNull('payload')->count() === 0);
    echo "Concurrent workers passed\n";
} finally {
    DB::disconnect();
    unlink($path);
}
