<?php

namespace Chet\Content;

use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Imports
{
    public function capabilities()
    {
        $device = config('content-kit.device') && config('content-kit.device_client');
        $routes = ['form' => '/content-kit/import', 'desk' => '/content-kit/desk', 'imports' => '/content-kit/imports', 'batches' => '/content-kit/batches'];
        if ($device) {
            $routes['deviceImports'] = '/content-kit/device/imports';
        }

        return response()->json([
            'protocol' => '1.0', 'auth' => $device ? ['session', 'device'] : ['session'],
            'formats' => config('content-kit.converter') ? ['zip', 'docx'] : ['zip'],
            'capabilities' => ['drafts', 'batch', 'review'], 'maxBytes' => 4194304,
            'links' => $routes,
        ]);
    }

    public function screen()
    {
        return view()->file(__DIR__.'/../import.blade.php', ['stylePath' => __DIR__.'/../style.css', 'word' => (bool) config('content-kit.converter')]);
    }

    private function owned(Request $request)
    {
        return DB::table('kit_imports')->where('owner', (string) $request->user()->getAuthIdentifier());
    }

    private function receipt($row): array
    {
        return array_filter([
            'jobId' => $row->job_id, 'state' => $row->state,
            'draftId' => $row->draft_id === null ? null : (string) $row->draft_id,
            'reason' => $row->reason, 'warnings' => json_decode($row->warnings ?? '[]', true),
        ], fn ($v) => $v !== null);
    }

    public function enqueue(Request $request)
    {
        $fields = $request->validate(['batch' => 'required|uuid', 'position' => 'required|integer|min:0|max:9999', 'document' => 'required|file|max:4096']);
        $file = $request->file('document');
        $format = strtolower($file->getClientOriginalExtension());
        abort_unless(in_array($format, ['zip', 'docx'], true), 422, 'Expected DOCX or an individual ZIP.');
        abort_if($format === 'docx' && ! config('content-kit.converter'), 422, 'DOCX conversion is disabled. Upload an individual ZIP.');
        $filename = $file->getClientOriginalName();
        abort_if(mb_strlen($filename) > 200 || preg_match('~[\\\\/:\x00-\x1F]~', $filename), 422);
        $raw = $file->get();
        $digest = hash('sha256', $raw);
        $identity = ['owner' => (string) $request->user()->getAuthIdentifier(), 'batch' => strtolower($fields['batch']), 'position' => (int) $fields['position']];
        $query = fn () => DB::table('kit_imports')->where($identity)->first();
        $row = $query();
        if (! $row) {
            try {
                DB::table('kit_imports')->insert($identity + [
                    'job_id' => (string) Str::uuid(), 'format' => $format, 'digest' => $digest, 'filename' => $filename,
                    'grant_ref' => $request->attributes->get('kit_grant_ref'), 'payload' => base64_encode($raw), 'state' => 'queued', 'available_at' => now(), 'created_at' => now(), 'updated_at' => now(),
                ]);
            } catch (UniqueConstraintViolationException $e) {
                if (! $query()) {
                    throw $e;
                }
            }
            $row = $query();
        }
        abort_unless($row->digest === $digest && $row->filename === $filename, 409, 'Batch position already assigned.');

        return response()->json($this->receipt($row), 202)->header('Cache-Control', 'no-store');
    }

    public function show(Request $request, string $job)
    {
        $row = $this->owned($request)->where('job_id', $job)->first();
        abort_unless($row, 404);

        return response()->json($this->receipt($row))->header('Cache-Control', 'no-store');
    }

    public function batch(Request $request, string $batch)
    {
        $query = $this->owned($request)->where('batch', $batch);
        $counts = (clone $query)->selectRaw('state,count(*) as total')->groupBy('state')->pluck('total', 'state');
        abort_if($counts->isEmpty(), 404);
        $page = max(1, min(100, $request->integer('page', 1)));
        $rows = $query->select('position', 'job_id', 'state', 'draft_id', 'reason', 'warnings')->orderBy('position')->forPage($page, 100)->get();

        return response()->json(['batch' => $batch, 'counts' => $counts, 'page' => $page,
            'positions' => $rows->pluck('position'), 'items' => $rows->map(fn ($row) => $this->receipt($row))])->header('Cache-Control', 'no-store');
    }

    public function cancel(Request $request, string $batch)
    {
        $query = $this->owned($request)->where('batch', $batch);
        abort_unless($query->exists(), 404);
        $n = $query->whereIn('state', ['queued', 'parsing'])->update(['state' => 'cancelled', 'payload' => null, 'updated_at' => now()]);

        return ['cancelled' => $n];
    }
}
