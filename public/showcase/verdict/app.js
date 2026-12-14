{
const {STEPS,GROUPS,META,coverage,expected,compare,fmt}=window.Rules;
const {PEOPLE,FIELDS,GOLDEN}=window.People;
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const COLORS=["#0a5cff","#e6261f","#00a05a","#b07a00","#7a3cff","#00838f","#c2185b"];
const KEY="credit-tester-v1";
let people,cur=0;
try{people=JSON.parse(localStorage.getItem(KEY))}catch(e){}
if(!Array.isArray(people)||!people.length)people=PEOPLE.map(p=>({...p}));
else PEOPLE.forEach(s=>{if(!people.some(p=>p.ssn===s.ssn))people.push({...s})});
people.forEach(p=>{if(!p.orig)p.orig={...p}});
const results=new Map();
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(people))}catch(e){}};
const initials=n=>n.split(/\s+/).map(w=>w[0]||"").join("").slice(0,2).toUpperCase()||"?";
const color=i=>COLORS[i%COLORS.length];
const clean=p=>{const o={};FIELDS.forEach(f=>o[f.k]=Number(p[f.k]));return o};

async function callEngine(p){
  const mode=$("engine").value,body=clean(p);
  if(mode!=="api")return window.Engine.decide(body,{bugs:mode==="bugs"});
  const r=await fetch($("apiUrl").value.trim(),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if(!r.ok)throw new Error("HTTP "+r.status);
  return (await r.json()).steps;
}
async function run(p){
  try{
    const sys=await callEngine(p);
    results.set(p,{...compare(expected(clean(p)),sys),exp:expected(clean(p)),sys});
    $("apiMsg").textContent="";
  }catch(e){
    results.delete(p);
    $("apiMsg").textContent="Couldn't reach the engine ("+e.message+"). From this hosted page, use the demo engine, or run the tester on your computer.";
  }
}
async function runAll(){for(const p of people)await run(p);draw();await record()}

const engineName=()=>{const m=$("engine").value;return m==="api"?"API "+$("apiUrl").value.trim():window.Engine.version(m==="bugs")};
const RKEY="credit-tester-runs-v1";
let runs=[],lastEv=null;
try{runs=JSON.parse(localStorage.getItem(RKEY))||[]}catch(e){}
if(!Array.isArray(runs))runs=[];
async function sha(s){try{const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")}catch(e){return "unavailable"}}
async function record(){
  const recs=people.filter(p=>results.has(p)).map(p=>{const r=results.get(p);return{name:p.name,ssn:p.ssn,tests:p.tests,inputs:clean(p),expected:r.exp,engine:r.sys,status:r.status,firstBad:r.firstBad&&{id:r.firstBad.id,label:r.firstBad.label}}});
  if(!recs.length)return;
  const fp=await sha(JSON.stringify({rules:META,engine:engineName(),records:recs}));
  const n={pass:0,warn:0,fail:0};recs.forEach(r=>n[r.status]++);
  const now=new Date();
  lastEv={when:now.toLocaleString(),fingerprint:fp,rules:META,engine:engineName(),records:recs};
  runs.push({when:now.toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}),engine:engineName(),n,fp});
  runs=runs.slice(-20);
  try{localStorage.setItem(RKEY,JSON.stringify(runs))}catch(e){}
  trust();
}

const G={total:PEOPLE.length,match:PEOPLE.filter(p=>expected(p).decision===GOLDEN[p.name]).length};
const buggy=PEOPLE.map(p=>compare(expected(p),window.Engine.decide(p,{bugs:true})));
const bugsFound=new Set(buggy.filter(c=>c.firstBad).map(c=>c.firstBad.k)).size;
const caughtBy=buggy.filter(c=>c.status!=="pass").length;
const fixOk=PEOPLE.filter(p=>compare(expected(p),window.Engine.decide(p,{bugs:false})).status==="pass").length;
$("gMatch").textContent=G.match+"/"+G.total;
$("bugCaught").textContent=bugsFound+"/3";
$("bugText").textContent="planted bugs caught, by "+caughtBy+" test people";
$("fixPass").textContent=fixOk+"/"+PEOPLE.length;
$("mDoc").textContent=META.doc;$("mVer").textContent=META.version;$("mOwn").textContent=META.owner;$("mSign").textContent=META.signoff;

function trust(){
  const cov=coverage(people),covered=cov.filter(e=>e.by.length).length;
  $("covBig").textContent=covered+" of "+cov.length;$("covTxt").textContent="rule edges tested";
  $("covRows").innerHTML=cov.map(e=>`<tr><td><b>${e.id}</b> ${esc(e.rule)}</td><td>${esc(e.edge)}</td><td class="${e.by.length?"":"gap"}">${e.by.length?esc(e.by.slice(0,3).join(", ")+(e.by.length>3?" +"+(e.by.length-3)+" more":"")):"Gap: add a person"}</td></tr>`).join("");
  const chips=[["var(--green)","Made-up data only"],["var(--amber)","Rules "+META.version+": "+META.signoff.toLowerCase()],
    [G.match===G.total?"var(--green)":"var(--red)","Self-check "+G.match+"/"+G.total],
    [covered===cov.length?"var(--green)":"var(--red)","Coverage "+covered+"/"+cov.length+" edges"]];
  $("trustChips").innerHTML=chips.map(([c,t])=>`<a class="chip" href="#trust"><i style="background:${c}"></i>${esc(t)}</a>`).join("");
  $("trend").innerHTML=runs.map(r=>{const t=r.n.pass+r.n.warn+r.n.fail||1;return `<div title="${esc(r.when)}: ${r.n.pass} pass, ${r.n.warn} wrong math, ${r.n.fail} fail"><span style="height:${r.n.pass/t*100}%;background:var(--green)"></span><span style="height:${r.n.warn/t*100}%;background:var(--amber)"></span><span style="height:${r.n.fail/t*100}%;background:var(--red)"></span></div>`}).join("");
  $("runRows").innerHTML=runs.slice(-6).reverse().map(r=>`<tr><td>${esc(r.when)}</td><td>${esc(r.engine)}</td><td>${r.n.pass} pass · ${r.n.warn} math · ${r.n.fail} fail</td><td><code>${esc(r.fp.slice(0,12))}</code></td></tr>`).join("")||'<tr><td colspan="4" class="soft">No runs yet.</td></tr>';
  const res=people.filter(p=>results.has(p)).map(p=>{const r=results.get(p),fb=r.firstBad;return{name:p.name,tests:p.tests,status:r.status,firstBad:fb,e:fb?fmt(fb.fmt,fb.e):"",s:fb?fmt(fb.fmt,fb.s):""}});
  $("sumText").textContent=window.Summary.summarize({date:lastEv?lastEv.when:"not run yet",engine:engineName(),meta:META,results:res,cov,golden:G,fingerprint:lastEv?lastEv.fingerprint:"none yet"});
}

function list(){
  $("cnt").textContent="("+people.length+")";
  $("list").innerHTML=people.map((p,i)=>{
    const st=results.get(p)?.status||"wait";
    return `<button class="pc${i===cur?" sel":""}" data-i="${i}" aria-pressed="${i===cur}"><span class="av" style="background:${color(i)}">${esc(initials(p.name))}</span><span class="t"><b>${esc(p.name)}</b><small>${esc(p.tests)}</small></span><span class="dot ${st}" aria-label="${st}"></span></button>`}).join("");
  const n={pass:0,warn:0,fail:0};results.forEach(r=>n[r.status]++);
  $("nPass").textContent=n.pass;$("nWarn").textContent=n.warn;$("nFail").textContent=n.fail;
}
function person(){
  const p=people[cur];
  $("av").textContent=initials(p.name);$("av").style.background=color(cur);
  $("nm").value=p.name;$("ssn").textContent=p.ssn;$("tests").textContent=p.tests;
  $("fields").innerHTML=FIELDS.map(f=>`<div><label for="f-${f.k}">${f.label}</label><div class="in${p.orig&&+p.orig[f.k]!==+p[f.k]?" ch":""}">${f.unit?`<span>${f.unit}</span>`:""}<input id="f-${f.k}" data-k="${f.k}" type="number" inputmode="numeric" step="1" min="0" value="${esc(p[f.k])}"></div></div>`).join("");
  $("err").textContent="";
}
function result(){
  const p=people[cur],r=results.get(p);
  if(!r){$("metro").innerHTML="";$("rows").innerHTML="";$("verdict").className="";$("verdict").textContent="Not run yet.";$("defect").hidden=true;return}
  $("metro").innerHTML=GROUPS.map((g,gi)=>{
    const rs=r.rows.filter(x=>x.group===gi),bad=rs.some(x=>!x.ok);
    const cls=!bad?"ok":r.status==="fail"?"bad":"meh";
    return `<div class="stop ${cls}"><i></i>${g}</div>`}).join("");
  const fb=r.firstBad;
  const v=$("verdict");v.className="v-"+r.status;
  v.textContent=r.status==="pass"?"Pass. All 13 steps match the rules."
    :r.status==="warn"?`Right decision, wrong math. Bad variable: ${fb.label}.`
    :`Fail. Expected “${r.exp.decision}”, engine said “${r.sys.decision}”. First bad variable: ${fb.label}.`;
  $("rows").innerHTML=r.rows.map(x=>`<tr class="${x.ok?"":"x"}${x===fb?" first":""}"><td><b>${x.label}</b>${x===fb?'<span class="flag">First bad</span>':""}<small>${x.id} · ${esc(x.rule)}</small></td><td class="n">${esc(fmt(x.fmt,x.e))}</td><td class="n">${esc(fmt(x.fmt,x.s))}</td></tr>`).join("");
  if(fb){
    $("defect").hidden=false;
    $("defText").textContent=`Title: ${p.name}: ${fb.label} is wrong (${p.tests})
Severity: ${r.status==="fail"?"High (wrong decision)":"Medium (right decision, wrong math)"}
Rule: ${fb.id}, ${META.doc} ${META.version}: ${fb.rule}
Engine: ${engineName()}
Expected: ${fmt(fb.fmt,fb.e)}
Actual:   ${fmt(fb.fmt,fb.s)}
Decision expected: ${r.exp.decision}
Decision actual:   ${r.sys.decision}
Inputs: ${FIELDS.map(f=>f.label+" "+(f.unit||"")+p[f.k]).join(", ")}
Test person: ${p.name}, SSN ${p.ssn} (test data)`;
  }else $("defect").hidden=true;
}
function walk(){
  const p=people[0],e=expected(clean(p));
  $("walkName").textContent=p.name;
  const L=[["DTI: $"+p.monthlyDebt.toLocaleString()+" ÷ $"+p.monthlyIncome.toLocaleString(),fmt("pct",e.dti)],
    ["Cutoffs hit",e.knockout],
    ["Score "+p.creditScore,e.scorePts+" pts"],
    ["Usage: $"+p.cardBalance.toLocaleString()+" ÷ $"+p.currentLimit.toLocaleString()+" = "+fmt("pct",e.usage),e.usagePts+" pts"],
    [p.onTimeMonths+" on-time months",e.onTimePts+" pts"],
    ["Income $"+p.monthlyIncome.toLocaleString()+"/mo",e.incomePts+" pts"],
    ["Total",e.points+" pts → "+fmt("inc",e.increasePct)],
    ["$"+p.currentLimit.toLocaleString()+" × "+(1+e.increasePct/100).toFixed(2),fmt("money",e.rawLimit)],
    ["Cap: 3 × $"+p.monthlyIncome.toLocaleString(),fmt("money",e.cap)],
    ["Decision",e.decision]];
  $("walk").innerHTML=L.map(([a,b])=>`<div><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join("");
}
// ---- Business rules document and "Try changing the math"
const St=window.Strategy,RULES0=window.Rules.RULES;
let draft=JSON.parse(JSON.stringify(RULES0));
const isEdited=()=>St.PARAMS.some(q=>St.getParam(draft,q)!==St.getParam(RULES0,q));
function buildDoc(){
  const R=St.normalize(draft),p=people[cur]||people[0],ed=isEdited();
  const meta=ed?{...META,version:META.version+" + your edits",signoff:"Draft: not signed off"}:META;
  return St.strategyDoc(R,meta,{person:{...clean(p),name:p.name},result:expected(clean(p),R)});
}
function drawDoc(){
  $("doc").innerHTML=St.toHtml(buildDoc());
  const ed=isEdited();
  $("docState").textContent=ed?"Draft with your edits (not signed off)":"Rules "+META.version+": "+META.signoff.toLowerCase();
  $("docState").className="pill "+(ed?"p-red":"p-amber");
  const rows=St.whatChanges(people.map(p=>({...clean(p),name:p.name})),RULES0,St.normalize(draft),expected);
  const n={approved:0,declined:0,changed:0};rows.forEach(r=>{if(r.kind!=="same")n[r.kind]++});
  const moved=n.approved+n.declined+n.changed;
  $("chgSum").textContent=!ed?"No edits yet. Change a number on the left.":moved?moved+" of "+rows.length+" decisions change: "+n.approved+" newly approved, "+n.declined+" newly declined, "+n.changed+" different limit or reason.":"Your edits don't change any of the "+rows.length+" decisions. Add a test person near the new edge to prove it.";
  const show=ed?rows.filter(r=>r.kind!=="same").concat(rows.filter(r=>r.kind==="same")):rows;
  $("chgRows").innerHTML=show.map(r=>`<tr class="k-${r.kind}"><td>${esc(r.name)}</td><td>${esc(r.before)}</td><td>${r.kind==="same"?'<span class="soft">Same</span>':"<b>"+esc(r.after)+"</b>"}</td></tr>`).join("");
}
function mathForm(){
  const groups=[];St.PARAMS.forEach((q,i)=>{let g=groups.find(x=>x.name===q.group);if(!g)groups.push(g={name:q.group,items:[]});g.items.push(i)});
  const input=i=>{const q=St.PARAMS[i],v=St.getParam(draft,q),o=St.getParam(RULES0,q);
    return `${q.unit==="$"?"$":""}<input type="number" inputmode="decimal" min="0" step="any" data-i="${i}" value="${v}" aria-label="${esc(q.group+": "+(q.label||"increase"))}" class="${v!==o?"ch":""}">${q.unit==="%"?"%":""}`};
  $("mathForm").innerHTML=groups.map(g=>{let h="",skip=-1;
    g.items.forEach((i,j)=>{if(i===skip)return;const q=St.PARAMS[i];
      if(q.pair){const nx=g.items[j+1],qn=St.PARAMS[nx];skip=nx;h+=`<div class="mline">${esc(q.label)} ${input(i)} ${esc(q.pair)}${q.pair.endsWith("+")?"":" "}${input(nx)} ${esc(qn.label)}</div>`}
      else h+=`<div class="mline">${esc(q.label)} ${input(i)}</div>`});
    return `<fieldset><legend>${esc(g.name)}</legend>${h}</fieldset>`}).join("");
}
$("mathForm").addEventListener("input",e=>{
  const i=e.target.dataset.i;if(i===undefined)return;const q=St.PARAMS[+i];
  try{draft=St.setParam(draft,q,e.target.value);e.target.classList.remove("bad");$("mathErr").textContent="";
    e.target.classList.toggle("ch",St.getParam(draft,q)!==St.getParam(RULES0,q));drawDoc()}
  catch(err){e.target.classList.add("bad");$("mathErr").textContent=q.group+": "+err.message+"."}
});
$("mathReset").onclick=()=>{draft=JSON.parse(JSON.stringify(RULES0));$("mathErr").textContent="";mathForm();drawDoc()};
const download=(name,type,text)=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
const docName=()=>"credit-line-increase-strategy-"+META.version+(isEdited()?"-draft":"");
$("dlMd").onclick=()=>download(docName()+".md","text/markdown",St.toMarkdown(buildDoc()));
$("dlDoc").onclick=()=>{const d=buildDoc();download(docName()+".doc","application/msword",`<html><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>body{font-family:Calibri,Arial,sans-serif}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px;text-align:left}code{font-family:Consolas,monospace}</style></head><body>${St.toHtml(d)}</body></html>`)};

function draw(){list();result();trust();drawDoc()}

function envSection(){
  const {ENVS,SMOKE,healthCheck,parity}=window.Envs;
  const matrix=Object.fromEntries(PEOPLE.map(p=>[p.name,{}]));
  $("envCards").innerHTML=ENVS.map(e=>{
    const hc=healthCheck(e,window.Engine.health(e.id,e.config));
    const ppl=e.smokeOnly?PEOPLE.filter(p=>SMOKE.includes(p.name)):PEOPLE;
    const issues=[];let pass=0;
    ppl.forEach(p=>{const sys=window.Engine.decide(p,e.config),c=compare(expected(p),sys);
      matrix[p.name][e.id]={decision:sys.decision,status:c.status};
      if(c.status==="pass")pass++;else issues.push(p.name+": "+c.firstBad.label.toLowerCase()+" wrong")});
    hc.filter(x=>!x.ok).forEach(x=>issues.unshift(x.k==="version"?"Running version "+x.got+", should be "+x.want:"DTI cutoff "+Math.round(x.got*100)+"%, should be "+Math.round(x.want*100)+"%"));
    const v=hc.find(x=>x.k==="version").got,d=hc.find(x=>x.k==="dtiCutoff").got;
    return `<div class="env ${issues.length?"no":"ok"}"><h3><span>${esc(e.name)}</span><span class="pill ${issues.length?"p-red":"p-green"}">${issues.length?"Not ready":"Ready"}</span></h3>
      <dl class="kv"><dt>Version</dt><dd>${esc(v)}</dd><dt>DTI cutoff</dt><dd>${Math.round(d*100)}%</dd><dt>Tests</dt><dd>${pass} of ${ppl.length} pass${e.smokeOnly?" (smoke set)":""}</dd></dl>
      ${issues.length?`<ul>${issues.map(i=>`<li>${esc(i)}</li>`).join("")}</ul>`:""}</div>`}).join("");
  $("mxHead").innerHTML="<th>Person</th>"+ENVS.map(e=>`<th>${esc(e.name)}</th>`).join("");
  $("mxRows").innerHTML=parity(matrix).map(r=>`<tr class="${r.agree?"":"split"}"><td>${esc(r.name)}</td>${ENVS.map(e=>{const c=r.decisions[e.id];
    return c?`<td class="${c.status==="pass"?"c-ok":"c-no"}" title="${esc(c.decision)}">${c.status==="pass"?"✓":"✗"}</td>`:'<td class="soft" title="Not run in prod">–</td>'}).join("")}</tr>`).join("");
}

$("list").addEventListener("click",e=>{const b=e.target.closest(".pc");if(!b)return;cur=+b.dataset.i;person();draw()});
let t;
$("fields").addEventListener("input",e=>{
  const k=e.target.dataset.k;if(!k)return;
  const v=e.target.value,n=Number(v);
  if(v===""||!Number.isFinite(n)||n<0||((k==="monthlyIncome"||k==="currentLimit")&&n===0)){$("err").textContent="Enter a number of 0 or more"+((k==="monthlyIncome"||k==="currentLimit")?", above 0 for this field":"")+".";return}
  $("err").textContent="";people[cur][k]=n;save();
  e.target.parentElement.classList.toggle("ch",+people[cur].orig[k]!==n);
  clearTimeout(t);t=setTimeout(async()=>{await run(people[cur]);draw()},200);
});
$("nm").addEventListener("input",()=>{people[cur].name=$("nm").value||"Unnamed";save();$("av").textContent=initials(people[cur].name);list()});
$("reset").onclick=async()=>{const p=people[cur];Object.assign(p,{...p.orig,orig:p.orig});save();person();await run(p);draw()};
$("copy").onclick=async()=>{const s=people[cur],n=people.length;const p={...s,name:s.name+" copy",ssn:"900-"+String(10+n*3%90).padStart(2,"0")+"-"+String(1000+n*137%9000),tests:"Your new case: "+s.tests};delete p.orig;p.orig={...p};people.push(p);cur=people.length-1;save();person();await run(p);draw()};
$("del").onclick=()=>{if(people.length<2){$("err").textContent="Keep at least one person.";return}results.delete(people[cur]);people.splice(cur,1);cur=Math.max(0,cur-1);save();person();draw()};
$("engine").onchange=()=>{$("apiUrl").hidden=$("engine").value!=="api";results.clear();if($("engine").value!=="api"||$("apiUrl").value.trim())runAll();else{$("apiMsg").textContent="Type your engine's address, then press Run all tests.";draw()}};
$("runAll").onclick=runAll;
const copyBtn=(id,get)=>{const b=$(id),lab=b.textContent;b.onclick=async()=>{try{await navigator.clipboard.writeText(get());b.textContent="Copied"}catch(e){b.textContent="Copy failed"}setTimeout(()=>b.textContent=lab,1500)}};
copyBtn("copyDef",()=>$("defText").textContent);
copyBtn("copyApi",()=>$("apiDoc").textContent);
copyBtn("copySum",()=>$("sumText").textContent);
copyBtn("copyEv",()=>lastEv?JSON.stringify(lastEv,null,2):"Run the tests first.");
copyBtn("copyGold",()=>[["Name","SSN","What it tests",...FIELDS.map(f=>f.label),"Hand-checked decision"].join("\t"),...PEOPLE.map(p=>[p.name,p.ssn,p.tests,...FIELDS.map(f=>p[f.k]),GOLDEN[p.name]].join("\t"))].join("\n"));
if(location.protocol.startsWith("http")&&location.hostname==="localhost")$("apiUrl").value=location.origin+"/api/decide";
const start=people.findIndex(p=>p.name==="Dev Shah");cur=start<0?0:start;
mathForm();person();walk();envSection();runAll();
}
