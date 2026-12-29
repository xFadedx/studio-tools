(() => {
'use strict';
const $ = id => document.getElementById(id);
const all = (sel,scope=document) => Array.from(scope.querySelectorAll(sel));
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TV = window.TVCSV;
const icon = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
const key = str => str.trim().replace(/\s+/g,' ').toLowerCase();
const symbol = cur => ({GBP:'£',USD:'$',EUR:'€'})[cur];
const money = (n,cur) => (n<0?'−':'')+symbol(cur)+Math.abs(n).toLocaleString('en-GB',{minimumFractionDigits:2, maximumFractionDigits:2});
const hours = n => n.toLocaleString('en-GB',{maximumFractionDigits:6})+' h';
const row = (title,value) => '<div class="calcrow"><span>'+esc(title)+'</span><b>'+esc(value)+'</b></div>';
const msgs = (list,style='error') => list.length?'<div class="'+style+'">'+list.map(esc).join('\n')+'</div>':'';
const topOf = el => el.scrollIntoView({block:'start'});
const localDate = () => new Date().toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
const note = 'Estimate for review only. Confirm the period, terms, credits, approvals and previous invoices before billing.';
const sampleTime = [
 ['Entry ID','Client','Date','Hours','Hourly rate','Billable','Description','Created at'],
 ['T01','Beacon Studio','2026-05-06',20,100,'Yes','Monthly design support','2026-05-06'],
 ['T02','Beacon Studio','2026-05-16',8,100,'Yes','Catalogue revisions','2026-05-16'],
 ['T03','Beacon Studio','2026-05-29',8,100,'Yes','Additional landing pages','2026-05-30'],
 ['T04','Beacon Studio','2026-05-29',2,100,'No','Internal planning','2026-05-29'],
 ['T05','Marsh & Co','2026-05-04',12,90,'Yes','Copywriting','2026-05-04'],
 ['T06','Marsh & Co','2026-05-25','03:30',120,'Yes','Art direction','2026-05-25'],
 ['T07','Field Press','2026-05-15',10,85,'Yes','Editorial design','2026-05-15'],
 ['T08','North Quay','2026-05-30',5,95,'Yes','Email templates','2026-05-30']
];
const sampleBill = [
 ['Line ID','Customer','Invoice Date','Line Amount','Status','Description'],
 ['L01','Beacon Studio','2026-05-01',1600,'Paid','Base fee'],
 ['L02','Beacon Studio','2026-05-28',600,'Sent','Six additional hours'],
 ['L03','Marsh & Co','2026-05-30',1080,'Paid','Copywriting'],
 ['L04','Marsh & Co','2026-05-31',420,'Draft','Art direction'],
 ['L05','Field Press','2026-05-31',850,'Unpaid','May design'],
 ['L06','North Quay','2026-05-31',570,'Paid','May campaign']
];
function download(file,rows) {
 const url=URL.createObjectURL(new Blob(['\uFEFF',TV.encode(rows)],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=file;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),12000);
}
function print(title,html){
 $('printout').innerHTML='<div class="brand">'+icon('logo')+'Tallyveil</div><h2>'+esc(title)+'</h2><p>'+localDate()+'</p>'+html+'<p>'+note+'</p>';
 document.body.classList.add('printing');window.print();
}
window.addEventListener('afterprint',()=>{document.body.classList.remove('printing');$('printout').replaceChildren()});
const dialog=$('dialog');
dialog.addEventListener('close',()=>$('dialogbody').replaceChildren());
function showDialog(title,content){
 $('dialogbody').innerHTML='<div class="kicker"><i></i>Tallyveil</div><h3 id="dialogtitle">'+esc(title)+'</h3>'+content;
 dialog.showModal();
}
function part(rows,type,direct=false){
 const table=direct?{headers:rows[0],rows:[rows[1]],lines:[2]}:TV.parse(TV.encode(rows));
 return {table,map:TV.guess(table.headers,type)};
}
function tab(csv) {
 $('quickTab').setAttribute('aria-pressed',String(!csv));$('csvTab').setAttribute('aria-pressed',String(csv));
 $('quick').hidden=csv;$('audit').hidden=!csv;
}
$('quickTab').onclick=()=>tab(false);
$('csvTab').onclick=()=>tab(true);
all('.to-audit').forEach(a=>a.onclick=event=>{
 event.preventDefault();tab(true);showUpload();topOf($('calculator'));
});
const quickFields=['hours','rate','included','fee','carry','billed'];
function quick(){
 const cur=$('money').value, fmt=n=>money(n,cur);
 all('.unit').forEach(el=>el.textContent=symbol(cur));
 const v=Object.fromEntries(quickFields.map(f=>[f,$(f).value.trim()]));
 const invalid=(msg)=>{
  $('total').textContent='—';$('result-label').textContent='Check your figures';
  $('outcome').textContent=msg;$('math').replaceChildren();$('quickReport').disabled=true;
 };
 try {
  if(quickFields.some(f=>!v[f]))return invalid('Fill in all six amounts. Use zero for anything that doesn’t apply.');
  const result=TVEngine.audit({currency:cur,
   time:part([['Client','Hours','Rate'],['Estimate',v.hours,v.rate]],'time',true),
   bill:part([['Client','Amount'],['Estimate',v.billed]],'bill',true),
   rules:{estimate:{included:v.included,fee:v.fee,carry:v.carry}}});
  const c=result.clients[0];
  if(result.issues.length||!c||c.issues.length)return invalid((result.issues[0]||c?.issues[0]||'Check your inputs.').replace('Timesheet line 2','Hours or rate').replace('Invoice line 2','Invoiced amount'));
  const positive=c.gap>0, excess=c.gap<0;
  const title=excess?'Invoiced above estimate':positive?'Potential unbilled work':'Billing matches estimate';
  $('result-label').textContent=title;
  $('total').textContent=fmt(Math.abs(c.gap));
  $('total').style.fontSize=$('total').textContent.length>12?'clamp(25px,3.15vw,48px)':'';
  $('outcome').textContent=positive?'Check these charges against your client agreement.':excess?'Review credits, timing and other fees before making changes.':'The expected charge matches the invoice total.';
  const base=TV.decimal(v.fee), allowance=TV.hours(v.included)+TV.hours(v.carry);
  const calc=row('Hours above allowance',hours(c.extras))+row('Base fee',fmt(base))+row('Extra time at '+fmt(c.rate??TV.decimal(v.rate))+'/h',fmt(c.expected-base))+row('Expected charge',fmt(c.expected))+row('Already invoiced',fmt(c.billed));
  $('math').innerHTML=calc;
  const summary='<div class="ledger">'+row('Worked',hours(c.hours))+row('Included + rollover',hours(allowance))+calc+row(title,fmt(Math.abs(c.gap)))+'</div>';
  $('quickReport').disabled=false;
  $('quickReport').onclick=()=>{
   showDialog(title,summary+'<p class="info">'+note+'</p><div class="tools"><button class="btn dark small" id="qp">Print / PDF</button><button id="qd" class="link">Download CSV</button></div>');
   $('qp').onclick=()=>{dialog.close();print('Single-client estimate · '+cur,summary)};
   $('qd').onclick=()=>download('Tallyveil-estimate.csv',[
    ['Currency','Worked hours','Included hours','Rollover','Rate','Base fee','Hours over allowance','Expected','Already invoiced','Expected minus invoiced'],
    [cur,c.hours,TV.hours(v.included),TV.hours(v.carry),TV.decimal(v.rate),base,c.extras,c.expected,c.billed,c.gap]]);
  };
 } catch(err){invalid(err.message)}
}
$('fields').oninput=()=>{$('example').textContent='Using your figures. All amounts are before tax.';quick()};
$('money').onchange=quick;
$('resetQuick').onclick=()=>{quickFields.forEach(f=>$(f).value=$(f).defaultValue);$('money').value='GBP';$('example').textContent='Example figures. Replace them with your own.';quick()};
$('zero').onclick=()=>{quickFields.forEach(f=>$(f).value='0');$('example').textContent='Enter your figures. All amounts are before tax.';quick();$('hours').select()};
quick();
const files={time:null,bill:null}, names={time:'Timesheet',bill:'Invoices'}, busy={time:0,bill:0};
const maps={
 time:{client:'Client *',hours:'Hours *',rate:'Rate per hour',status:'Billable flag',id:'Unique entry ID',date:'Work date',created:'Entry created at',note:'Description'},
 bill:{client:'Client *',amount:'Net amount *',status:'Invoice status',id:'Unique line ID',date:'Invoice date',note:'Description'}
};
let realRules=Object.create(null), active=null, result=null, page=0, openKey=null;
function dropbox(type){
 const data=files[type], el=$('box-'+type), label=names[type];
 el.innerHTML='<label class="drop">'+icon(data?'check':'up')+'<b>'+esc(data?.file||label+' CSV')+'</b><span>'+(data?data.table.rows.length.toLocaleString('en-GB')+' rows · Select to replace':'Choose a file or drop it here')+'</span><input type="file" id="file-'+type+'" accept=".csv,.tsv,.txt,text/csv" aria-label="'+label+' file"></label>'+
 '<div class="formhead"><button class="link template">Download '+label.toLowerCase()+' example</button>'+(data?'<button class="link remove">Remove</button>':'')+'</div><div role="alert" class="error"></div>';
 const drop=el.querySelector('.drop');
 drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
 drop.ondragleave=()=>drop.classList.remove('over');
 drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');readFile(type,e.dataTransfer.files)};
 $('file-'+type).onchange=e=>readFile(type,e.target.files);
 el.querySelector('.template').onclick=()=>download('Tallyveil-'+type+'-example.csv',type==='time'?sampleTime:sampleBill);
 if(!data)return;
 el.querySelector('.remove').onclick=()=>{busy[type]++;files[type]=null;realRules=Object.create(null);dropbox(type);$('danger').textContent=''};
 const mapping=document.createElement('details');mapping.open=true;
 const table=data.table;
 mapping.innerHTML='<summary>Check '+label.toLowerCase()+' columns</summary><div class="mapping">'+
 Object.entries(maps[type]).map(([field,desc])=>'<label>'+desc+'<select data-field="'+field+'"><option value="-1">'+(desc.endsWith('*')?'Choose column':'Not used')+'</option>'+
 table.headers.map((h,j)=>'<option value="'+j+'" '+(data.map[field]===j?'selected':'')+'>'+esc(h)+'</option>').join('')+'</select></label>').join('')+
 '</div><p class="info">'+(type==='time'?'Use only billable time if no flag is mapped. Missing rates use your default. For the timing check, map the date each time entry was created and the invoice date. Use YYYY-MM-DD.':'Use a net amount once per line or once per invoice. Leave the ID blank if it repeats across lines. Without a status column every row counts.')+'</p><div class="tablebox"></div>';
 el.append(mapping);
 function preview(){
  const mapped=Object.values(data.map).filter(i=>i>=0);
  mapping.querySelector('.tablebox').innerHTML=mapped.length?'<table><thead><tr>'+mapped.map(i=>'<th>'+esc(table.headers[i])+'</th>').join('')+'</tr></thead><tbody>'+
  table.rows.slice(0,2).map(r=>'<tr>'+mapped.map(i=>'<td>'+esc(r[i].slice(0,120))+'</td>').join('')+'</tr>').join('')+'</tbody></table>':'';
 }
 mapping.onchange=e=>{if(e.target.dataset.field==='client')realRules=Object.create(null);data.map[e.target.dataset.field]=+e.target.value;preview()};preview();
}
async function readFile(type,list){
 if(!list?.length)return;
 const token=++busy[type],f=list[0];files[type]=null;realRules=Object.create(null);$('danger').textContent='';
 try{
  if(list.length!==1)throw Error('Select one file at a time.');
  if(f.size>5000000)throw Error('File over 5 MB. Export a smaller period.');
  const buf=await f.arrayBuffer();
  if(token!==busy[type])return;
  let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{throw Error('Save this file as a UTF-8 CSV, then choose it again.')}
  const table=TV.parse(s);
  if(table.headers.length<2)throw Error('At least two columns are needed. Use comma, semicolon or tab separators.');
  const guess=TV.guess(table.headers,type);
  const map=Object.fromEntries(Object.keys(maps[type]).map(field=>[field,guess[field]]));
  files[type]={file:f.name,table,map};dropbox(type);
 }catch(e){if(token===busy[type]){dropbox(type);$('box-'+type).querySelector('.error').textContent=e.message}}
}
$('dropboxes').innerHTML='<div id="box-time"></div><div id="box-bill"></div>';
Object.keys(files).forEach(dropbox);
function showUpload(){
 active=null;result=null;$('report').hidden=true;$('report').replaceChildren();$('upload').hidden=false;$('danger').textContent='';
}
function start(input){
 const first=TVEngine.audit(input);
 if(first.issues.length){$('danger').textContent=first.issues.join('\n');topOf($('danger'));return}
 active=input;result=first;page=0;openKey=null;tab(true);
 $('report').hidden=false;$('upload').hidden=true;
 renderReport();$('report').focus({preventScroll:true});topOf($('calculator'));
}
$('run').onclick=()=>{
 if(!files.time||!files.bill){$('danger').textContent='Choose both a timesheet and an invoice file, or try the sample.';return}
 start({...files,rules:realRules,rate:$('fallback').value,currency:$('csvMoney').value,keepDuplicates:$('keep').checked});
};
all('.sample').forEach(btn=>btn.onclick=()=>start({sample:true,time:part(sampleTime,'time'),bill:part(sampleBill,'bill'),currency:'GBP',rate:'',rules:Object.assign(Object.create(null),{'beacon studio':{included:20,carry:2,fee:1600}})}));
function clearFiles(){
 showUpload();for(const type of Object.keys(files)){busy[type]++;files[type]=null;dropbox(type)}
 realRules=Object.create(null);$('keep').checked=false;$('fallback').value='';$('csvMoney').value='GBP';$('printout').replaceChildren();
 topOf($('calculator'));
}
const usable=c=>!c.ignored&&!c.issues.length;
const positiveTotal=()=>result.clients.filter(usable).reduce((t,c)=>t+Math.max(0,Math.round(c.gap*100)),0)/100;
function state(c){
 return c.ignored?'Excluded':c.issues.length?'Needs input':c.gap>0?'Review gap':c.gap<0?'Above estimate':'Matched';
}
const fmt=n=>money(n,active.currency);
const timing=c=>c.timing?hours(c.timing.hours)+' logged after the last invoice date ('+c.timing.last+')':'';
const timingNote='Check whether the invoice covered this time in advance. The timing flag does not change the estimate.';
const ruleFor=c=>active.rules[c.key]||{};
const pageSize=30;
function renderReport(){
 const clients=result.clients, valid=clients.filter(usable);
 const hold=clients.filter(c=>c.issues.length&&!c.ignored).length,excluded=clients.filter(c=>c.ignored).length;
 const above=valid.reduce((t,c)=>t+Math.max(0,-Math.round(c.gap*100)),0)/100;
 const warnings=clients.filter(c=>c.warnings.length&&!c.ignored).length;
 const current=$('report');
 page=Math.max(0,Math.min(page,Math.ceil(clients.length/pageSize)-1));
 const pagebase=page*pageSize;
 const aliases=Object.keys(active.rules).filter(k=>active.rules[k].alias);
 current.innerHTML='<div class="reportbar"><div class="kicker"><i></i>'+(active.sample?'Sample audit · Fictional data':'Your billing audit')+' · '+active.currency+'</div><div class="tools"><button id="files" class="link">'+(active.sample?'Use my files':'Edit inputs')+'</button>'+(active.sample?'':'<button class="link" id="clearFiles">Clear audit</button>')+'</div></div>'+
 '<div class="summary"><h3>Potential unbilled work</h3><span class="sum" aria-live="polite">'+(valid.length?fmt(positiveTotal()):'Pending review')+'</span>'+
 '<p>'+valid.length+' of '+clients.length+' clients included'+(hold?' · '+hold+' need input':'')+(excluded?' · '+excluded+' excluded':'')+(warnings?' · '+warnings+' with warnings':'')+'</p>'+
 '<p class="info">'+(above?fmt(above)+' invoiced above estimate is shown separately. ':'')+'Only positive gaps count towards this figure. '+note+'</p></div>'+
 '<p class="info">'+(active.sample?'Beacon Studio logged 8 hours after its last invoice date. Open the source rows to see which entry to check. Changes to this example won’t affect your own files.':'Hourly billing is the default. Open each retainer client, enter the allowance and fee, then apply the terms. Review flagged rows before using the total.')+'</p>'+
 '<div class="tools"><button class="btn dark" id="export">'+icon('down')+'Export findings</button><button class="btn outline" id="sourceExport">Source rows</button><button class="link" id="print">Print / PDF</button></div>'+
 (aliases.length?'<details><summary>Linked names ('+aliases.length+')</summary>'+aliases.map((a,i)=>'<p>'+esc(a)+' → '+esc(active.rules[a].alias)+' &nbsp; <button class="link" data-unlink="'+i+'">Unlink</button></p>').join('')+'</details>':'')+
 '<div class="results">'+clients.slice(pagebase,pagebase+pageSize).map((c,i)=>{
 const num=i+pagebase,r=ruleFor(c);
 return '<details class="client" data-idx="'+num+'"><summary><strong>'+esc(c.name)+'<small>'+hours(c.hours)+(r.fee>0||r.included>0||r.carry>0?' · Retainer':' · Hourly')+(c.timing?' · Logged after invoice':'')+(c.warnings.length?' · Check rows':'')+'</small></strong><span class="pill '+(c.ignored?'neutral':c.issues.length||c.gap?'attention':'')+'">'+state(c)+'</span><span class="gap">'+(usable(c)?fmt(c.gap):'—')+'</span></summary><div class="clientbody"></div></details>';
 }).join('')+'</div>'+
 (clients.length>pageSize?'<div class="tools"><button class="link" id="prev" '+(page?'':'disabled')+'>← Previous</button><span class="info">Page '+(page+1)+' of '+Math.ceil(clients.length/pageSize)+'</span><button class="link" id="next" '+(pagebase+pageSize>=clients.length?'disabled':'')+'>Next →</button></div>':'');
 $('files').onclick=()=>{showUpload();topOf($('calculator'))};
 if($('clearFiles'))$('clearFiles').onclick=clearFiles;
 $('export').onclick=exportResults;$('sourceExport').onclick=exportLines;$('print').onclick=printReport;
 if($('next')){
  $('prev').onclick=()=>{page--;renderReport();topOf(current)};
  $('next').onclick=()=>{page++;renderReport();topOf(current)};
 }
 for(const b of all('[data-unlink]',current))b.onclick=()=>{
  const old=aliases[b.dataset.unlink];delete active.rules[old].alias;rerun(old);
 };
 for(const det of all('.client',current)){
  const c=clients[+det.dataset.idx];
  det.ontoggle=()=>{if(det.open&&!det.querySelector('form'))clientBody(det,c)};
  if(c.key===openKey||openKey===null&&active.sample&&c.key==='beacon studio'){
   det.open=true;clientBody(det,c);
  }
 }
}
function rerun(k){
 result=TVEngine.audit(active);
 openKey=k;
 page=Math.floor(Math.max(0,result.clients.findIndex(c=>c.key===openKey))/pageSize);
 renderReport();
 const focus=all('.client').find(el=>result.clients[+el.dataset.idx].key===openKey);
 if(focus)focus.scrollIntoView({block:'nearest'});
}
function clientBody(det,c){
 const r=ruleFor(c),node=det.querySelector('.clientbody');
 const num=(k,title,placeholder='0')=>'<label>'+title+'<input name="'+k+'" inputmode="decimal" maxlength="16" autocomplete="off" placeholder="'+esc(placeholder)+'" value="'+esc(r[k]??'')+'"></label>';
 const check=(k,title)=>'<label class="checkline"><input type="checkbox" name="'+k+'" '+(r[k]?'checked':'')+'>'+title+'</label>';
 const billOnly=c.lines.every(l=>l.kind==='bill'),timePresent=c.lines.some(l=>l.kind==='time');
 const available=billOnly?result.clients.filter(s=>s.lines.some(l=>l.kind==='time')):[];
 const linked=available.length?'<label>Link invoice name to a timesheet client<select name="alias"><option value="">Keep separate</option>'+available.map((s,i)=>'<option value="'+i+'">'+esc(s.name)+'</option>').join('')+'</select></label>':'';
 const allow=timePresent&&!c.billCount?check('noBill','I checked this period and nothing was invoiced'):'';
 const input=timePresent?'<h4>Agreement for this period</h4><p class="info">The rate override replaces every hourly rate for this client. Leave it blank to use the file or default rate.</p><div class="fields">'+num('included','Included hours')+num('carry','Rollover hours')+num('fee','Base fee ('+active.currency+')')+num('rate','Rate override',c.rate===null?'Use file':String(c.rate))+'</div>':'';
 node.innerHTML=msgs(c.issues)+msgs(c.warnings,'warning')+
 (c.timing?'<div class="timing"><strong>'+esc(timing(c))+'</strong><p>'+timingNote+'</p></div>':'')+
 (usable(c)?'<div class="ledger">'+row('Hours above allowance',hours(c.extras))+row('Expected charge',fmt(c.expected))+row('Already invoiced',fmt(c.billed))+row('Difference',fmt(c.gap))+'</div>':'')+
 '<form autocomplete="off">'+linked+input+allow+check('ignore','Exclude this client from the total')+
 '<p class="error" role="alert"></p><div class="tools"><button class="btn dark small" type="submit">Apply changes</button><button class="link undo" type="button">Reset terms</button></div></form>'+
 '<details class="traces"><summary>Source rows ('+c.lines.length+')</summary><p class="info">Time values are shown before allowances and base fees. Row numbers refer to the original CSV, including its header.</p><div class="entries"></div></details>';
 const form=node.querySelector('form');
 function apply(newRule){
  const oldRule=active.rules[c.key];
  active.rules[c.key]=newRule;
  const preview=TVEngine.audit(active);
  if(preview.issues.length){
   if(oldRule)active.rules[c.key]=oldRule;else delete active.rules[c.key];
   form.querySelector('.error').textContent=preview.issues.join('\n');return;
  }
  rerun(newRule.alias||c.key);
 }
 form.onsubmit=e=>{
  e.preventDefault();
  const entries=new FormData(form), next={};
  for(const k of ['included','carry','fee','rate'])if(entries.get(k))next[k]=entries.get(k).trim();
  next.noBill=entries.has('noBill');next.ignore=entries.has('ignore');
  if(entries.get('alias')){
   if(next.ignore){form.querySelector('.error').textContent='Either link this client or exclude it.';return}
   next.alias=available[Number(entries.get('alias'))].key;
  }
  apply(next);
 };
 node.querySelector('.undo').onclick=()=>apply({});
 let shown=0;
 function more(){
  const entries=node.querySelector('.entries');
  if(!shown)entries.innerHTML='<div class="tablebox"><table><thead><tr><th>File · Row</th><th>Date</th><th>Client</th><th>Hours</th><th>Rate</th><th>Value</th><th>Details</th></tr></thead><tbody></tbody></table></div><button class="link more">Show 50 more</button>';
  const slice=c.lines.slice(shown,shown+50);shown+=slice.length;
  entries.querySelector('tbody').insertAdjacentHTML('beforeend',slice.map(l=>{
   const time=l.kind==='time',gone=Boolean(l.ignored);
   return '<tr>'+[names[l.kind]+' · '+l.row,l.date,l.client,time&&!gone?hours(l.hours):'—',l.rate===null?'—':fmt(l.rate),gone||time&&l.rate===null?'—':fmt(l.amount),[l.afterInvoice?'After invoice date':'',l.created?'Logged '+l.created:'',l.ignored||l.status,l.note].filter(Boolean).join(' · ')].map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>';
  }).join(''));
  const next=entries.querySelector('.more');next.hidden=shown>=c.lines.length;next.onclick=more;
 }
 node.querySelector('.traces').ontoggle=e=>{if(e.target.open&&!shown)more()};
}
function exportResults(){
 const head=['Dataset','Client','Currency','Status','Worked hours','Included hours','Rollover hours','Base fee','Rate override','Hours over allowance','Expected','Invoiced','Difference','In positive total','Flags','Timing check'];
 const lines=result.clients.map(c=>{
  const r=ruleFor(c),valid=usable(c);
  return [active.sample?'Example':'Audit',c.name,active.currency,state(c),c.hours,r.included||0,r.carry||0,r.fee||0,r.rate||'',c.extras,valid?c.expected:'',valid?c.billed:'',valid?c.gap:'',valid?Math.max(0,c.gap):0,[...c.issues,...c.warnings,r.noBill?'No invoice confirmed':''].filter(Boolean).join(' | '),timing(c)];
 });
 download(active.sample?'Tallyveil-sample.csv':'Tallyveil-findings.csv',[head,...lines]);
}
function exportLines(){
 const rows=[['Dataset','Matched client','Client status','File','CSV line','Original client','Date','Entry ID','Source status','Hours','Rate','Gross line value before terms','Currency','Omitted reason','Note','Entry created','Timing flag']];
 for(const c of result.clients)for(const l of c.lines){
  const time=l.kind==='time';
  rows.push([active.sample?'Example':'Audit',c.name,state(c),names[l.kind],l.row,l.client,l.date,l.id,l.status,time&&!l.ignored?l.hours:'',l.rate??'',l.ignored||time&&l.rate===null?'':l.amount,active.currency,l.ignored,l.note,l.created,l.afterInvoice?'Logged after invoice date':'']);
 }
 download(active.sample?'Tallyveil-sample-lines.csv':'Tallyveil-source-lines.csv',rows);
}
function printReport(){
 const valid=result.clients.filter(usable);
 print((active.sample?'Sample · ':'')+'Billing review · '+active.currency,
 '<h3>Potential unbilled work &nbsp; '+(valid.length?fmt(positiveTotal()):'Pending review')+'</h3><p>'+valid.length+' of '+result.clients.length+' clients included. Only positive gaps are added.</p>'+
 result.clients.map(c=>{
  const r=ruleFor(c);
  return '<section><h3>'+esc(c.name)+' · '+state(c)+'</h3><p>'+hours(c.hours)+' worked · '+esc(r.included||0)+' included · '+esc(r.carry||0)+' rollover · Base fee '+esc(r.fee||0)+'</p>'+
  (usable(c)?'<p>Expected '+fmt(c.expected)+' · Invoiced '+fmt(c.billed)+' · Difference '+fmt(c.gap)+'</p>':'')+
  (c.timing?'<p>'+esc(timing(c))+'. '+timingNote+'</p>':'')+'<p>'+esc([...c.issues,...c.warnings].join(' '))+'</p></section>';
 }).join(''));
}
})();
