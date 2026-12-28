<?php

namespace Chet\Content;

use Illuminate\Console\Command;

class ImportCommand extends Command
{
    protected $signature = 'content-kit:work {--limit=100 : Maximum items in this run}';

    protected $description = 'Process due content imports and recover expired worker leases';

    public function handle(ImportWorker $worker): int
    {
        $limit = (int) $this->option('limit');
        if ($limit < 1 || $limit > 10000) {
            return self::INVALID;
        }
        $n = 0;
        while ($n < $limit && $worker->once()) {
            $n++;
        }
        $this->info("Processed $n import attempts.");

        return self::SUCCESS;
    }
}
