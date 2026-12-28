<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect a device</title>
<main>
<h1>Connect a device</h1>
@if(session('status'))
<p>Device request resolved. Return to the device.</p>
@else
<p>Only enter the code shown by a device you are connecting yourself.</p>
@foreach($errors->all() as $error)<p role="alert">{{ $error }}</p>@endforeach
<form method="get" action="{{ route('passport.device.authorizations.authorize') }}">
<label>Device code <input name="user_code" maxlength="32" required autocomplete="off"></label>
<button>Check device</button>
</form>
@endif
</main></html>
