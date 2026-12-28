<?php

namespace Chet\Content;

use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Laravel\Passport\Passport;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\Process\Exception\ProcessTimedOutException;
use Symfony\Component\Process\Process;

final class ImportWorker
{
    private function canWrite($job): bool
    {
        $owner = $job->owner;
        if ($job->grant_ref !== null) {
            if (! config('content-kit.device')) {
                return false;
            }
            $client = config('content-kit.device_client');
            $grant = Passport::token()->newQuery()->find($job->grant_ref);
            if (! $grant || $grant->revoked || ! $grant->expires_at || $grant->expires_at->isPast() ||
                (string) $grant->user_id !== $owner || (string) $grant->client_id !== (string) $client ||
                ! in_array('content:import', $grant->scopes, true) ||
                ! Passport::client()->newQuery()->whereKey($client)->where('revoked', false)->exists()) {
                return false;
            }
        }
        $resolve = config('content-kit.resolve_user');
        $user = $resolve ? $resolve($owner) : Auth::guard(config('content-kit.guard'))->getProvider()->retrieveById($owner);

        return $user && (string) $user->getAuthIdentifier() === $owner && Gate::forUser($user)->allows('content-write');
    }

    private function claim()
    {
        while (true) {
            $due = fn () => DB::table('kit_imports')->whereIn('state', ['queued', 'parsing'])->where('available_at', '<=', now());
            $id = $due()->orderBy('id')->value('id');
            if (! $id) {
                return null;
            }
            $row = DB::transaction(function () use ($due, $id) {
                if (! $due()->where('id', $id)->update(['state' => 'parsing', 'attempts' => DB::raw('attempts + 1'),
                    'available_at' => now()->addSeconds(150), 'updated_at' => now()])) {
                    return null;
                }

                return DB::table('kit_imports')->find($id);
            }, 3);
            if ($row) {
                return $row;
            }
        }
    }

    private function lease($job)
    {
        return DB::table('kit_imports')->where('id', $job->id)->where('attempts', $job->attempts)->where('state', 'parsing');
    }

    private function fail($job, string $reason, bool $retry = false): void
    {
        $update = ['state' => 'failed', 'reason' => $reason, 'payload' => null, 'updated_at' => now()];
        if ($retry && $job->attempts < 4) {
            $update = ['state' => 'queued', 'reason' => $reason, 'available_at' => now()->addSeconds([2, 8, 32][$job->attempts - 1]), 'updated_at' => now()];
        }
        $this->lease($job)->update($update);
    }

    public function once(): bool
    {
        $job = $this->claim();
        if (! $job) {
            return false;
        }
        if ($job->attempts > 4) {
            $this->fail($job, 'ATTEMPTS_EXHAUSTED');

            return true;
        }
        $dir = sys_get_temp_dir().DIRECTORY_SEPARATOR.'kit-'.Str::uuid();
        try {
            if (! $this->canWrite($job)) {
                $this->fail($job, 'ACCESS_REVOKED');

                return true;
            }
            if (! mkdir($dir, 0700)) {
                throw new \RuntimeException('staging');
            }
            $raw = base64_decode($job->payload, true);
            if (! is_string($raw) || hash('sha256', $raw) !== $job->digest) {
                $this->fail($job, 'CORRUPT_STAGING');

                return true;
            }
            $input = $dir.'/input.'.$job->format;
            if (file_put_contents($input, $raw) !== strlen($raw)) {
                throw new \RuntimeException('staging');
            }
            $path = $input;
            $warnings = [];
            if ($job->format === 'docx') {
                $path = $dir.'/article.zip';
                $script = config('content-kit.converter');
                if (! $script || ! is_file($script)) {
                    throw new \RuntimeException('converter');
                }
                $process = new Process([config('content-kit.python'), '-I', '-B', dirname($script).'/host_worker.py', $input, $path, $job->filename], $dir);
                $process->setTimeout(60);
                $process->run();
                if (! $process->isSuccessful()) {
                    throw new \RuntimeException('conversion');
                }
                $result = json_decode($process->getOutput(), true, 32, JSON_THROW_ON_ERROR);
                if ($result['state'] !== 'succeeded') {
                    $this->fail($job, $result['reason'] ?? 'CONVERSION_FAILED');

                    return true;
                }
                $warnings = $result['warnings'];
            }
            if (filesize($path) > 4194304) {
                $this->fail($job, 'OUTPUT_TOO_LARGE');

                return true;
            }
            $content = Bundle::read($path);
            $raw = file_get_contents($path);
            DB::transaction(function () use ($job, $raw, $content, $warnings) {
                // Claim a conditional write lock before inserting a draft. Cancellation
                // or a newer attempt supersedes this lease, including on SQLite.
                if (! $this->lease($job)->update(['state' => 'committing'])) {
                    return;
                }
                if (! $this->canWrite($job)) {
                    DB::table('kit_imports')->where('id', $job->id)->update([
                        'state' => 'failed', 'reason' => 'ACCESS_REVOKED', 'payload' => null, 'updated_at' => now()]);

                    return;
                }
                $res = app(Editorial::class)->persist($job->owner, 0, $raw, $content);
                $data = $res->getData(true);
                DB::table('kit_imports')->where('id', $job->id)->update([
                    'state' => empty($data['duplicate']) ? 'succeeded' : 'skipped', 'draft_id' => $data['id'],
                    'payload' => null, 'warnings' => json_encode($warnings), 'reason' => null, 'updated_at' => now(),
                ]);
            }, 3);
        } catch (ValidationException|HttpException $e) {
            $this->fail($job, 'INVALID_BUNDLE');
        } catch (UniqueConstraintViolationException $e) {
            $this->fail($job, 'CONCURRENT_WRITE', true);
        } catch (ProcessTimedOutException $e) {
            $this->fail($job, 'LIMIT_EXCEEDED');
        } catch (\Throwable $e) {
            logger()->warning('Content import worker failed', ['job' => $job->job_id, 'exception' => get_class($e)]);
            $this->fail($job, 'WORKER_ERROR', true);
        } finally {
            if (is_dir($dir)) {
                foreach (['input.zip', 'input.docx', 'article.zip'] as $file) {
                    if (is_file($dir.'/'.$file)) {
                        unlink($dir.'/'.$file);
                    }
                }
                rmdir($dir);
            }
        }

        return true;
    }
}
