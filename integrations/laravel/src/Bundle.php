<?php

namespace Chet\Content;

use Illuminate\Support\Facades\Validator;
use ZipArchive;

final class Bundle
{
    public static function read(string $path): array
    {
        $zip = new ZipArchive;
        abort_unless($zip->open($path) === true, 422, 'Expected a content bundle.');
        try {
            $count = $zip->numFiles;
            abort_unless($count > 0 && $count <= 101, 422);
            $entries = [];
            $size = 0;
            for ($i = 0; $i < $count; $i++) {
                $entry = $zip->statIndex($i);
                $name = $entry['name'];
                $size += $entry['size'];
                abort_if(isset($entries[$name]) || $size > 8388608 || $entry['comp_method'] !== 0, 422);
                $entries[$name] = true;
            }
            abort_unless(isset($entries['document.json']), 422);
            $doc = json_decode($zip->getFromName('document.json'), true, 64);
            abort_unless(is_array($doc), 422);
            Validator::make($doc, [
                'version' => 'required|string|in:1.0',
                'title' => 'required|string|max:240',
                'blocks' => 'required|array|list|max:2000',
                'blocks.*.id' => 'required|string|distinct:strict|max:128',
                'blocks.*.type' => 'required|string|max:100',
                'blocks.*.data' => 'present|array',
                'assets' => 'present|array|list|max:100',
                'assets.*.id' => 'required|string|distinct:strict|regex:/^[A-Za-z0-9_-]{1,128}$/D',
                'assets.*.path' => 'required|string|regex:~^assets/[a-f0-9]{64}\.[a-z0-9]+$~D',
                'assets.*.alt' => 'present|string|max:500',
            ])->validate();
            $used = ['document.json' => true];
            $media = [];
            foreach ($doc['assets'] as $a) {
                $file = $a['path'];
                abort_unless(isset($entries[$file]), 422);
                $used[$file] = true;
                $bytes = $zip->getFromName($file);
                abort_unless(is_string($bytes) && hash('sha256', $bytes) === pathinfo($file, PATHINFO_FILENAME), 422);
                $mime = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
                abort_unless(in_array($mime, ['image/jpeg', 'image/gif', 'image/png', 'image/webp'], true), 422);
                $media[$a['id']] = ['id' => $a['id'], 'mime' => $mime, 'alt' => $a['alt'], 'path' => $file];
            }
            abort_unless(count($used) === $count, 422);
            $blocks = [];
            $referenced = [];
            foreach ($doc['blocks'] as $block) {
                $data = $block['data'];
                $clean = match ($block['type']) {
                    'custom.quote', 'custom.code', 'custom.checklist' => self::tool($block['type'], $data),
                    'custom.divider' => ['dataVersion' => self::integer($data['dataVersion'] ?? null, 1)],
                    'paragraph' => ['runs' => self::runs($data['runs'] ?? null)],
                    'heading' => ['level' => self::integer($data['level'] ?? null, 6), 'runs' => self::runs($data['runs'] ?? null)],
                    'list' => self::listing($data),
                    'table' => self::table($data['rows'] ?? null),
                    'image' => self::image($data, $media, $referenced),
                    default => abort(422, 'Unsupported block. Resolve it before submitting.'),
                };
                $blocks[] = ['id' => $block['id'], 'type' => $block['type'], 'data' => $clean];
            }

            return ['version' => '1.0', 'title' => $doc['title'], 'blocks' => $blocks, 'assets' => array_values($referenced)];
        } finally {
            $zip->close();
        }
    }

    private static function tool(string $type, array $data): array
    {
        $result = ['dataVersion' => self::integer($data['dataVersion'] ?? null, 1)];
        if ($type === 'custom.quote') {
            abort_unless(in_array($data['alignment'] ?? null, ['left', 'center'], true), 422);

            return $result + ['alignment' => $data['alignment'], 'runs' => self::runs($data['runs'] ?? null), 'caption' => self::runs($data['caption'] ?? null)];
        }
        if ($type === 'custom.code') {
            abort_unless(is_string($data['code'] ?? null), 422);

            return $result + ['code' => $data['code']];
        }
        $items = self::sequence($data['items'] ?? null);
        abort_unless(count($items) > 0, 422);
        foreach ($items as $item) {
            abort_unless(is_bool($item['checked'] ?? null), 422);
            $result['items'][] = ['checked' => $item['checked'], 'runs' => self::runs($item['runs'] ?? null)];
        }

        return $result;
    }

    private static function integer($n, int $max): int
    {
        abort_unless(is_int($n) && $n >= 1 && $n <= $max, 422);

        return $n;
    }

    private static function sequence($items): array
    {
        abort_unless(is_array($items) && array_is_list($items), 422);

        return $items;
    }

    private static function runs($items): array
    {
        $runs = [];
        foreach (self::sequence($items) as $item) {
            abort_unless(is_string($item['text'] ?? null), 422);
            $run = ['text' => $item['text']];
            foreach (self::sequence($item['marks'] ?? []) as $mark) {
                abort_unless(in_array($mark, ['bold', 'italic', 'underline', 'strike', 'code'], true), 422);
                $run['marks'][] = $mark;
            }
            if (isset($item['href'])) {
                abort_unless(is_string($item['href']) && preg_match('~^(https?://|mailto:|tel:|#)[^\s\x00-\x1f]+$~D', $item['href']), 422);
                $run['href'] = $item['href'];
            }
            $runs[] = $run;
        }

        return $runs;
    }

    private static function children($items): array
    {
        $out = [];
        foreach (self::sequence($items) as $item) {
            $out[] = ['runs' => self::runs($item['runs'] ?? null), 'children' => self::children($item['children'] ?? null)];
        }

        return $out;
    }

    private static function listing($data): array
    {
        abort_unless(is_bool($data['ordered'] ?? null), 422);

        return ['ordered' => $data['ordered'], 'items' => self::children($data['items'] ?? null)];
    }

    private static function table($rows): array
    {
        $out = [];
        foreach (self::sequence($rows) as $row) {
            $cells = [];
            foreach (self::sequence($row) as $cell) {
                $cells[] = ['runs' => self::runs($cell['runs'] ?? null), 'rowspan' => self::integer($cell['rowspan'] ?? null, 1000),
                    'colspan' => self::integer($cell['colspan'] ?? null, 1000)];
            }
            $out[] = $cells;
        }

        return ['rows' => $out];
    }

    private static function image($data, $media, &$referenced): array
    {
        $id = $data['assetId'] ?? null;
        abort_unless(is_string($id) && isset($media[$id]), 422);
        $referenced[$id] = $media[$id];

        return ['assetId' => $id, 'caption' => self::runs($data['caption'] ?? null)];
    }
}
