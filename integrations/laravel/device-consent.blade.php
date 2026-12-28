<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Confirm device access</title>
<main>
<h1>Connect {{ $client->name }}?</h1>
<p>Signed in as {{ $user->name ?? $user->getAuthIdentifier() }}. Check this code against the one on your device.</p>
<p><strong>{{ $request->query('user_code') }}</strong></p>
<ul>@foreach($scopes as $scope)<li>{{ $scope->description }} ({{ $scope->id }})</li>@endforeach</ul>
@if((string)$client->id === (string)config('content-kit.device_client') && count($scopes) === 1 && $scopes[0]->id === 'content:import' && $user->can('content-write'))
<p>This device can upload files to create private drafts and view your import receipts. It cannot approve content.</p>
<form method="post" action="{{ route('passport.device.authorizations.approve') }}">
@csrf
<input type="hidden" name="auth_token" value="{{ $authToken }}">
<button>Allow imports</button>
</form>
@else
<p>This site does not permit this request.</p>
@endif
<form method="post" action="{{ route('passport.device.authorizations.deny') }}">
@csrf
@method('DELETE')
<input type="hidden" name="auth_token" value="{{ $authToken }}">
<button>Deny</button>
</form>
</main></html>
