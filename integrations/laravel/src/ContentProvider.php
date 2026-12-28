<?php

namespace Chet\Content;

use Illuminate\Support\ServiceProvider;
use Laravel\Passport\Passport;

class ContentProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__.'/../config.php', 'content-kit');
    }

    public function boot(): void
    {
        if ($this->app->runningInConsole()) {
            $this->commands([ImportCommand::class]);
        }
        if (config('content-kit.device')) {
            if (! class_exists(Passport::class) || config('auth.guards.api.driver') !== 'passport') {
                throw new \LogicException('Configure Laravel Passport and the api guard before enabling device imports.');
            }
            $this->loadViewsFrom(__DIR__.'/..', 'content-kit');
            Passport::deviceUserCodeView('content-kit::device-code');
            Passport::deviceAuthorizationView('content-kit::device-consent');
            Passport::tokensCan(array_merge(Passport::scopes()->pluck('description', 'id')->all(), ['content:import' => 'Create private drafts and read import receipts']));
        }
        $this->loadMigrationsFrom(__DIR__.'/../migrations');
        $this->loadRoutesFrom(__DIR__.'/../routes.php');
    }
}
