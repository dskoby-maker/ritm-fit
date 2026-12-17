'use strict';
// Common format for form data, the offline diary, and the bound Google script.
const SCHEMA = {
  meal: ['Питание','date time name grams kcal p f c slot source note id'],
  work: ['Тренировки','date time name minutes sets note source id'],
  water:['Вода','date time ml source id']
};
const kinds = Object.keys(SCHEMA);
function fields(t){return SCHEMA[t][1].split(' ')}
function isoDay(s){return /^\d{4}-\d\d-\d\d$/.test(s) && s>='1900-01-01' && s<'9999-12-31' && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s}
function numVal(a,max,min){
  if(typeof a!=='string' && typeof a!=='number')throw Error('Не хватает числа');
  const str=String(a).trim().replace(/\s/g,'').replace(',','.');
  if(!/^\d+(\.\d+)?$/.test(str)||+str<min||+str>max)throw Error('Проверьте числовые поля');
  return Math.round(+str*100)/100
}
function clean(o){
  if(!o || !kinds.includes(o.type))throw Error('Неизвестный тип записи');
  const out={type:o.type};
  const bounds={grams:[100000,0],kcal:[100000,0],p:[10000,0],f:[10000,0],c:[10000,0],minutes:[1440,1],ml:[50000,1]};
  for(const key of fields(o.type)){
    let val=o[key]==null?'':o[key];
    if(key==='grams'&&val===''){out[key]='';continue}
    if(Object.hasOwnProperty.call(bounds,key)) val=numVal(val,...bounds[key]);
    else {
      val=String(val).trim();
      if(val.length>(key==='sets'?3000:key==='note'?700:key==='name'?140:90))throw Error('Слишком длинное поле');
    }
    out[key]=val
  }
  if(!isoDay(out.date))throw Error('Проверьте дату');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(out.time))throw Error('Проверьте время');
  if(!/^[a-zа-яё\d_.:\-]{1,90}$/i.test(out.id))throw Error('Проверьте ID записи');
  if(o.type!=='water'&&!out.name)throw Error('Укажите название');
  if(!out.source)out.source='Вручную';
  if(o.type==='meal'&&!out.slot)out.slot=slotFor(out.time);
  return out
}
function slotFor(time){return time<'11:00'?'Завтрак':time<'16:00'?'Обед':time<'18:00'?'Перекус':'Ужин'}
function keyOf(e){return e.type+':'+e.id}
function equalRows(a,b){return a.type===b.type&&fields(a.type).every(k=>a[k]===b[k])}
// Profiles share one spreadsheet. Daniil keeps the original sheets, Nastya gets sheets with a suffix.
const PROFILES={daniil:['Даниил',''],nastya:['Настя',' · Настя']};
function profileOf(p){return Object.prototype.hasOwnProperty.call(PROFILES,p||'daniil')?(p||'daniil'):''}
function sheetName(t,p){return SCHEMA[t][0]+PROFILES[profileOf(p)||'daniil'][1]}
function plusDate(date,delta){
  return new Date(Date.parse(date)+delta*86400000).toISOString().slice(0,10)
}
function monday(date){return plusDate(date,-((new Date(date).getUTCDay()+6)%7))}
function summary(list){
  let s={kcal:0,p:0,f:0,c:0,ml:0,minutes:0,meal:0,work:0,water:0};
  for(let row of list){
    if(row.deleted)continue;
    s[row.type]++;
    for(const k of ['kcal','p','f','c','ml','minutes'])s[k]+=row[k]||0;
  }
  return s
}
const quests=[
  ['meal','Записать приём пищи',15,'apple'],
  ['water','Отметить воду',10,'drop'],
  ['work','Добавить тренировку',25,'weight']
];
function game(entries,today){
  let days=new Map(),best=0,current=0,last='',xp=20;
  for(let r of entries){
    if(r.deleted || r.date>today)continue;
    if(!days.has(r.date))days.set(r.date,new Set());
    let byDay=days.get(r.date);
    if(!byDay.has(r.type)){
      byDay.add(r.type);
      xp+=quests.find(x=>x[0]===r.type)[2]
    }
  }
  for(const date of [...days.keys()].sort()){
    current=last&&date===plusDate(last,1)?current+1:1;
    best=Math.max(best,current); last=date
  }
  const level=1+Math.floor(xp/100);
  return {xp,level,title:['Новичок','Следопыт','Искатель','Путешественник','Исследователь','Первооткрыватель','Покоритель вершин','Легенда'][Math.min(7,Math.floor((level-1)/2)+Number(level>1))],
    best,streak:last>=plusDate(today,-1)?current:0, days:days.size,
    perfect:[...days.values()].filter(x=>x.size===3).length}
}
// Merge one server snapshot. Preserve unsent edits, including edits made during the request.
function reconcile(local, remote, sent, blocked){
  const cloud=new Map(remote.map(r=>[keyOf(r),r])), ack=new Map(sent.map(r=>[keyOf(r),r]));
  const next=[];
  for(const r of local){
    const key=keyOf(r),s=ack.get(key),v=cloud.get(key);
    if(!r.pending)continue;
    if(blocked.includes(key)){
      next.push({...r,conflict:true,remote:v||null});cloud.delete(key);continue
    }
    if(v && equalRows(r,v)&&!r.deleted)continue;
    if(s && s.seq===r.seq && r.deleted && !v)continue;
    next.push({...r,rev:s&&v?v.rev:r.rev});
    cloud.delete(key)
  }
  return next.concat([...cloud.values()])
}
function parseFood(text,defaults){
  const raw=text.trim();
  let r={...defaults,type:'meal',source:'ИИ'};
  if(raw.includes('{')){
    let x=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
    for(const k of fields('meal'))if(x[k]!==undefined)r[k]=x[k];
    r.p=x.p??x.protein;r.f=x.f??x.fat;r.c=x.c??x.carbs;r.kcal=x.kcal??x.calories;
    r.name=x.name??x.dish;r.grams=x.grams??'';r.source=x.source||'ИИ'
  }else{
    const cells=raw.split(raw.includes('\t')?'\t':'|').map(x=>x.trim());
    if(cells.length>=12&&isoDay(cells[0]))fields('meal').forEach((k,i)=>r[k]=cells[i]);
    else if(cells.length>=6){
      [r.name,r.grams,r.kcal,r.p,r.f,r.c]=cells;
      if(cells[6])r.note=cells[6]
    }else throw Error('Вставьте ответ в формате JSON или строку из таблицы')
  }
  return clean(r)
}
