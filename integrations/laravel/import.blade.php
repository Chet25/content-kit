<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="csrf-token" content="{{ csrf_token() }}">
<title>Import queue</title>
<style>{!! file_get_contents($stylePath) !!}
#progress{font-variant-numeric:tabular-nums}
nav, .actions{display:flex;gap:.5rem;flex-wrap:wrap}
table{width:100%;border-collapse:collapse}th,td{padding:.45rem;text-align:left;border-bottom:1px solid #ddd}
button:disabled{opacity:.45}code{overflow-wrap:anywhere}small{display:block}
</style>
<main id="queue" data-root="{{ url('content-kit') }}">
<a href="{{ url('content-kit/desk') }}">Back to drafts</a>
<h1>Import queue</h1>
<p>Choose @if($word) DOCX files or @endif individual article ZIPs, up to 4 MiB each. Extract the outer ZIP of a batch first. Files upload one at a time and remain private.</p>
<form id="upload">
<label>Files<input id="files" type="file" accept="{{ $word ? '.docx,.zip' : '.zip' }}" multiple required></label>
<label>Batch ID<input id="batch" placeholder="Leave empty for a new batch" maxlength="36"></label>
<small>Keep the batch ID or bookmark this page. To resume an interrupted upload, reselect the same files in the same order with the same ID. Changed files stop the upload.</small>
<div class="actions">
<button id="send">Queue files</button>
<button id="resume" type="button">Resume batch</button>
<button id="pause" type="button" disabled>Pause upload</button>
<button id="cancel" type="button" disabled>Cancel pending</button>
</div>
</form>
<p id="status" role="status"></p>
<div id="progress" aria-live="polite"></div>
<table><thead><tr><th>File #</th><th>State</th><th>Draft</th><th>Notes</th></tr></thead><tbody></tbody></table>
<nav><button id="prev" disabled>Previous</button><button id="next" disabled>Next</button></nav>
<p>Queued items wait for a site worker. Check flagged drafts against their originals before submitting for review.</p>
</main>
<script>
const el=id=>document.getElementById(id), root=el('queue').dataset.root;
let id='',page=1,timer,busy=false,paused=false;
const message=text=>el('status').textContent=text;
function selectBatch(fresh=false){
  const value=el('batch').value.trim()||(fresh?crypto.randomUUID():'');
  if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))throw Error('Enter a batch ID.');
  clearTimeout(timer);
  id=el('batch').value=value;
  page=1;
  history.replaceState(null,'','?batch='+id);
}
async function request(path,body){
  const response=await fetch(root+'/'+path,{method:body?'POST':'GET',body,redirect:'error',
    headers:{'Accept':'application/json','X-CSRF-TOKEN':document.querySelector('meta[name=csrf-token]').content}});
  if(!response.ok){
    const detail=await response.json().catch(()=>({}));
    throw Error(({404:'Batch unavailable. Check the ID and account.',409:'File changed at this position. Check order or start a new batch.',429:'Rate limit reached. Wait one minute, then resume.',419:'Session expired. Sign in and reopen this batch.'})[response.status]||detail.message||'Request failed. Check login.');
  }
  return response.json()
}
async function refresh(){
  clearTimeout(timer);
  const current=id,number=page;
  try{
    const report=await request('batches/'+current+'?page='+number);
    if(current!==id||page!==number)return;
    const counts=report.counts;
    el('progress').textContent=Object.entries(counts).map(([k,n])=>n+' '+k).join(' · ');
    const body=document.querySelector('tbody');
    body.replaceChildren();
    report.items.forEach((item,i)=>{
      const tr=body.insertRow();
      for(const value of [Number(report.positions[i])+1,item.state,item.draftId||'—',[item.reason,...item.warnings].filter(Boolean).join(', ')])
        tr.insertCell().textContent=value;
    });
    el('prev').disabled=number===1;
    el('next').disabled=number*100>=Object.values(counts).reduce((n,k)=>n+Number(k),0);
    const waiting=counts.queued||counts.parsing||counts.committing;
    el('cancel').disabled=busy||!waiting;
    if(waiting&&!busy)timer=setTimeout(refresh,5000);
  }catch(e){if(current===id)message(e.message)}
}
function lock(value){
 busy=value;
 for(const key of ['send','files','batch','resume'])el(key).disabled=value;
 el('pause').disabled=!value;
 el('cancel').disabled=true;
}
el('upload').onsubmit=async e=>{
 e.preventDefault();
 if(busy)return;
 const files=Array.from(el('files').files);
 if(files.length>10000||files.some(f=>f.size>4194304))return message('Select at most 10,000 files under 4 MiB each.');
 try{selectBatch(true)}catch(err){return message(err.message)}
 lock(true);paused=false;
 let sent=0;
 try{
   for(const [i,file] of files.entries()){
     if(paused)break;
     message('Sending '+(i+1)+' of '+files.length+' · '+file.name);
     const form=new FormData();
     form.append('batch',id);form.append('position',i);form.append('document',file);
     await request('imports',form);sent++;
     if(sent%10===0)await refresh();
     if(sent%55===0&&sent<files.length){
       for(let n=61;n>0&&!paused;n--){message('Pausing for upload limit · '+n+'s');await new Promise(r=>setTimeout(r,1000))}
     }
   }
   message((paused?'Paused after ':'Accepted ')+sent+' files. Check results below.');
 }catch(e){message('Stopped at file '+(sent+1)+'. '+e.message)}
 finally{lock(false);if(sent)await refresh()}
}
el('pause').onclick=()=>{paused=true};
el('resume').onclick=()=>{try{selectBatch();message('');refresh()}catch(e){message(e.message)}};
el('cancel').onclick=async()=>{
 if(!confirm('Cancel pending files? Already created drafts will remain.'))return;
 try{await request('batches/'+id+'/cancel',new FormData());message('Pending items cancelled.');refresh()}catch(e){message(e.message)}
};
el('prev').onclick=()=>{page--;refresh()};
el('next').onclick=()=>{page++;refresh()};
el('batch').value=new URL(location.href).searchParams.get('batch')||'';
if(el('batch').value)el('resume').click();
</script>
</html>
