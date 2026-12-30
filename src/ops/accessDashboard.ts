export const ACCESS_HTML=String.raw`
<section class="tab" id="tab-access">
  <style>
    #tab-access { min-width:0;grid-template-columns:minmax(0,1fr) }
    #tab-access .spacer {margin-left:auto}
    #tab-access .tools,#accessDialog .tools {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    #tab-access input,#accessDialog input {min-width:0;max-width:100%}
    #accessFilter {flex:1 1 190px}
    #accessRows td {font-size:14px}
    #accessRows tr:hover {background:var(--bg)}
    #accessRows .label {background:none;color:var(--text);text-align:left;white-space:normal;padding:0;overflow-wrap:anywhere}
    #accessRows .label:hover {text-decoration:underline}
    #accessRows .track {height:4px;width:100%;min-width:72px;border-radius:3px;background:var(--line);margin-top:5px;overflow:hidden}
    #accessRows .track span {display:block;background:var(--ok);height:100%}
    #accessDialog {width:min(640px,94vw);max-height:90vh;overflow:auto;padding:22px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--text)}
    #accessDialog::backdrop {background:rgba(10,15,20,.45)}
    #accessDialog h2 {margin:0;font-size:19px;overflow-wrap:anywhere}
    #accessDialog h3 {font-size:14px;margin:18px 0 6px}
    #accessDialog .mono {overflow-wrap:anywhere}
    #accessDialog .amount {color:var(--ok);font-size:24px;font-weight:650}
    #accessDialog button:disabled,#tab-access button:disabled {opacity:.5;cursor:wait}
    #accessDialog .notice {border-top:1px solid var(--line);margin-top:16px;padding-top:12px}
    #accessDialog .history {max-height:175px;overflow:auto;font-size:13px}
    #accessDialog .history div {padding:5px 0;border-top:1px solid var(--line)}
    #accessDialog .danger {color:var(--bad)}
    #accessPlain {user-select:all;letter-spacing:.04em;font-size:14px;padding:8px 0}
    #accessTable {min-width:720px}
    #accessTable th {white-space:nowrap}
    #accessMetrics .card {padding:15px 18px}
    @media(max-width:760px){
      #accessMetrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
      #accessMetrics .big{font-size:20px;overflow-wrap:anywhere}
      #tab-access .card{padding:12px} #accessDialog{padding:16px}
      #accessTable{min-width:0} #accessTable th,#accessRows td{padding:8px 4px;font-size:12px}
      #accessTable :is(td,th):is(:nth-child(3),:nth-child(4),:nth-child(5)){display:none}
      #accessRows .track{min-width:36px} #accessFilter{flex-basis:130px}
    }
  </style>
  <div class="tools">
    <strong style="font-size:18px">이용 코드와 토큰</strong>
    <span class="spacer"></span>
    <input aria-label="사용량 조회 월" type="month" id="accessMonth">
    <button class="ghost" id="accessReload">새로고침</button>
    <button id="accessIssue">코드 발급</button>
  </div>
  <div id="accessMetrics" class="row"></div>
  <div class="card" style="min-width:0">
    <div class="tools">
      <input type="search" id="accessFilter" placeholder="코드 이름 또는 기기 ID 검색" aria-label="코드 검색">
      <select id="accessState" aria-label="상태"><option value="">전체 상태</option><option>연결됨</option><option>미연결</option><option>중지</option></select>
      <span class="sub" role="status" id="accessMsg"></span>
    </div>
    <div class="scroll">
      <table id="accessTable">
        <thead><tr><th>코드 이름</th><th>현재 상태</th><th>현재 기기</th><th class="num">사용</th><th class="num">지급·회수</th><th class="num">잔액</th><th></th></tr></thead>
        <tbody id="accessRows"></tbody>
      </table>
    </div>
    <p class="sub" id="accessNote"></p>
  </div>
  <dialog id="accessDialog" aria-labelledby="accessTitle">
    <div class="tools"><h2 id="accessTitle"></h2><span class="spacer"></span><button class="ghost" id="accessClose">닫기 ✕</button></div>
    <div id="accessDetails"></div>
    <p id="accessFeedback" role="status"></p>
  </dialog>
</section>`;

