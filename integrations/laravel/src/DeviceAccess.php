<?php

namespace Chet\Content;

use Closure;
use Illuminate\Http\Request;

final class DeviceAccess
{
    public function handle(Request $request, Closure $next)
    {
        $user = $request->user('api');
        abort_unless($user && $request->bearerToken(), 401);
        $token = $user->token();
        abort_unless($token && $user->tokenCan('content:import') &&
            (string) $token->client_id === (string) config('content-kit.device_client')
            && config('content-kit.device_client'), 403);
        $request->attributes->set('kit_grant_ref', $token->oauth_access_token_id);

        return $next($request);
    }
}
