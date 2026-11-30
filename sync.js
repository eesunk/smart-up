(function(root){
  'use strict';
  const KEY='smart-up.sync.v1';
  const fields=['title','date','start','end','deadline','deadlineTime','issue','location','content','owner','link','category','done','calendarResult'];
  function taskOnly(t){
    const out={id:String(t.id)};
    for(const k of fields)if(typeof t[k]==='string')out[k]=t[k].slice(0,k==='content'?12000:500);
    out.done=!!t.done;
    if(!out.content&&typeof t.supplies==='string')out.content=t.supplies.slice(0,12000);
    return out;
  }
  const compare=(a,b)=>a.clock-b.clock||a.writer.localeCompare(b.writer);
  function merge(a,b){
    const map=new Map();
    for(const r of [...a,...b]){
      if(!r||typeof r.id!=='string'||!Number.isSafeInteger(r.clock)||r.clock<0||typeof r.writer!=='string'||typeof r.deleted!=='boolean'||(!r.deleted&&(!r.task||r.task.id!==r.id)))throw Error('동기화 데이터 형식을 확인할 수 없습니다.');
      const old=map.get(r.id);
      if(!old||compare(r,old)>0)map.set(r.id,{id:r.id,clock:r.clock,writer:r.writer,deleted:r.deleted,...(!r.deleted?{task:taskOnly(r.task)}:{})});
    }
    return [...map.values()].sort((x,y)=>x.id.localeCompare(y.id));
  }
  const visible=records=>records.filter(r=>!r.deleted).map(r=>r.task);
  function create(storage,initial,uuid){
    const writer=uuid();
    function read(){
      const raw=storage.getItem(KEY);
      if(raw){const state=JSON.parse(raw);if(state.version!==1||!Array.isArray(state.records))throw Error('동기화 저장소를 읽을 수 없습니다.');state.records=merge([],state.records);return state;}
      return {version:1,account:'',dirty:initial.length>0,records:initial.map(t=>({id:String(t.id),clock:0,writer:'migration',deleted:false,task:taskOnly(t)}))};
    }
    const write=s=>storage.setItem(KEY,JSON.stringify(s));
    return {
      read,
      tasks:()=>visible(read().records),
      capture(previous,next){
        const state=read(), before=new Map(previous.map(t=>[t.id,taskOnly(t)])), after=new Map(next.map(t=>[t.id,taskOnly(t)]));
        let clock=Math.max(Date.now(),...state.records.map(r=>r.clock));const changes=[];
        for(const [id,t]of after)if(JSON.stringify(t)!==JSON.stringify(before.get(id)))changes.push({id,clock:++clock,writer,deleted:false,task:t});
        for(const id of before.keys())if(!after.has(id))changes.push({id,clock:++clock,writer,deleted:true});
        state.records=merge(state.records,changes);state.dirty=state.dirty||changes.length>0;write(state);return visible(state.records);
      },
      bind(account){const state=read();if(state.account&&state.account!==account)throw Error('이 브라우저의 업무는 다른 Google 계정에 연결되어 있습니다. 처음 연결한 계정으로 로그인해 주세요.');state.account=account;write(state);},
      receive(records){const state=read();state.records=merge(state.records,records);write(state);return visible(state.records);},
      acknowledge(records){const state=read();if(JSON.stringify(state.records)===JSON.stringify(records)){state.dirty=false;write(state);}}
    };
  }
  root.SmartSync={KEY,merge,visible,taskOnly,create};
  if(typeof module!=='undefined')module.exports=root.SmartSync;
})(typeof globalThis==='undefined'?this:globalThis);
