<?php

return [
    'middleware' => ['web', 'auth'],
    'python' => env('CONTENT_KIT_PYTHON', 'python3'),
    'converter' => env('CONTENT_KIT_CONVERTER'),
    'guard' => 'web',
    'device' => env('CONTENT_KIT_DEVICE', false),
    'device_client' => env('CONTENT_KIT_DEVICE_CLIENT'),
    'resolve_user' => null,
];
