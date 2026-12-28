<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('kit_versions', function (Blueprint $table) {
            $table->id();
            $table->uuid('article');
            $table->integer('version');
            $table->unique(['article', 'version']);
            $table->string('status');
            $table->string('author');
            $table->string('reviewer')->nullable();
            $table->text('feedback')->nullable();
            $table->string('fingerprint', 64)->unique();
            $table->longText('bundle');
            $table->string('title');
            $table->longText('content');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('kit_versions');
    }
};
