'use strict';
const C=SmartCore;
const $=id=>document.getElementById(id);
const storage='smart-up.tasks.v1';
const native=location.origin==='http://127.0.0.1:48371' && new URLSearchParams(location.hash.slice(1)).has('desktop');
const bridgeKey=new URLSearchParams(location.hash.slice(1)).get('desktop');
const selected=new Set();
let tasks=[], storageReady=true, token='', expires=0, googleClient;
let shownMonth=C.today().slice(0,7), chosenDay='', activeFilter='all';
let widgetPending=false, widgetSync=null;
try {
  const saved=JSON.parse(localStorage.getItem(storage)||'[]');
  if(!Array.isArray(saved)) throw Error();
  tasks=saved;
} catch {storageReady=false; status('업무 저장소를 열 수 없습니다. 브라우저 저장소 설정을 확인해 주세요.');}
let cloudJournal;
try{if(storageReady){cloudJournal=SmartSync.create(localStorage,tasks,()=>crypto.randomUUID());tasks=cloudJournal.tasks();}}
catch{storageReady=false;status('동기화 저장소를 읽을 수 없어 저장을 중지했습니다. 기존 데이터는 유지됩니다.');}
const names=()=> $('names').value;
function status(message){$('status').textContent=message;}
function googleStatus(message,error=false){
  const notice=$('googleStatus');
  notice.textContent=message;notice.hidden=!message;notice.classList.toggle('google-error',error);
}
function element(tag,text,className){
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(className) node.className=className;
  return node;
}
function button(text,action){const b=element('button',text);b.type='button';b.onclick=action;return b;}
function save(next){
  if(!storageReady) throw Error('업무 저장소를 열 수 없어 저장할 수 없습니다.');
  try {next=cloudJournal.capture(tasks,next);localStorage.setItem(storage,JSON.stringify(next));}
  catch {throw Error('자동 저장에 실패했습니다. 브라우저 저장 공간과 권한을 확인해 주세요.');}
  tasks=next;render();
  syncWidget();
  queueCloud();
}
function safe(action){return (...args)=>{try{action(...args);}catch(e){status(e.message);}};}
function add(items){
  const keys=new Set(tasks.map(C.key)), next=[...tasks];
  let skipped=0;
  for(const item of items){
    const task=C.clean(item);
    if(!task.title) continue;
    if(keys.has(C.key(task))){skipped++;continue;}
    keys.add(C.key(task));
    next.push({...task,id:crypto.randomUUID?.()||Date.now()+'-'+Math.random(),done:false});
  }
  const added=next.length-tasks.length;
  if(added) save(next);
  return added+'건 자동 저장 · 중복 '+skipped+'건 제외'+(!added&&!skipped?' · 업무를 찾지 못했습니다.':'');
}
function needs(t){return !C.dayOf(t)||(t.date&&t.end&&!t.start);}
function taskTag(task){
  const key=C.categoryKey(task.category);
  return element('span',C.categories[key].label,'category category-'+key);
}
function selectDate(date){
  shownMonth=date.slice(0,7);chosenDay=date;activeFilter='date';render();
}
function selectFilter(filter){activeFilter=filter;render();}
$('taskTabs').onclick=e=>{
  const tab=e.target.closest('[role=tab]');
  if(tab)selectFilter(tab.dataset.filter);
};
$('taskTabs').onkeydown=e=>{
  const tabs=[...$('taskTabs').querySelectorAll('[role=tab]:not([hidden])')];
  const index=tabs.indexOf(e.target);
  if(index<0||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  selectFilter(tabs[next].dataset.filter);tabs[next].focus();
};
function renderMonth(today){
  const [year,month]=shownMonth.split('-');
  $('monthTitle').textContent=year+'년 '+Number(month)+'월';
  $('googleMonth').href=C.googleMonth({start:{date:chosenDay&&chosenDay.startsWith(shownMonth)?chosenDay:today.startsWith(shownMonth)?today:shownMonth+'-01'}});
  const itemsByDay=new Map();
  for(const task of tasks){
    for(const date of new Set([task.date,task.deadline].filter(Boolean))){
      if(!itemsByDay.has(date))itemsByDay.set(date,[]);
      itemsByDay.get(date).push(task);
    }
  }
  const headings=[...'일월화수목금토'].map(label=>element('span',label,'weekday'));
  const cells=C.monthDays(shownMonth).map(date=>{
    const items=itemsByDay.get(date)||[];
    const cell=element('div',undefined,'month-day');
    const create=()=>{
      selectDate(date);
      $('monthGrid').querySelector('[data-date="'+date+'"] .day-number').focus({preventScroll:true});
      register([{id:crypto.randomUUID?.()||Date.now()+'-'+Math.random(),title:'',date}],true);
    };
    cell.onclick=e=>{if(!e.target.closest('button'))create();};
    cell.dataset.date=date;
    cell.classList.toggle('outside',!date.startsWith(shownMonth));
    cell.classList.toggle('current',date===today);
    cell.classList.toggle('chosen',date===chosenDay);
    const number=button(String(Number(date.slice(8))),create);number.className='day-number';
    if(date===today)number.setAttribute('aria-current','date');
    number.setAttribute('aria-label',date+' 새 일정 · 업무 '+items.length+'건');cell.append(number);
    for(const task of items.slice(0,2)){
      const prefix=task.deadline===date&&task.date!==date?'마감 · ':'';
      const entry=button(prefix+task.title,()=>edit(task));
      entry.className='month-entry category-'+C.categoryKey(task.category)+(task.done?' is-done':'');
      entry.title=prefix+task.title;cell.append(entry);
    }
    if(items.length>2){
      const more=button('+'+(items.length-2)+'건',()=>{selectDate(date);$('daySummary').querySelector('button')?.focus();});
      more.className='month-more';more.setAttribute('aria-label',date+' 업무 '+items.length+'건 모두 보기');cell.append(more);
    }
    return cell;
  });
  $('monthGrid').replaceChildren(...headings,...cells);
  const summary=$('daySummary');summary.hidden=!chosenDay||!chosenDay.startsWith(shownMonth);
  summary.replaceChildren();
  if(!summary.hidden){
    const items=itemsByDay.get(chosenDay)||[];
    summary.append(element('h3',chosenDay+' 업무 · '+items.length+'건'));
    if(!items.length)summary.append(element('p','이 날짜의 업무가 없습니다.','hint'));
    for(const task of items){
      const line=element('div',undefined,'summary-item');
      const title=button((task.deadline===chosenDay&&task.date!==chosenDay?'마감 · ':'')+task.title,()=>edit(task));
      title.className='summary-edit';line.append(taskTag(task),title);
      summary.append(line);
    }
  }
}
$('prevMonth').onclick=()=>{shownMonth=C.shift(shownMonth+'-01',-1).slice(0,7);renderMonth(C.today());};
$('nextMonth').onclick=()=>{shownMonth=C.shift(shownMonth+'-01',32).slice(0,7);renderMonth(C.today());};
$('currentMonth').onclick=()=>{const today=C.today();shownMonth=today.slice(0,7);renderMonth(today);};
function render(){
  const day=C.today(), monday=C.shift(day,-C.weekday(day)), sunday=C.shift(monday,6), limit=C.shift(day,3);
  const filters={all:t=>true,date:t=>C.onDay(t,chosenDay),today:t=>!t.done&&C.onDay(t,day),soon:t=>!t.done&&t.deadline&&t.deadline<=limit,
    week:t=>!t.done&&[t.date,t.deadline].some(d=>d>=monday&&d<=sunday),review:needs,done:t=>t.done};
  $('today').textContent=new Intl.DateTimeFormat('ko-KR',{dateStyle:'full',timeZone:C.TZ}).format(new Date());
  renderMonth(day);
  $('tab-date').hidden=!chosenDay;
  $('tab-date').textContent=chosenDay||'선택한 날짜';
  for(const tab of $('taskTabs').querySelectorAll('[role=tab]')){
    const current=tab.dataset.filter===activeFilter;
    tab.setAttribute('aria-selected',String(current));tab.tabIndex=current?0:-1;
  }
  $('list').setAttribute('aria-labelledby','tab-'+activeFilter);
  $('stats').replaceChildren(...[['오늘 할 일','today'],['마감 임박 · 지연','soon'],['이번 주 업무','week']].map(([label,f])=>{
    const b=button(label,()=>selectFilter(f));
    b.append(element('strong',tasks.filter(filters[f]).length+'건'));return b;
  }));
  const visible=tasks.filter(filters[activeFilter]).sort((a,b)=>(C.dayOf(a)||'9999').localeCompare(C.dayOf(b)||'9999')||(a.start||a.deadlineTime).localeCompare(b.start||b.deadlineTime));
  const list=$('list');list.replaceChildren();
  if(!visible.length) list.append(element('p','이 보기에 표시할 업무가 없습니다.','hint'));
  let previous=null;
  for(const t of visible) {
    const dayLabel=(activeFilter==='date'?chosenDay:C.dayOf(t))||'날짜 확인 필요';
    if(dayLabel!==previous){list.append(element('h3',dayLabel,'day'));previous=dayLabel;}
    const row=element('article',undefined,'task'+(t.done?' done':''));
    const title=element('h3',t.title);title.append(' ',taskTag(t));row.append(title);
    const detail=[t.date&&'업무일 '+t.date+(t.start?' · '+t.start+(t.end?'–'+t.end:''):''),t.deadline&&'마감 '+t.deadline+(t.deadlineTime?' '+t.deadlineTime:''),t.issue&&'시행일 '+t.issue,
      t.location&&'장소 '+t.location,t.owner&&'담당 '+t.owner,t.link&&'링크 '+t.link].filter(Boolean).join('\n');
    if(detail)row.append(element('p',detail));
    const content=C.taskContent(t);
    if(content){
      const notes=element('div',undefined,'task-notes');
      const body=element('div',content,'task-notes-body');
      body.tabIndex=0;body.setAttribute('aria-label','업무 내용');
      notes.append(element('strong','내용'),body);row.append(notes);
    }
    if(needs(t))row.append(element('p','날짜 또는 시작 시각 확인 필요','tag'));
    if(t.calendarResult)row.append(element('p',t.calendarResult,'hint'));
    const controls=element('div',undefined,'bar');
    const label=element('label'), check=element('input');check.type='checkbox';check.checked=selected.has(t.id);
    check.onchange=()=>check.checked?selected.add(t.id):selected.delete(t.id);
    label.append(check,' 선택');
    controls.append(label,button(t.done?'완료 취소':'완료',safe(()=>update(t.id,{done:!t.done}))),button('수정',()=>edit(t)),
      button('삭제',()=>modal('업무 삭제',element('p',t.title),()=>{save(tasks.filter(x=>x.id!==t.id));selected.delete(t.id);status('업무를 삭제했습니다.');},'삭제')),
      button('캘린더 등록',()=>register([t])));
    row.append(controls);list.append(row);
  }
}
function update(id,changes){save(tasks.map(t=>t.id===id?{...t,...changes}:t));}
function modal(title,body,action,label='확인'){
  $('modalTitle').textContent=title;$('modalBody').replaceChildren(body);$('modalStatus').textContent='';
  const dialog=$('dialog'), confirm=$('confirm');
  const close=dialog.querySelector('[value=cancel]');
  dialog.oncancel=e=>{if(confirm.disabled)e.preventDefault();};
  confirm.hidden=!action;confirm.textContent=label;
  dialog.querySelector('form').onsubmit=async e=>{
    if(e.submitter && e.submitter.value==='cancel') return;
    e.preventDefault();
    confirm.disabled=true;close.disabled=true;
    try {await action();dialog.close();}
    catch(error){$('modalStatus').textContent=error.message;}
    finally {confirm.disabled=false;close.disabled=false;}
  };
  dialog.showModal();
}
function input(container,label,value,type='text'){
  const wrapper=element('label',label), field=element('input');field.type=type;field.value=value;field.maxLength=500;
  wrapper.append(field);container.append(wrapper);return field;
}
function notesInput(container,value){
  const wrapper=element('label','내용'), field=element('textarea',undefined,'notes-input');
  field.value=value;field.maxLength=C.contentLimit;
  field.placeholder='해야 할 일, 제출 자료, 준비물, 확인 사항';
  wrapper.append(field);container.append(wrapper);return field;
}
function tagPicker(container,current,name){
  const tags=element('fieldset',undefined,'tag-picker');
  tags.append(element('legend','일정 태그'));
  const radios=Object.entries(C.categories).map(([key,category])=>{
    const option=element('label',undefined,'category category-'+key);
    const radio=element('input');radio.type='radio';radio.name=name;radio.value=key;radio.checked=C.categoryKey(current)===key;
    option.append(radio,element('span',category.label));tags.append(option);return radio;
  });
  container.append(tags);
  return ()=>radios.find(radio=>radio.checked).value;
}
function edit(t){
  const box=element('div');
  const labels={title:'업무명',date:'업무일',start:'시작 시각',end:'종료 시각',deadline:'마감일',deadlineTime:'마감 시각',issue:'시행일',location:'장소',owner:'담당자',link:'링크'};
  const title=input(box,labels.title,t.title);title.required=true;
  const category=tagPicker(box,t.category,'edit-tag');
  const content=notesInput(box,C.taskContent(t));
  const fields=Object.entries(labels).filter(([field])=>field!=='title').map(([field,label])=>
    [field,input(box,label,t[field]||'',/^(date|deadline|issue)$/.test(field)?'date':/^(start|end|deadlineTime)$/.test(field)?'time':'text')]);
  modal('업무 수정',box,()=>{
    const changed=C.clean({...Object.fromEntries(fields.map(([field,control])=>[field,control.value])),title:title.value,content:content.value});
    if(!changed.title) throw Error('업무명을 입력해 주세요.');
    if(tasks.some(x=>x.id!==t.id&&C.key(x)===C.key(changed))) throw Error('같은 업무가 이미 있습니다.');
    update(t.id,{...changed,category:category(),calendarResult:C.key(t)===C.key(changed)&&t.end===changed.end?t.calendarResult:''});
    status('수정 내용을 자동 저장했습니다.');
  },'수정 적용');
}
async function bridge(path,body){
  const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Smart-Up':bridgeKey},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok) throw Error(data.error||'Windows 연결에 실패했습니다.');
  return data;
}
function syncWidget(){
  if(!native||!storageReady)return Promise.resolve();
  widgetPending=true;
  if(!widgetSync){
    widgetSync=(async()=>{
      while(widgetPending){
        widgetPending=false;
        const rows=[];
        for(const task of tasks){
          if(task.date)rows.push({day:task.date,time:task.start,title:task.title,category:C.categoryKey(task.category),deadline:false,done:task.done});
          if(task.deadline&&task.deadline!==task.date)rows.push({day:task.deadline,time:task.deadlineTime,title:task.title,category:C.categoryKey(task.category),deadline:true,done:task.done});
        }
        try{await bridge('widget-calendar',rows);}
        catch(error){
          if(!$('status').textContent)$('status').textContent='위젯 달력을 업데이트하지 못했습니다. 미니 위젯에서 대시보드를 다시 열어 주세요.';
          break;
        }
      }
    })().finally(()=>{widgetSync=null;if(widgetPending)syncWidget();});
  }
  return widgetSync;
}
$('analyze').onclick=safe(()=>{
  const source=$('messages').value;
  if(!source.trim()) throw Error('분석할 업무 메시지를 붙여넣어 주세요.');
  if(native){analyzeChatGPT(source);return;}
  status(add(C.parse(source)));
});
$('mask').onclick=()=>{$('messages').value=C.redact($('messages').value,names());status('개인정보 후보를 가렸습니다. 남아 있는 내용을 확인해 주세요.');};
if(native){
  document.querySelector('.brand').href=location.href;
  $('widget').hidden=false;
  $('analysisHint').textContent='개인정보를 가린 전송문을 확인하면 ChatGPT로 분석하고 업무를 자동 저장합니다.';
  $('widget').onclick=async()=>{try{await syncWidget();await bridge('widget',{});status('Windows 미니 위젯을 표시했습니다.');}catch(e){status(e.message);}};
}
function analyzeChatGPT(source){
  const box=element('div');
  box.append(element('p','아래 편집본을 OpenAI로 전송합니다. 학생 정보나 상담 내용이 남아 있으면 삭제해 주세요.'));
  const preview=element('textarea');preview.value=C.redact(source,names());preview.required=true;preview.maxLength=24000;preview.setAttribute('aria-label','OpenAI에 전송할 편집본');
  box.append(preview);
  box.append(button('이 기기에서만 분석',safe(()=>{
    if($('confirm').disabled)return;
    status(add(C.parse(source)));
    $('dialog').close();
  })));
  modal('ChatGPT 분석',box,async()=>{
    const text=C.redact(preview.value,names());
    if(!text.trim()||text.length>24000)throw Error('전송문은 1~24,000자로 작성해 주세요.');
    const data=await bridge('analyze',{text,day:C.today()});
    status(add(data.tasks));
  },'분석하고 자동 저장');
}
function googleReady(){return token&&Date.now()<expires;}
const googleConfigKey='smart-up.google-client-id';
let googleId=globalThis.SMART_GOOGLE_CLIENT_ID;
try {googleId ||= localStorage.getItem(googleConfigKey)||'';} catch {}
function loadGoogle(){
  if(!googleId||document.getElementById('google-client-script'))return;
  const script=element('script');script.id='google-client-script';script.src='https://accounts.google.com/gsi/client';script.async=true;
  script.onerror=()=>{script.remove();googleStatus('Google 인증 모듈을 불러오지 못했습니다. 연결 상태를 확인해 주세요.',true);};
  document.head.append(script);
}
function connectGoogle(){
  return new Promise((resolve,reject)=>{
    if(!globalThis.google?.accounts?.oauth2){loadGoogle();reject(Error('Google 인증 모듈을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.'));return;}
    try{
      googleClient=google.accounts.oauth2.initTokenClient({client_id:googleId,scope:'https://www.googleapis.com/auth/calendar.events.owned',include_granted_scopes:false,
        callback:r=>{
          if(r.error||!r.access_token){reject(Error('Google 연결 실패 ('+(r.error||'권한 확인 필요')+')'));return;}
          if(!google.accounts.oauth2.hasGrantedAllScopes(r,'https://www.googleapis.com/auth/calendar.events.owned')){reject(Error('Google 캘린더 일정 권한을 허용해 주세요.'));return;}
          token=r.access_token;expires=Date.now()+Number(r.expires_in)*1000-30000;$('google').textContent='Google 연결 해제';resolve();
        },
        error_callback:r=>reject(Error(r.type==='popup_closed'?
          'Google 연결이 완료되기 전에 인증 창이 닫혔습니다. 다시 시도한 뒤 Google 창에서 계정 선택과 권한 허용을 끝까지 진행해 주세요.':
          r.type==='popup_failed_to_open'?'Google 인증 창을 열 수 없습니다. 이 사이트의 팝업을 허용한 뒤 다시 시도해 주세요.':
          'Google 인증을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.'))});
      googleClient.requestAccessToken({prompt:'select_account'});
    }catch{reject(Error('Google 인증 설정 또는 팝업 차단 상태를 확인해 주세요.'));}
  });
}
loadGoogle();
function saveGoogleId(value){
  const id=value.trim();
  if(!/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(id))throw Error('웹 클라이언트 ID를 확인해 주세요.');
  localStorage.setItem(googleConfigKey,id);googleId=id;loadGoogle();
}
$('google').onclick=async()=>{
  googleStatus('');
  if(!googleId){
    const box=element('div');
    box.append(element('p','앱에서 바로 등록하려면 Smart-Up용 Google OAuth 웹 클라이언트 ID가 필요합니다. 허용할 JavaScript 원본은 '+location.origin+'입니다.'));
    const id=input(box,'Google OAuth 클라이언트 ID','');id.required=true;
    modal('Google 캘린더 연결 설정',box,()=>{
      saveGoogleId(id.value);
      googleStatus('클라이언트 ID를 저장했습니다. Google 캘린더 연결을 다시 눌러 계정을 선택해 주세요.');
    },'클라이언트 ID 저장');
    return;
  }
  if(token){
    const previous=token;token='';expires=0;$('google').textContent='Google 캘린더 연결';
    google.accounts.oauth2.revoke(previous,r=>googleStatus(r.success?'Google 연결을 해제했습니다.':'이 화면의 연결을 해제했습니다. Google 계정에서 권한을 확인해 주세요.'));
    return;
  }
  $('google').disabled=true;
  try{await connectGoogle();googleStatus('Google 기본 캘린더에 연결했습니다.');}catch(e){googleStatus(e.message,true);}
  finally{$('google').disabled=false;}
};
const api='https://www.googleapis.com/calendar/v3/calendars/primary/events';
async function request(url,body){
  const response=await fetch(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  if(response.status===409 && body)return null;
  if(response.status===401){token='';expires=0;$('google').textContent='Google 캘린더 연결';throw Error('Google 연결이 만료되었습니다. 다시 연결해 주세요.');}
  if(response.status===403)throw Error('캘린더 쓰기 권한, Calendar API 활성화 또는 학교 계정 관리자 설정을 확인해 주세요.');
  if(!response.ok)throw Error('Google 캘린더 요청 실패 (HTTP '+response.status+')');
  return response.json();
}
function instant(point){return point.dateTime?Date.parse(point.dateTime):point.date;}
async function insert(event){
  const identity=JSON.stringify([event.summary,event.start,event.end]);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
  event.id='smart'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const day=(event.start.date||event.start.dateTime).slice(0,10);
  const query=new URLSearchParams({timeMin:C.shift(day,-1)+'T00:00:00+09:00',timeMax:C.shift(day,2)+'T00:00:00+09:00',singleEvents:'true',maxResults:'250'});
  do{
    const page=await request(api+'?'+query);
    if(page.items?.some(item=>item.summary===event.summary&&item.start&&item.end&&instant(item.start)===instant(event.start)&&instant(item.end)===instant(event.end)))return '이미 등록된 일정';
    if(!page.nextPageToken)break;
    query.set('pageToken',page.nextPageToken);
  }while(true);
  return await request(api,event)?'등록 완료':'이미 등록된 일정';
}
function register(items,manual=false){
  if(!items.length){status('등록할 업무를 선택해 주세요.');return;}
  const box=element('div');
  const label=()=>googleId?'등록하고 월별 캘린더 열기':items.length===1?'Google 캘린더에서 열기':'일정 파일 받기';
  const instructions=()=>googleId?'등록이 완료되면 해당 일정의 월별 캘린더가 열립니다.':
    items.length===1?'Google 캘린더에서 저장하거나, 아래에서 자동 등록을 연결하세요.':'일정 파일(.ics)을 받거나, 아래에서 자동 등록을 연결하세요.';
  const description=element('p',instructions());box.append(description);
  const editors=items.map((t,i)=>{
    const section=element('fieldset');
    section.append(element('legend','일정 '+(i+1)));
    const title=input(section,'일정 제목',C.redact(t.title,names()));title.required=true;
    const defaults=C.schedule(t);
    const date=input(section,'일정 날짜',defaults.date,'date');date.required=true;
    const start=input(section,'시작 시각',defaults.start,'time');
    section.append(button('종일로 설정',()=>{start.value='';}));
    const category=tagPicker(section,t.category,'schedule-tag-'+i);
    box.append(section);
    return {title,date,start,defaults,category};
  });
  if(!googleId){
    const setup=element('details');
    setup.append(element('summary','자동 등록 연결'),element('p','Google OAuth 웹 클라이언트 ID를 입력하세요. 승인된 JavaScript 원본은 '+location.origin+'입니다.','hint'));
    const id=input(setup,'Google OAuth 클라이언트 ID','');
    setup.append(button('클라이언트 ID 저장',()=>{
      try{saveGoogleId(id.value);}
      catch(error){$('modalStatus').textContent=error.message;return;}
      setup.remove();description.textContent=instructions();$('confirm').textContent=label();
      $('modalStatus').textContent='';
    }));
    box.append(setup);
  }
  function saveManual(schedule,calendarResult=''){
    const [event,category]=schedule;
    const start=event.start.dateTime||event.start.date;
    const task={...C.clean({title:event.summary,date:start.slice(0,10),start:event.start.dateTime?start.slice(11,16):''}),id:items[0].id,category,done:false,calendarResult};
    const existing=tasks.find(item=>C.key(item)===C.key(task));
    save(existing?tasks.map(item=>item.id===existing.id?{...item,category,calendarResult:calendarResult||item.calendarResult}:item):[...tasks,task]);
  }
  function manualSchedule(){
    const [{title,date,start,category}]=editors;
    return [C.event({date:date.value,start:start.value},title.value),category()];
  }
  if(manual)box.append(button('Smart-Up에만 저장',()=>{
    if($('confirm').disabled)return;
    try{saveManual(manualSchedule());googleStatus('Smart-Up 달력에 일정을 저장했습니다.');$('dialog').close();}
    catch(error){$('modalStatus').textContent=error.message;}
  }));
  modal(manual?'새 일정 등록':'Google 캘린더 등록',box,async()=>{
    googleStatus('');
    const categories=editors.map(({category})=>category());
    const categoriesById=new Map(items.map((item,i)=>[item.id,categories[i]]));
    const events=editors.map(({title,date,start,defaults},i)=>{
      const end=start.value===defaults.start?defaults.end:'';
      try{return C.event({date:date.value,start:start.value,end},title.value);}
      catch(e){throw Error((items.length>1?'일정 '+(i+1)+' · ':'')+e.message);}
    });
    const withCategory=t=>categoriesById.has(t.id)?{...t,category:categoriesById.get(t.id)}:t;
    if(!googleId){
      if(manual)saveManual([events[0],categories[0]]);
      else save(tasks.map(withCategory));
    }
    if(!googleId&&items.length===1){
      const link=element('a');
      link.href=C.googleTemplate(events[0]);link.target='_blank';link.rel='noopener noreferrer';link.click();
      googleStatus('열린 Google 캘린더 탭에서 저장을 눌러 주세요.');
      return;
    }
    if(!googleId){
      const file=new Blob([C.calendarFile(events.map((event,i)=>[items[i].id,event,categories[i]]))],{type:'text/calendar;charset=utf-8'});
      const url=URL.createObjectURL(file), download=element('a');
      download.href=url;download.download='Smart-Up-'+C.today()+'.ics';download.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      googleStatus('일정 파일을 만들었습니다. Google 캘린더의 설정 → 가져오기 및 내보내기에서 가져와 주세요.');
      return;
    }
    let monthTab=null;
    if(googleReady()){
      monthTab=window.open('about:blank','_blank');
      if(monthTab)monthTab.opener=null;
    }else {
      try{await connectGoogle();}
      catch(error){googleStatus(error.message,true);throw error;}
    }
    const lines=[], changes=new Map();
    let firstRegistered=null, failures=0;
    for(let i=0;i<items.length;i++){
      let outcome;
      try{outcome=await insert({...events[i],colorId:C.categories[categories[i]].colorId});selected.delete(items[i].id);firstRegistered ||= events[i];}
      catch(e){failures++;outcome='등록 실패 · '+(e instanceof TypeError?'네트워크에 연결할 수 없습니다.':e.message);}
      lines.push(events[i].summary+' · '+outcome);changes.set(items[i].id,outcome);
    }
    const message=lines.join('\n');
    try{
      if(manual){if(firstRegistered)saveManual([events[0],categories[0]],changes.get(items[0].id));}
      else save(tasks.map(t=>changes.has(t.id)?{...withCategory(t),calendarResult:changes.get(t.id)}:t));
      googleStatus(message,Boolean(failures));
    }
    catch(e){googleStatus(message+'\n'+e.message,true);}
    if(!firstRegistered){
      if(monthTab&&!monthTab.closed)monthTab.close();
      throw Error(message);
    }
    const month=C.googleMonth(firstRegistered);
    if(monthTab&&!monthTab.closed)monthTab.location.replace(month);
    else if(!failures)window.location.assign(month);
    else {
      const link=element('a','월별 캘린더 열기');link.href=month;link.target='_blank';link.rel='noopener noreferrer';
      $('googleStatus').append(document.createElement('br'),link);
    }
  },label());
}
$('bulk').onclick=()=>register(tasks.filter(t=>selected.has(t.id)));
let driveToken='',driveExpires=0,cloudBusy=false,cloudTimer,cloudSession=0;
const seenCloudFiles=new Set();
const driveScope='https://www.googleapis.com/auth/drive.appdata';
function cloudMessage(text){$('syncStatus').textContent=text;}
function queueCloud(){
  clearTimeout(cloudTimer);
  if(driveToken)cloudTimer=setTimeout(()=>runCloud(),1500);
}
async function driveFetch(url,options={}){
  if(!driveToken||Date.now()>=driveExpires)throw Error('동기화 연결이 만료되었습니다. 일정 동기화를 눌러 다시 연결해 주세요.');
  const response=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+driveToken},signal:AbortSignal.timeout(30000)});
  if(!response.ok){
    if(response.status===401){driveToken='';throw Error('Google 연결이 만료되었습니다. 일정 동기화를 다시 눌러 주세요.');}
    if(response.status===403)throw Error('Drive API 활성화와 앱 데이터 권한을 확인해 주세요.');
    throw Error('동기화 요청 실패 ('+response.status+'). 이 기기의 변경은 보관됩니다. 다시 시도해 주세요.');
  }
  return response.json();
}
async function runCloud(){
  if(cloudBusy||!driveToken)return;
  cloudBusy=true;$('cloudSync').disabled=true;cloudMessage('일정을 동기화하고 있습니다…');
  const session=cloudSession;
  try{
    let pageToken='';
    do{
      const params=new URLSearchParams({spaces:'appDataFolder',q:"trashed = false and name contains 'smart-up-v1-'",fields:'nextPageToken,files(id,name)',pageSize:'1000'});
      if(pageToken)params.set('pageToken',pageToken);
      const page=await driveFetch('https://www.googleapis.com/drive/v3/files?'+params);
      for(const file of page.files||[]){
        if(seenCloudFiles.has(file.id))continue;
        const payload=await driveFetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(file.id)+'?alt=media');
        if(payload.version!==1||!Array.isArray(payload.records))throw Error('클라우드 일정 형식을 확인할 수 없습니다.');
        if(session!==cloudSession)return;
        tasks=cloudJournal.receive(payload.records);seenCloudFiles.add(file.id);
      }
      pageToken=page.nextPageToken||'';
    }while(pageToken);
    const state=cloudJournal.read();
    if(state.dirty){
      // Immutable snapshots preserve simultaneous updates; retries are idempotent at record level.
      const boundary='smartup_'+crypto.randomUUID();
      const metadata={name:'smart-up-v1-'+crypto.randomUUID()+'.json',parents:['appDataFolder'],mimeType:'application/json'};
      const body='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify({version:1,records:state.records})+'\r\n--'+boundary+'--';
      const file=await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
      cloudJournal.acknowledge(state.records);seenCloudFiles.add(file.id);
    }
    tasks=cloudJournal.tasks();localStorage.setItem(storage,JSON.stringify(tasks));render();syncWidget();
    cloudMessage('동기화 완료 · '+tasks.length+'건 · '+new Intl.DateTimeFormat('ko-KR',{timeZone:C.TZ,timeStyle:'short'}).format(new Date()));
    $('cloudSync').textContent='지금 동기화';
  }catch(e){cloudMessage(e.message||'동기화에 실패했습니다. 다시 시도해 주세요.');}
  finally{cloudBusy=false;$('cloudSync').disabled=false;}
}
$('cloudSync').onclick=()=>{
  if(!storageReady){cloudMessage('로컬 저장소 오류를 먼저 해결해 주세요.');return;}
  if(!googleId){
    const box=element('div');box.append(element('p','PC에서 사용한 것과 같은 Google OAuth 웹 클라이언트 ID를 넣어 주세요. 승인된 JavaScript 원본: '+location.origin));
    const field=input(box,'Google OAuth 클라이언트 ID','');field.required=true;
    modal('일정 동기화 설정',box,()=>{saveGoogleId(field.value);cloudMessage('설정했습니다. 일정 동기화를 다시 눌러 주세요.');},'설정 저장');return;
  }
  if(driveToken&&Date.now()<driveExpires){runCloud();return;}
  if(!globalThis.google?.accounts?.oauth2){loadGoogle();cloudMessage('인증 모듈을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.');return;}
  const client=google.accounts.oauth2.initTokenClient({client_id:googleId,scope:driveScope+' openid',include_granted_scopes:false,
    callback:async result=>{
      if(result.error||!result.access_token){cloudMessage('Google 동기화 연결을 완료하지 못했습니다.');return;}
      if(!google.accounts.oauth2.hasGrantedAllScopes(result,driveScope,'openid')){cloudMessage('Google 앱 데이터 저장 및 계정 확인 권한을 허용해 주세요.');return;}
      driveToken=result.access_token;driveExpires=Date.now()+Number(result.expires_in)*1000-30000;
      try{
        const user=await driveFetch('https://www.googleapis.com/oauth2/v3/userinfo');
        if(!user.sub)throw Error('Google 계정을 확인하지 못했습니다.');
        cloudJournal.bind(user.sub);cloudSession++;seenCloudFiles.clear();await runCloud();
      }catch(e){driveToken='';cloudMessage(e.message);}
    },error_callback:()=>cloudMessage('Google 인증 창이 닫혔거나 차단되었습니다. 다시 눌러 연결해 주세요.')});
  client.requestAccessToken({prompt:'select_account'});
};
setInterval(()=>{if(driveToken&&!document.hidden)runCloud();},60000);
window.addEventListener('online',queueCloud);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)queueCloud();});
window.addEventListener('storage',e=>{if(e.key===SmartSync.KEY&&e.newValue){try{tasks=cloudJournal.tasks();render();syncWidget();}catch{status('다른 창에서 저장한 업무를 읽을 수 없습니다.');}}});
render();
if(native&&storageReady&&localStorage.getItem(storage)!==null)syncWidget();
