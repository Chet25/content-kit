<?php

use Chet\Content\Editorial;
use Chet\Content\Imports;

Route::get('/.well-known/content-kit.json', [Imports::class, 'capabilities']);
Route::prefix('content-kit')->middleware(array_merge(config('content-kit.middleware'), ['can:content-write']))->controller(Imports::class)->group(function () {
    Route::get('import', 'screen');
    Route::post('imports', 'enqueue')->middleware('throttle:60,1');
    Route::get('imports/{job}', 'show')->whereUuid('job');
    Route::get('batches/{batch}', 'batch')->whereUuid('batch');
    Route::post('batches/{batch}/cancel', 'cancel')->whereUuid('batch');
});
use Chet\Content\DeviceAccess;
use Illuminate\Support\Facades\Route;

Route::prefix('content-kit')->middleware(config('content-kit.middleware'))->controller(Editorial::class)->group(function () {
    Route::get('desk', 'desk')->middleware('can:content-read');
    Route::get('drafts/{id}/bundle', 'download')->whereNumber('id')->middleware('can:content-read');
    Route::post('drafts', 'store')->middleware(['can:content-write', 'throttle:60,1']);
    Route::post('drafts/{id}/submit', 'submit')->whereNumber('id')->middleware('can:content-write');
    Route::post('drafts/{id}/review', 'review')->whereNumber('id')->middleware('can:content-review');
    Route::get('articles/{article}', 'published')->whereUuid('article');
    Route::get('articles/{article}/media/{asset}', 'media')->whereUuid('article');
});

if (config('content-kit.device')) {
    Route::prefix('content-kit/device')->middleware(['auth:api', DeviceAccess::class, 'can:content-write', 'throttle:60,1'])->controller(Imports::class)->group(function () {
        Route::post('imports', 'enqueue');
        Route::get('imports/{job}', 'show')->whereUuid('job');
        Route::get('batches/{batch}', 'batch')->whereUuid('batch');
    });
}
