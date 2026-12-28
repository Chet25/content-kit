<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('kit_imports', function (Blueprint $t) {
            $t->id();
            $t->uuid('job_id')->unique();
            $t->string('owner', 128);
            $t->string('grant_ref', 128)->nullable();
            $t->uuid('batch');
            $t->unsignedInteger('position');
            $t->unique(['owner', 'batch', 'position']);
            $t->string('format', 8);
            $t->string('digest', 64);
            $t->string('filename');
            $t->longText('payload')->nullable();
            $t->string('state', 16);
            $t->unsignedInteger('attempts')->default(0);
            $t->timestamp('available_at');
            $t->index(['state', 'available_at']);
            $t->unsignedBigInteger('draft_id')->nullable();
            $t->string('reason')->nullable();
            $t->text('warnings')->nullable();
            $t->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('kit_imports');
    }
};