export const ACCESS_SCRIPT=String.raw`
const accessGo=(()=>{
  const dialog=$('accessDialog'), details=$('accessDetails'), feedback=$('accessFeedback');
  const fmt=n=>Number(n).toLocaleString('ko-KR',{maximumFractionDigits:6});
  const when=iso=>new Date(iso).toLocaleString("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"short",timeStyle:"short"});
  const state=c=>c.revoked?"중지":c.installation?"연결됨":"미연결";
  const signed=n=>(n>0?"+":"")+fmt(n);
  const status=c=>pill(state(c),c.revoked?'bad':c.installation?'ok':'warn');
  let model, selected, sequence=0, busy=false, clearTimer;
  const request=async(path,body)=>{
    const res=await fetch('/v1/admin/access-codes'+path,{
      method:body?'POST':'GET',cache:'no-store',
      headers:{'X-Beta-Admin-Token':token,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined
    });
    const data=await res.json().catch(()=>null);
    if(!res.ok) throw Error(data?.message||'요청을 처리하지 못했습니다. 새로고침 후 확인해 주세요.');
    return data;
  };
  function draw(){
    if(!model) return;
    const q=$('accessFilter').value.trim().toLowerCase(), filter=$('accessState').value;
    const rows=model.codes.filter(c=>(!filter||state(c)===filter)&&
      [c.label,c.installation,...c.devices.map(d=>d.device)].some(s=>s&&s.toLowerCase().includes(q)));
    $('accessMsg').textContent=rows.length+'개 표시';
    $('accessRows').innerHTML=rows.map(c=>{
      const pct=Math.min(100,Math.max(0,100*c.remaining/Math.max(model.monthly+c.adjustment,0.000001)));
      return '<tr><td><button class="label" data-access="'+c.id+'">'+esc(c.label)+'</button></td><td>'+status(c)+'</td>'+
        '<td>'+(c.installation?esc(c.os||'기기')+' <span class="mono">'+esc(c.installation.slice(-8))+'</span>':'—')+'</td>'+
        '<td class="num">'+fmt(c.used)+'</td><td class="num">'+signed(c.adjustment)+'</td>'+
        '<td class="num"><strong>'+fmt(c.remaining)+'</strong><div class="track"><span style="width:'+pct+'%;'+(c.remaining<10?'background:var(--warn)':'')+'"></span></div></td>'+
        '<td class="num"><button class="ghost" data-access="'+c.id+'" aria-label="'+esc(c.label)+' 관리">관리</button></td></tr>';
    }).join('')||'<tr><td colspan="7" class="empty">조건에 맞는 코드가 없습니다.</td></tr>';
  }
  async function loadCodes(month,strict=false){
    const ticket=++sequence;
    $('accessMsg').textContent='불러오는 중…';
    try {
      const data=await request(month?'?month='+encodeURIComponent(month):'');
      if(ticket!==sequence)return;
      model=data;
      $('accessMonth').value=data.period;
      $('accessMonth').max=data.current;
      const codes=data.codes, total=k=>codes.reduce((n,c)=>n+c[k],0);
      $('accessMetrics').innerHTML=[['발급 코드',codes.length+'개'],['연결 기기',codes.filter(c=>c.installation&&!c.revoked).length+'대'],
        ['사용 토큰',fmt(total('used'))],['예상 API 비용',fmt(Math.round(total('costKrw')))+'원']].map(([title,value])=>
        '<div class="card"><div class="sub">'+title+'</div><div class="big">'+value+'</div></div>').join('');
      $('accessNote').textContent='매월 1일 0시(한국 시간)에 코드당 '+data.monthly+'토큰으로 초기화됩니다. 잔액과 조정분은 이월되지 않습니다. 1토큰 ≈ '+data.krwPerToken+'원 · 1달러 = '+fmt(data.usdKrw)+'원. 기기와 상태는 현재 기준입니다.';
      draw();
    } catch(err){
      $('accessMsg').textContent=err.message;
      if(model)$('accessMonth').value=model.period;
      if(strict)throw err;
    }
  }
  function hideCode(){
    clearTimeout(clearTimer);
    if($('accessPlain'))$('accessPlain').textContent='';
    if($('accessCopy'))$('accessCopy').hidden=true;
  }
  function open(id){
    hideCode();
    selected=id;
    feedback.textContent='';
    const c=model?.codes.find(row=>row.id===id);
    $('accessTitle').textContent=c?c.label:'이용 코드 발급';
    if(!dialog.open)dialog.showModal();
    if(!c){
      details.innerHTML='<p>새 코드는 한 기기에서만 사용할 수 있습니다.</p><div class="tools"><input id="accessName" maxlength="64" placeholder="코드 이름" aria-label="코드 이름"><button data-cmd="issue">발급</button></div>';
      $('accessName').focus();
      return;
    }
    details.innerHTML='<p>'+status(c)+' <span class="sub">'+(c.installation?esc(c.os)+' · v'+esc(c.version)+' · 최근 접속 '+esc(when(c.lastSeen)):'연결된 기기가 없습니다.')+'</span></p>'+
      (c.installation?'<p class="mono">'+esc(c.installation)+'</p>':'')+
      '<div class="tools"><input style="flex:1" id="accessName" maxlength="64" aria-label="코드 이름" value="'+esc(c.label)+'"><button class="ghost" data-cmd="label">이름 저장</button>'+
      (c.managed&&!c.revoked?'<button class="ghost" data-cmd="reveal">코드 보기</button>':'')+'</div>'+
      '<div class="tools"><span id="accessPlain" class="mono"></span><button class="ghost" id="accessCopy" data-cmd="copy" hidden>복사</button></div>'+
      '<div class="detail"><div class="sub">'+esc(model.period)+' 잔액</div><div class="amount">'+fmt(c.remaining)+' 토큰</div>'+
      '<div class="sub">기본 '+model.monthly+' · 조정 '+signed(c.adjustment)+' · 사용 '+fmt(c.used)+' · 정산 대기 '+fmt(c.held)+'</div>'+
      (model.period===model.current?'<div class="tools" style="margin-top:12px"><input type="number" min="0.000001" max="100000" step="any" placeholder="토큰 수량" aria-label="토큰 수량" id="accessDelta" style="flex:1"><button data-cmd="grant">추가 지급</button><button class="ghost danger" data-cmd="take">회수</button></div>':'<p class="sub">이번 달을 선택하면 잔액을 조정할 수 있습니다.</p>')+'</div>'+
      '<h3>기기별 사용량 · '+esc(model.period)+'</h3>'+
      (c.devices.length?c.devices.map(d=>'<div class="notice"><div class="mono">'+esc(d.device||'삭제한 기기')+'</div>'+esc(d.os||'')+' · '+d.calls+'회 · <b>'+fmt(d.used)+' 토큰</b> · 약 '+fmt(d.costKrw)+'원</div>').join(''):'<p class="sub">이 달에 정산된 AI 호출이 없습니다.</p>')+
      '<div class="tools notice">'+(c.installation?'<button class="ghost" data-cmd="unbind">기기 연결 해제</button>':'')+
      (c.revoked?'<button class="ghost" data-cmd="enable">사용 재개</button>':'<button class="ghost danger" data-cmd="revoke">사용 중지</button>')+'</div>'+
      '<p class="sub">기기를 바꾸려면 연결 해제 후 새 기기에서 같은 코드를 입력하세요. 잔액은 유지됩니다.</p>'+
      '<details><summary>관리 이력 · 최근 50건</summary><div class="history" id="accessHistory">불러오는 중…</div></details>';
    const names={issue:'발급',label:'이름 변경',adjust:'잔액 조정',revoke:'사용 중지',enable:'사용 재개',unbind:'연결 해제',redeem:'기기 등록',reveal:'코드 열람'};
    const history=$('accessHistory');
    request('/'+id+'/history').then(items=>{
      history.innerHTML=items.map(e=>'<div>'+esc(when(e.occurred_at))+' · '+esc(e.reviewer)+' · '+esc(names[e.action]||e.action)+(e.delta?' '+signed(e.delta):'')+(e.installation_id?' · '+esc(e.installation_id.slice(-8)):'')+'</div>').join('');
    }).catch(err=>history.textContent=err.message);
  }
  async function command(action){
    if(busy)return;
    const c=model?.codes.find(row=>row.id===selected);
    const payload={action,id:selected,installation:c?.installation};
    if(action==='issue'||action==='label'){
      payload.label=$('accessName').value.trim();
      if(!payload.label)throw Error('코드 이름을 입력해 주세요.');
    }
    if(action==='grant'||action==='take'){
      const amount=Number($('accessDelta').value);
      if(!Number.isFinite(amount)||amount<0.000001||amount>100000)throw Error('유효한 수량을 입력해 주세요.');
      if(!confirm(c.label+'에 '+fmt(amount)+'토큰을 '+(action==='take'?'회수':'지급')+'할까요?'))return;
      Object.assign(payload,{action:'adjust',delta:action==='take'?-amount:amount,period:model.period,key:crypto.randomUUID()});
    }
    if(action==='unbind'||action==='revoke'||action==='enable'){
      const msg={unbind:'기존 기기의 이용이 즉시 종료됩니다. 연결을 해제할까요?',revoke:'기기 연결을 해제하고 이 코드의 사용을 중지할까요?',enable:'다시 등록할 수 있도록 코드를 활성화할까요?'};
      if(!confirm(c.label+' · '+msg[action]))return;
    }
    busy=true;
    const buttons=[...dialog.querySelectorAll('button')];
    buttons.forEach(b=>b.disabled=true);
    feedback.className='sub';
    feedback.textContent='처리 중…';
    try{
      if(action==='copy'){
        await navigator.clipboard.writeText($('accessPlain').textContent);
        feedback.textContent='코드를 복사했습니다.';
        hideCode();return;
      }
      const result=await request('',payload);
      if(!dialog.open)return;
      if(action==='reveal'){
        $('accessPlain').textContent=result.code;
        $('accessCopy').hidden=false;
        feedback.textContent='30초 후 코드를 숨깁니다.';
        clearTimeout(clearTimer);clearTimer=setTimeout(hideCode,30000);return;
      }
      await loadCodes(action==='issue'?'':model.period,true);
      if(dialog.open)open(result.id||selected);
      feedback.textContent='저장했습니다.';
    }finally{busy=false;buttons.forEach(b=>b.disabled=false)}
  }
  $('accessRows').onclick=e=>{const btn=e.target.closest('[data-access]');if(btn)open(btn.dataset.access)};
  details.onclick=e=>{const cmd=e.target.closest('[data-cmd]');if(cmd)command(cmd.dataset.cmd).catch(err=>{feedback.className='err';feedback.textContent=err.message})};
  $('accessIssue').onclick=()=>open(null);
  $('accessClose').onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  dialog.onclose=()=>{hideCode();details.replaceChildren();selected=null};
  $('accessFilter').oninput=draw;$('accessState').onchange=draw;
  $('accessMonth').onchange=$('accessReload').onclick=()=>loadCodes($('accessMonth').value);
  return ()=>loadCodes($('accessMonth').value);
})();`;
