<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Drafts and review</title><style>{!! file_get_contents($stylePath) !!}</style>
<main>
<h1>Drafts and review</h1>
<p>Upload an individual article ZIP. Open downloads in Document desk to compare the draft with the original. After an action, keep the receipt and reopen the desk.</p>
@foreach ($errors->all() as $error)<p role="alert">{{ $error }}</p>@endforeach
@can('content-write')
<a href="{{ url('content-kit/import') }}">Queue imports</a>
<form method="post" enctype="multipart/form-data" action="{{ url('content-kit/drafts') }}">@csrf
<label>Article bundle (up to 4 MiB)<input name="document" type="file" accept=".zip" required></label>
<label>Latest draft ID for a revision (leave blank for new)<input type="number" min="1" name="base_id"></label>
<button>Upload draft</button></form>
@endcan
@foreach ($rows as $row)
<article>
<small>#{{ $row->id }} · Version {{ $row->version }} · {{ $row->status }}</small>
<h2>{{ $row->title }}</h2>
<p><a href="{{ url('content-kit/drafts/'.$row->id.'/bundle') }}">Download for review</a></p>
@if($row->feedback)<p>{{ $row->feedback }}</p>@endif
@can('content-write')
@if($row->status==='draft')
<form method="post" action="{{ url('content-kit/drafts/'.$row->id.'/submit') }}">@csrf
<button>Submit for review</button></form>
@endif
@endcan
@can('content-review')
@if($row->status==='in_review' && (string)auth()->id()!==$row->author)
<form method="post" action="{{ url('content-kit/drafts/'.$row->id.'/review') }}">@csrf
<label>Feedback<textarea name="feedback"></textarea></label>
<button name="decision" value="changes">Request changes</button>
<button name="decision" value="approve">Approve and publish</button></form>
@endif
@endcan
</article>
@endforeach
@if($rows->previousPageUrl())<a href="{{ $rows->previousPageUrl() }}">Newer</a>@endif
@if($rows->nextPageUrl())<a href="{{ $rows->nextPageUrl() }}">Older</a>@endif
</main></html>
