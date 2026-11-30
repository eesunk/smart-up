(function (root) {
  const TZ = 'Asia/Seoul';
  const dates = /(?:(?:\d{4}\s*년\s*)?\d{1,2}\s*월\s*\d{1,2}\s*일|\d{4}[-./]\d{1,2}[-./]\d{1,2}\.?|\d{1,2}[/.]\d{1,2}(?!\d)|(?:이번|다음|다다음)\s*주\s*[월화수목금토일](?:요일)?|오늘|내일|모레|글피|[월화수목금토일]요일)/g;
  const clock = /(?:(오전|오후|아침|저녁)\s*)?(\d{1,2})(?::(\d{2})|\s*시(?:\s*(\d{1,2})\s*분?)?)/g;
  const labels = {location:'장소', content:'(?:핵심|주요|업무|안내)\\s*내용|내용|준비물|제출\\s*(?:자료|서류|방법)|유의\\s*사항', owner:'담당(?:자)?', issue:'시행(?:일자|일)?|발송일|문서일자', deadline:'(?:제출\\s*)?마감(?:일시|일)?|제출\\s*(?:기한|일)|신청\\s*기한', date:'(?:행사|업무|교육)?\\s*일시|일정|업무일|행사일|날짜|회의일'};
  const fields = ['title','date','start','end','deadline','deadlineTime','issue','location','content','owner','link'];
  const contentLimit=12000;
  const taskContent=task=>typeof task.content==='string'?task.content:typeof task.supplies==='string'?task.supplies:'';
  const labelOf=line=>Object.keys(labels).find(k=>new RegExp('^(?:'+labels[k]+')\\s*[:：]').test(line));
  const iso = d => d.toISOString().slice(0,10);
  const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:TZ}).format(new Date());
  const shift = (day, n) => iso(new Date(Date.parse(day+'T00:00:00Z')+n*86400000));
  const weekday = day => (new Date(day+'T00:00:00Z').getUTCDay()+6)%7;
  const validDay = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && iso(new Date(day))===day;
  const validTime = time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  const pad = n => String(n).padStart(2,'0');
  function dateValue(raw, base) {
    const relative = ['오늘','내일','모레','글피'].indexOf(raw);
    if (relative >= 0) return shift(base,relative);
    const week = raw.match(/^(이번|다음|다다음)\s*주\s*([월화수목금토일])/);
    if (week) return shift(base, '월화수목금토일'.indexOf(week[2])-weekday(base)+7*['이번','다음','다다음'].indexOf(week[1]));
    const parts = raw.match(/\d+/g);
    if (!parts || parts.length < 2) return '';
    const year = parts.length === 3 ? parts.shift() : base.slice(0,4);
    const day = year+'-'+pad(parts[0])+'-'+pad(parts[1]);
    return validDay(day) ? day : '';
  }
  function times(line) {
    let afternoon = false;
    return [...line.matchAll(clock)].map(m => {
      if(m[1]) afternoon = /오후|저녁/.test(m[1]);
      let h = Number(m[2]);
      if (afternoon && h < 12) h += 12;
      if (/오전|아침/.test(m[1]||'') && h===12) h=0;
      return pad(h)+':'+pad(m[3]||m[4]||0);
    }).filter(validTime);
  }
  function clean(task) {
    const output = {};
    for(const field of fields) output[field] = typeof task[field]==='string' ? task[field].trim().slice(0,500) : '';
    output.content=taskContent(task).trim().slice(0,contentLimit);
    for (const field of ['date','deadline','issue']) if(!validDay(output[field])) output[field]='';
    for (const field of ['start','end','deadlineTime']) if(!validTime(output[field])) output[field]='';
    if (!/^https?:\/\//i.test(output.link)) output.link='';
    return output;
  }
  function parse(input, base=today()) {
    const result=[];
    let block=[];
    function flush() {
      if(!block.length) return;
      const task={}, notes=[];
      let readingContent=false;
      for(const line of block) {
        const link=line.match(/https?:\/\/[^\s<>]+/i);
        if(link && !task.link) task.link=link[0].replace(/[),.]+$/,'');
        const plain=line.replace(/https?:\/\/[^\s<>]+/gi,'');
        const labeled=labelOf(plain);
        const tail=labeled ? plain.replace(/^[^:：]+[:：]\s*/,'') : plain;
        if(labeled==='content'){readingContent=true;if(tail.trim())notes.push(tail.trim());continue;}
        if(labeled)readingContent=false;
        if(readingContent){if(plain.trim())notes.push(plain.trim());continue;}
        if(['location','owner'].includes(labeled)) { task[labeled]=tail; continue; }
        const matches=[...tail.matchAll(dates)];
        for(const match of matches) {
          const surrounding=tail.slice(Math.max(0,match.index-16),match.index+match[0].length+8);
          const kind=labeled || (/시행일|발송일|문서일자/.test(surrounding)?'issue':/마감|기한|까지/.test(surrounding)?'deadline':'date');
          const value=dateValue(match[0],base);
          if(value && !task[kind]) task[kind]=value;
          const time=times(tail.slice(match.index+match[0].length, matches[matches.indexOf(match)+1]?.index ?? tail.length));
          if(kind==='deadline' && time.length) task.deadlineTime=time[0];
          if(kind==='date' && time.length) {task.start=time[0]; task.end=time[1]||'';}
        }
        if (!matches.length && /^(?:시간|일시)\s*[:：]/.test(plain)) {
          const time=times(plain);
          if(time.length) {task.start=time[0]; task.end=time[1]||'';}
        }
        if(!task.title && !labeled && !/^\s*(?:링크\s*[:：])?\s*$/.test(plain)) {
          task.title=plain.replace(/^\s*(?:제목\s*[:：]|[-•]\s+|\d+[.)]\s+|\[[^\]]+\]\s*)/,'').trim();
        } else if(!labeled&&!matches.length&&/(제출|준비|확인|신청|첨부|참석|제출처|필수)/.test(plain)) {
          notes.push(plain.trim());
        }
      }
      task.content=notes.join('\n');
      if(task.title || task.date || task.deadline) result.push(clean({...task,title:task.title||'제목을 확인해 주세요'}));
      block=[];
    }
    let contentBlock=false;
    for(const source of input.split(/\r?\n/)) {
      const line=source.trim();
      if(!line || /^[-─]{3,}$/.test(line)) {flush();contentBlock=false;continue;}
      const labeled=labelOf(line);
      const newTitle=/^제목\s*[:：]/.test(line)||(!contentBlock&&/^([-•]\s+|\d+[.)]\s+)/.test(line));
      const datedLine=!contentBlock&&!labeled&&[...line.matchAll(dates)].length>0;
      if(block.length && (newTitle || (datedLine && block.some(item=>[...item.matchAll(dates)].length && !/^(시행|발송|문서)/.test(item))))) {flush();contentBlock=false;}
      if(labeled)contentBlock=labeled==='content';
      block.push(line);
    }
    flush();
    return result;
  }
  function redact(text, names='') {
    const values=names.split(/[,\n]/).map(v=>v.trim()).filter(Boolean).sort((a,b)=>b.length-a.length);
    for(const value of values) text=text.split(value).join('[가림]');
    return text.replace(/https?:\/\/[^\s<>]+/gi,'[링크 가림]')
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[이메일 가림]')
      .replace(/\b\d{6}\s*-?\s*[1-8]\d{6}\b/g,'[주민번호 가림]')
      .replace(/(?:\+82[ .-]?|0)(?:1[016789]|2|[3-6]\d)[ .-]?\d{3,4}[ .-]?\d{4}\b/g,'[연락처 가림]')
      .replace(/\d{1,2}\s*학년\s*\d{1,2}\s*반(?:\s*\d{1,2}\s*번)?/g,'[학급 가림]')
      .replace(/(?:학생\s*이름|학생명|성명|학번|주소|보호자)\s*[:：][^\n;,]+/g,'[개인정보 가림]');
  }
  const dayOf = task => task.date || task.deadline;
  const categories = Object.freeze({work:Object.freeze({label:'업무',colorId:'1'}),subject:Object.freeze({label:'교과',colorId:'2'}),personal:Object.freeze({label:'개인',colorId:'6'})});
  const categoryKey = value => Object.hasOwn(categories,value)?value:'work';
  function monthDays(month) {
    const first=month+'-01';
    const next=shift(first,32).slice(0,7)+'-01';
    const leading=(weekday(first)+1)%7;
    const length=Math.round((Date.parse(next)-Date.parse(first))/86400000);
    return Array.from({length:Math.ceil((leading+length)/7)*7},(_,i)=>shift(first,i-leading));
  }
  const onDay=(task,day)=>Boolean(day)&&(task.date===day||task.deadline===day);
  const key = task => [task.title.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,''),dayOf(task),task.date?task.start:task.deadlineTime,task.deadline].join('|');
  function schedule(task) {
    return {date:dayOf(task)||'',start:(task.date?task.start:task.deadlineTime)||'',end:(task.date?task.end:'')||''};
  }
  function event(task, safeTitle) {
    const {date:day,start,end}=schedule(task);
    if(!validDay(day)) throw Error('업무 날짜 또는 마감일을 확인해 주세요.');
    if(start && !validTime(start)) throw Error('시작 시각을 확인해 주세요.');
    if(!safeTitle.trim()) throw Error('캘린더에 보낼 제목을 입력해 주세요.');
    const point=(d,t)=>t?{dateTime:d+'T'+t+':00+09:00',timeZone:TZ}:{date:d};
    let finish=point(shift(day,1),'');
    if(start){
      if(validTime(end) && end>start) finish=point(day,end);
      else {
        const after=new Date(Date.parse(day+'T'+start+':00Z')+30*60000).toISOString();
        finish=point(after.slice(0,10),after.slice(11,16));
      }
    }
    return {summary:safeTitle.trim(), start:point(day,start), end:finish, reminders:{useDefault:false,overrides:[{method:'popup',minutes:1440},{method:'popup',minutes:60}]}};
  }
  const stamp=date=>date.toISOString().replace(/[-:]/g,'').split('.')[0]+'Z';
  function googleTemplate(event) {
    const date=point=>point.date ? point.date.replace(/-/g,'') : stamp(new Date(point.dateTime));
    const query=new URLSearchParams({action:'TEMPLATE',text:event.summary,dates:date(event.start)+'/'+date(event.end),ctz:TZ});
    return 'https://calendar.google.com/calendar/render?'+query;
  }
  function googleMonth(event) {
    const day=(event.start.date||event.start.dateTime).slice(0,10);
    return 'https://calendar.google.com/calendar/u/0/r/month/'+day.replace(/-/g,'/');
  }
  function calendarFile(entries, now=new Date()) {
    const escape=value=>value.replace(/\\/g,'\\\\').replace(/\r?\n|\r/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
    const point=(name,value)=>value.date ? name+';VALUE=DATE:'+value.date.replace(/-/g,'') : name+':'+stamp(new Date(value.dateTime));
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Smart-Up//Calendar//KO','CALSCALE:GREGORIAN'];
    for(const [id,e,category] of entries) {
      lines.push('BEGIN:VEVENT','UID:'+id.replace(/[^a-zA-Z0-9-]/g,'')+'@smart-up.local','DTSTAMP:'+stamp(now),
        'SUMMARY:'+escape(e.summary),point('DTSTART',e.start),point('DTEND',e.end));
      if(category) lines.push('CATEGORIES:'+categories[categoryKey(category)].label);
      for(const offset of ['-P1D','-PT1H']) lines.push('BEGIN:VALARM','TRIGGER:'+offset,'ACTION:DISPLAY','DESCRIPTION:'+escape(e.summary),'END:VALARM');
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    const encoder=new TextEncoder();
    const folded=lines.map(line=>{
      let out='',bytes=0;
      for(const char of line){
        const size=encoder.encode(char).length;
        if(bytes+size>75){out+='\r\n ';bytes=1;}
        out+=char;bytes+=size;
      }
      return out;
    });
    return folded.join('\r\n')+'\r\n';
  }
  const api={TZ,fields,today,shift,weekday,parse,redact,clean,key,event,dayOf,calendarFile,schedule,googleTemplate,googleMonth,monthDays,onDay,categories,categoryKey,taskContent,contentLimit};
  if(typeof module!=='undefined') module.exports=api;
  else root.SmartCore=api;
})(globalThis);
