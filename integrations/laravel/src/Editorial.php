<?php

namespace Chet\Content;

use Chet\Content\ContentStatus as State;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Editorial
{
    private function versions()
    {
        return DB::table('kit_versions');
    }

    public function desk()
    {
        $rows = $this->versions()->select('id', 'title', 'article', 'author', 'version', 'feedback', 'status')
            ->orderByDesc('id')->simplePaginate(10);

        return view()->file(__DIR__.'/../desk.blade.php', ['rows' => $rows, 'stylePath' => __DIR__.'/../style.css']);
    }

    public function store(Request $request)
    {
        $request->validate(['document' => 'required|file|max:4096', 'base_id' => 'nullable|integer|min:1']);
        $file = $request->file('document');
        $raw = $file->get();
        $user = (string) $request->user()->getAuthIdentifier();
        $baseId = $request->integer('base_id');

        return $this->persist($user, $baseId, $raw, Bundle::read($file->getPathname()));
    }

    public function persist(string $user, int $baseId, string $raw, array $content)
    {
        $hash = hash('sha256', json_encode([$user, $baseId, hash('sha256', $raw)]));

        return DB::transaction(function () use ($hash, $content, $user, $raw, $baseId) {
            $existing = $this->versions()->where('fingerprint', $hash)->first();
            if ($existing) {
                return response()->json(['id' => $existing->id, 'article' => $existing->article,
                    'version' => $existing->version, 'status' => $existing->status, 'duplicate' => true]);
            }
            $article = (string) Str::uuid();
            $version = 1;
            if ($baseId) {
                $base = $this->latest($baseId);
                abort_if($base->status === State::InReview->value, 409);
                $article = $base->article;
                $version = $base->version + 1;
                if ($base->status === State::Draft->value) {
                    $this->change($base->id, State::Archived);
                }
            }
            $id = $this->versions()->insertGetId([
                'article' => $article, 'version' => $version, 'status' => State::Draft->value,
                'author' => $user, 'fingerprint' => $hash, 'title' => $content['title'],
                'bundle' => base64_encode($raw), 'content' => json_encode($content, JSON_THROW_ON_ERROR),
                'created_at' => now(), 'updated_at' => now(),
            ]);

            return response()->json(compact('id', 'article', 'version') + ['status' => 'draft'], 201);
        });
    }

    public function download(int $id)
    {
        $row = $this->versions()->where('id', $id)->first();
        abort_unless($row, 404);

        return response(base64_decode($row->bundle), 200, [
            'Content-Type' => 'application/zip', 'Content-Disposition' => 'attachment; filename="draft-'.$id.'.zip"',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    private function live(string $article)
    {
        $row = $this->versions()->where('article', $article)->where('status', State::Published->value)->first();
        abort_unless($row, 404);

        return $row;
    }

    public function published(string $article)
    {
        $row = $this->live($article);
        $content = json_decode($row->content, true);
        foreach ($content['assets'] as &$a) {
            unset($a['path']);
            $a['url'] = url('content-kit/articles/'.$article.'/media/'.$a['id']);
        }

        return response()->json(['article' => $article, 'version' => $row->version, 'content' => $content])
            ->header('Cache-Control', 'private, no-store');
    }

    public function media(string $article, string $asset)
    {
        $row = $this->live($article);
        foreach (json_decode($row->content, true)['assets'] as $a) {
            if ($a['id'] !== $asset) {
                continue;
            }
            $tmp = tmpfile();
            fwrite($tmp, base64_decode($row->bundle));
            $zip = new \ZipArchive;
            abort_unless($zip->open(stream_get_meta_data($tmp)['uri']) === true, 500);
            $bytes = $zip->getFromName($a['path']);
            $zip->close();
            fclose($tmp);

            return response($bytes, 200, ['Content-Type' => $a['mime'], 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store']);
        }
        abort(404);
    }

    private function latest(int $id)
    {
        $row = $this->versions()->where('id', $id)->lockForUpdate()->first();
        abort_unless($row, 404);
        abort_if($this->versions()->where('article', $row->article)->where('version', '>', $row->version)->exists(), 409);

        return $row;
    }

    private function change(int $id, State $state, array $extra = [])
    {
        $this->versions()->where('id', $id)->update($extra + ['status' => $state->value, 'updated_at' => now()]);

        return ['status' => $state->value];
    }

    public function submit(int $id)
    {
        return DB::transaction(function () use ($id) {
            abort_unless($this->latest($id)->status === State::Draft->value, 409);

            return $this->change($id, State::InReview);
        });
    }

    public function review(Request $request, int $id)
    {
        $request->validate(['decision' => 'required|in:approve,changes', 'feedback' => 'required_if:decision,changes|nullable|string|max:2000']);

        return DB::transaction(function () use ($request, $id) {
            $row = $this->latest($id);
            abort_unless($row->status === State::InReview->value, 409);
            $reviewer = (string) $request->user()->getAuthIdentifier();
            abort_if($reviewer === (string) $row->author, 403);
            $approve = $request->input('decision') === 'approve';
            if ($approve) {
                $this->versions()->where('article', $row->article)->where('status', State::Published->value)
                    ->update(['status' => State::Archived->value, 'updated_at' => now()]);
            }

            return $this->change($id, $approve ? State::Published : State::Archived,
                ['reviewer' => $reviewer, 'feedback' => $request->input('feedback')]);
        });
    }
}
