'use strict';
const $=q=>document.querySelector(q);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ico=(k,n=20)=>`<svg aria-hidden="true" class="i" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${symbols[k]||''}</svg>`;
const num=x=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(x);
const liter=x=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3}).format(x/1000);
const word=(n,a,b,c)=>n%10===1&&n%100!==11?a:n%10>=2&&n%10<=4&&(n%100<10||n%100>20)?b:c;
const stamp=()=>Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date()).map(o=>[o.type,o.value]));
function today(){const t=stamp();return t.year+'-'+t.month+'-'+t.day}
function now(){const t=stamp();return t.hour+':'+t.minute}
const fmt=(date,opts)=>new Date(date+'T12:00Z').toLocaleDateString('ru-RU',{...opts,timeZone:'UTC'});
const uid=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const defaults={kcal:2000,p:120,f:65,c:235,ml:2000,weekly:3,steps:10000};
// Two people use the diary. Daniil keeps the original browser key, so existing records stay with him.
const PROFILE_KEY='ritm.profile';
const storeFor=p=>p==='nastya'?'ritm.diary.v1.nastya':'ritm.diary.v1';
let who=(()=>{try{return profileOf(localStorage.getItem(PROFILE_KEY)||'')&&localStorage.getItem(PROFILE_KEY)}catch{return null}})()||null;
let STORE=storeFor(who);
let storage=true;
function read(key=STORE){try{return JSON.parse(localStorage.getItem(key)||'{}')}catch{storage=false;return {}}}
const blank=()=>({items:[],goals:{...defaults},custom:false,connection:null,last:0,skips:[]});
let db={...blank(),...read()};db.goals={...defaults,...db.goals};
const personName=(p=who)=>PROFILES[profileOf(p)||'daniil'][0];
const initial=(p=who)=>personName(p)[0];
// Icons replace the former pixel sprites.
const glyph={apple:'Apple',drop:'Droplet',weight:'Dumbbell',star:'Sparkles',fire:'Flame',cup:'Award'};
const px=(k,n=22)=>ico(glyph[k]||'Sparkles',n);
let page='home', day=today(), actual=day, chart='kcal', span=7, busy=false, syncError='',toastTimer,photoFile=null,photoUrl=null,editRow=null;
const dlg=$('#modal');
const pages=[['home','LayoutGrid','Обзор'],['food','Utensils','Питание'],['exercise','Dumbbell','Тренировки'],['stats','ChartNoAxesColumn','Прогресс']];
const slots=['Завтрак','Обед','Ужин','Перекус'];
const label={meal:'Приём пищи',work:'Тренировка',water:'Вода'};
const drawing={meal:'apple',work:'weight',water:'drop'};
function save(){
  try{localStorage.setItem(STORE,JSON.stringify(db));storage=true;return true}
  catch{storage=false;toast('Не удалось сохранить в браузере. Сделайте резервную копию.');return false}
}
const visible=()=>db.items.filter(x=>!x.deleted);
const list=(date=day,type='')=>visible().filter(x=>x.date===date&&(!type||x.type===type)).sort((a,b)=>a.time.localeCompare(b.time));
const totals=(d=day)=>summary(list(d));
const progress=()=>game(visible(),today());
const pct=(v,max)=>Math.max(0,Math.min(100,v/max*100));
const linkSheet=()=>db.connection?.sheet?'https://docs.google.com/spreadsheets/d/'+db.connection.sheet+'/edit':window.RITM_SHEET;
const pending=()=>db.items.filter(x=>x.pending&&!x.conflict);
const conflicts=()=>db.items.filter(x=>x.conflict);
const cond=()=>!db.connection?'Локально':busy?'Обновление…':syncError||conflicts().length||db.skips.length?'Проверить':pending().length?'В очереди':'Подключено';
function toast(s,wait=3100){
 const t=$('#toast');t.textContent=s;t.classList.add('show');clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>t.classList.remove('show'),wait)
}
const action=(a,txt,cls='',attrs='')=>`<button type="button" class="${cls}" data-a="${a}" ${attrs}>${txt}</button>`;
const iconBtn=(a,k,title,cls='',n=21)=>action(a,ico(k,n),'iconButton '+cls,`aria-label="${esc(title)}" title="${esc(title)}"`);
const bar=(n,style='')=>`<div class="track" style="${style}"><div style="width:${n}%"></div></div>`;
const panel=(title,body,cls='',end='')=>`<section class="panel ${cls}"><div class="panelTop"><h2>${title}</h2>${end}</div>${body}</section>`;
function cloudBtn(){let alert=syncError||conflicts().length||db.skips.length;
 return iconBtn('cloud',busy?'RefreshCw':alert?'CloudAlert':db.connection?'CloudCheck':'Cloud','Google Таблицы · '+cond(),'cloud '+(busy?'spin':alert?'error':db.connection?'synced':''),23)}
function header(){
 const nav=pages.map(([id,icon,label])=>action('tab:'+id,ico(icon,20)+label,page===id?'active':'',page===id?'aria-current="page"':''));
 $('#head').innerHTML=`<div class="wrap headrow">${action('tab:home','<img width="30" height="30" src="assets/mark.svg" alt="">Ритм','logo')}<nav aria-label="Разделы">${nav.join('')}</nav>
 <div class="utilities"><span id="cloud">${cloudBtn()}</span>${iconBtn('settings','Settings','Настройки', '',22)}${action('profiles',`<span class="me">${esc(initial())}</span><span class="meName">${esc(personName())}</span>`,'avatar',`aria-label="Профиль ${esc(personName())}. Сменить профиль"`)}</div></div>`;
 $('#dock').innerHTML=nav.slice(0,2).join('')+action('add',ico('Plus',26),'floating','aria-label="Добавить запись"')+nav.slice(2).join('')
}
function headline(){
 const name=page==='home'?'Мой день':pages.find(x=>x[0]===page)[2];
 const dd=fmt(day,{day:'numeric',month:'long',...(day.slice(0,4)!==today().slice(0,4)?{year:'numeric'}:{})});
 const shortDay=day===today()?'Сегодня':day===plusDate(today(),-1)?'Вчера':fmt(day,{weekday:'short'});
 document.title='Ритм · '+name;
 return `<div class="topline"><h1>${name}</h1>
 <div class="dater">${iconBtn('date:-1','ChevronLeft','Предыдущий день','',18)}
 <label class="picker">${ico('CalendarDays',18)}<span>${shortDay}, ${dd}</span><input aria-label="Выбрать дату" id="day" type="date" min="1900-01-01" max="${today()}" value="${day}"></label>
 ${action('date:1',ico('ChevronRight',18),'iconButton','aria-label="Следующий день" '+(day>=today()?'disabled':''))}</div>
 <div class="quick">${page==='home'||page==='food'?action('photo',ico('Camera')+'Еда по фото','secondary'):''}
 ${action(page==='food'?'new:meal':page==='exercise'?'new:work':'add',ico('Plus',21)+(page==='exercise'?'Тренировка':page==='food'?'Приём пищи':'Добавить'),'primary')}</div></div>`
}
function hero(g){
 return `<button type="button" class="hero" data-a="player" aria-label="Мой прогресс. Уровень ${g.level}. ${g.xp} XP">
 <span class="heroTop"><span class="eyebrow">${esc(personName())} · уровень ${g.level}</span><span class="streak">${ico('Flame',16)} ${g.streak} ${word(g.streak,'день','дня','дней')} подряд</span></span>
 <strong class="rank">${g.title}</strong>
 <span class="experience"><span class="xpText"><span><b>${g.xp%100}</b> / 100 XP</span><span>до уровня ${g.level+1}</span></span>
 <span class="track"><span style="width:${g.xp%100}%"></span></span></span></button>`
}
function nutrition(s){
 const g=db.goals,k=pct(s.kcal,g.kcal);
 const ring=`<div class="ring"><svg viewBox="0 0 170 170" aria-hidden="true"><defs><linearGradient id="arc"><stop stop-color="#c9ab7b"/><stop offset="1" stop-color="#9c7a4c"/></linearGradient></defs>
 <circle class="empty" cx="85" cy="85" r="75"/><circle class="arc" cx="85" cy="85" r="75" pathLength="100" stroke-dasharray="${k} 100" transform="rotate(-90 85 85)" opacity="${k?1:0}"/></svg>
 <div><span class="ringLabel">Калории</span><b>${num(Math.round(s.kcal))}</b><small>из ${num(g.kcal)} ккал</small></div></div>`;
 let macros=[['p','Белки','#6f7d68','#ecefe8'],['f','Жиры','#b89262','#f4ede2'],['c','Углеводы','#7d8da0','#eaeef2']].map(([key,title,clr,light])=>`<div class="macro" style="--clr:${clr};--light:${light}">
 <div><b><i></i>${title}</b><span><b>${num(s[key])}</b> / ${num(g[key])} г</span></div>${bar(pct(s[key],g[key]))}</div>`).join('');
 return panel('Питание',`<div class="nutritionBody">${ring}<div class="macros">${macros}</div></div>`,'nutrition',action('settings',ico('SlidersHorizontal',16)+(db.custom?'Мои цели':'Пример целей'),'subtle'))
}
function tasks(s){
 const n=quests.filter(x=>s[x[0]]).length;
 return panel('Задания дня',`<div class="taskList">${quests.map(([k,title,val,icon])=>action(s[k]?'history:'+k:'new:'+k,
  `<span class="sprite ${k}">${px(icon,28)}</span><span class="taskName">${title}</span><span class="reward">+${val} XP</span><span class="check">${s[k]?ico('Check',16):''}</span>`,'task '+(s[k]?'done':''))).join('')}</div>`,'quests',`<span class="counter ${n===3?'all':''}">${n} из 3</span>`)
}
function water(s){
 const g=db.goals.ml,glasses=Math.min(12,Math.ceil(g/250));
 const svg=i=>`<svg viewBox="0 0 30 37" width="30" height="37" aria-hidden="true"><defs><clipPath id="w${i}"><rect y="${32-pct(s.ml-i*(g/glasses),g/glasses)*.28}" width="30" height="33"/></clipPath></defs>
 <path d="M3 4H27L24 31Q24 33 22 33H8Q6 33 6 31Z" fill="#fbfaf7" stroke="#cfd6db" stroke-width="1.4"/><path d="M4 5H26L23 32H7Z" fill="#a9bccb" clip-path="url(#w${i})"/></svg>`;
 return panel('Вода',`<div class="waterInfo">${action('history:water',`<b>${liter(s.ml)}</b> / ${liter(g)} л`,'waterVal')}${action('new:water','Другой объём','link')}</div><div class="glasses">${Array.from({length:glasses},(_,i)=>svg(i)).join('')}</div>`,'waterpanel',action('glass',ico('Plus',17)+'250 мл','blue sm'))
}
// Steps arrive from the «Ритм · Шаги» helper (Mi Fitness → Health Connect → table) and come back with sync.
const STEPS_APK='https://github.com/dskoby-maker/ritm-fit/releases/latest/download/ritm-steps.apk';
function stepsCard(){
 const map=db.steps&&typeof db.steps==='object'?db.steps:null,g=db.goals.steps||defaults.steps;
 if(!map||!Object.keys(map).length)return panel('Шаги',`<div class="stepsEmpty"><span class="sprite steps">${ico('Footprints',22)}</span><span>Шаги из Mi Fitness появятся здесь после подключения помощника «Ритм · Шаги».</span></div>`,'stepspanel wide',action('steps',ico('Link',16)+'Подключить','tint sm'));
 const n=+map[day]||0,week=Array.from({length:7},(_,i)=>plusDate(day,i-6));
 const top=Math.max(g,...week.map(d=>+map[d]||0));
 return panel('Шаги',`<div class="stepsBody"><div class="stepsNow">${action('steps',`<b>${num(n)}</b><small>из ${num(g)} шагов</small>`,'stepsVal')}${bar(pct(n,g))}</div>
 <div class="stepsWeek" aria-label="Шаги за 7 дней">${week.map(d=>`<span class="${d===day?'today':''}" title="${fmt(d,{day:'numeric',month:'long'})}: ${num(+map[d]||0)}"><i style="height:${Math.max(4,Math.round((+map[d]||0)/top*100))}%"></i><em>${['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][new Date(d+'T12:00').getDay()]}</em></span>`).join('')}</div></div>`,'stepspanel wide',`<span class="counter${n>=g?' all':''}">${n>=g?'Цель':Math.round(pct(n,g))+'%'}</span>`)
}
function stepsHelp(){
 const c=db.connection,deep=c?'intent://connect?p='+encodeURIComponent(who)+'&u='+encodeURIComponent(c.url)+'&k='+encodeURIComponent(c.key)+'#Intent;scheme=ritmsteps;package=fit.ritm.steps;S.browser_fallback_url='+encodeURIComponent(STEPS_APK)+';end':'';
 modal('Шаги из Mi Fitness',`<p>Помощник «Ритм · Шаги» берёт шаги из Health Connect, куда их передаёт Mi Fitness, и отправляет итог за день в таблицу на лист «Шаги${who==='nastya'?' · Настя':''}».</p>
 <ol><li>В Mi Fitness: «Профиль» → «Данные третьих сторон» → Health Connect → «Подключить», и разрешите запись шагов.</li>
 <li><a class="link" href="${STEPS_APK}">${ico('Download',16)} Скачать «Ритм · Шаги» (.apk)</a> и установите. Android попросит разрешить установку из этого источника.</li>
 <li>${c?'Нажмите кнопку ниже — помощник откроется уже подключённым к профилю «'+esc(personName())+'».':'Сначала подключите Google Таблицу (значок облака), затем вернитесь сюда.'}</li>
 <li>В помощнике нажмите «Разрешить доступ к шагам».</li></ol>
 ${c?`<a class="primary full" href="${esc(deep)}">${ico('Link',18)}Подключить помощника</a>`:action('cloud',ico('Cloud',18)+'Подключить таблицу','primary full')}
 <p class="hint">Шаги обновляются примерно раз в час и при открытии помощника. Если Mi Fitness давно не открывали, цифра может отставать.</p>`)
}
function workouts(){
 const m=monday(day),days=Array.from({length:7},(_,i)=>plusDate(m,i));
 const sessions=visible().filter(r=>r.type==='work'&&days.includes(r.date));
 return panel('Тренировки',`<div class="weekInfo"><span><b>${sessions.length}</b> из ${db.goals.weekly} за неделю</span><span>${num(summary(sessions).minutes)} мин</span></div>
 <div class="week">${days.map((d,i)=>action('jump:'+d,`<span>${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][i]}</span><b>${sessions.some(x=>x.date===d)?ico('Check',15):Number(d.slice(8))}</b>`,(d===day?'chosen ':'')+(sessions.some(x=>x.date===d)?'trained':''),'aria-label="'+fmt(d,{day:'numeric',month:'long'})+'" '+(d>today()?'disabled':''))).join('')}</div>`,'workpanel',action('new:work',ico('Plus',17)+'Тренировка','tint sm'))
}
function detail(r){
 const source=r.source==='Вручную'?'':' · '+esc(r.source);
 const extra=r.type==='meal'?[esc(r.slot),r.grams?num(r.grams)+' г':'',`Б ${num(r.p)}  Ж ${num(r.f)}  У ${num(r.c)}`].filter(Boolean).join(' · '):r.type==='work'?esc(r.sets||r.note):'';
 return action('edit:'+keyOf(r),`<span class="sprite ${r.type}">${px(drawing[r.type],26)}</span><span class="entrytext"><b>${esc(r.name||'Вода')}</b><small>${r.time}${source}${extra?' · '+extra:''}</small></span><strong>${r.type==='meal'?(r.source==='Вручную'?'':'≈ ')+num(r.kcal)+' ккал':r.type==='work'?num(r.minutes)+' мин':num(r.ml)+' мл'}</strong>${ico('Pencil',16)}`,'entry')
}
function diary(date=day,type='',title='Дневник'){
 let data=list(date,type);
 return panel(title,data.length?data.map(detail).join(''):`<div class="start">${ico(type==='work'?'Dumbbell':type==='meal'?'Utensils':'NotebookPen',30)}<span>За этот день пока нет записей</span>${action(type?'new:'+type:'add','Добавить запись','link')}</div>`,'history wide',data.length?action(type?'new:'+type:'add',ico('Plus',16)+'Добавить','link'):null||'')
}
function foodPage(s){
 const meals=list(day,'meal');
 return nutrition(s)+water(s)+panel('Приёмы пищи',[...new Set(slots.concat(meals.map(x=>x.slot)))].map((name,i)=>{
  let rows=meals.filter(x=>x.slot===name);return `<div class="slot"><div><b>${ico(['Sunrise','Sun','Sunset','Apple'][i]||'Utensils',19)}${esc(name)}</b><span>${rows.length?num(summary(rows).kcal)+' ккал':''}</span>${iconBtn('slot:'+i,'Plus','Добавить блюдо','tint',18)}</div>${rows.map(detail).join('')}</div>`
 }).join(''),'wide meals',action('paste',ico('ClipboardPaste',17)+'Вставить КБЖУ','link'))+diary(day,'water','Стаканы воды')
}
function exercisePage(){
 const prev=visible().filter(x=>x.type==='work').sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time)).slice(0,8);
 return workouts()+panel('Быстрый старт',`<div class="presets">${[['Dumbbell','Силовая'],['Activity','Бег'],['Footprints','Ходьба'],['PersonStanding','Пилатес'],['Target','Падел'],['Bike','Велосипед']].map(([ic,n])=>action('preset:'+n,ico(ic,18)+n,'preset')).join('')}</div>`,'quickwork')+diary(day,'work','За выбранный день')+
 (prev.length?panel('Повторить тренировку',prev.map(e=>action('repeat:'+keyOf(e),ico('RotateCcw',17)+`<b>${esc(e.name)}</b><span>${fmt(e.date,{day:'numeric',month:'long'})} · ${num(e.minutes)} мин</span>`,'repeat')).join(''),'wide'):'')
}
function statsPage(g){
 const data=Array.from({length:span},(_,i)=>{const d=plusDate(day,i-span+1);return {d,...totals(d)}});
 const modes={kcal:['Калории','ккал'],minutes:['Тренировки','мин'],ml:['Вода','мл'],p:['Белки','г'],f:['Жиры','г'],c:['Углеводы','г']};
 const top=Math.max(1,...data.map(d=>d[chart])),sum=data.reduce((a,x)=>a+x[chart],0);
 const daysCount=data.filter(d=>d[chart==='ml'?'water':chart==='minutes'?'work':'meal']).length;
 const focus=visible().filter(e=>e.date>=data[0].d&&e.date<=day).sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
 const count=visible().filter(x=>x.type==='work'&&x.date<=today()).length;
 const achievements=[['star','Первый шаг',g.days,1,'день с записью'],['fire','В ритме',g.best,3,'дня подряд'],['weight','Стальная воля',count,5,'тренировок'],['cup','Полный набор',g.perfect,1,'день со всеми заданиями']];
 return panel('Динамика',`<div class="modes">${Object.keys(modes).map(k=>action('mode:'+k,modes[k][0],k===chart?'selected':'')).join('')}</div>
  <div class="graphLegend"><b>${num(sum)} ${modes[chart][1]}</b><span>${daysCount?'В среднем '+num(sum/daysCount)+' '+modes[chart][1]+' за день с записями':'Пока нет данных за период'}</span></div>
  <div class="graph">${data.map((d,i)=>action('graph:'+d.d,`<em>${d[chart]?num(d[chart]):''}</em><i style="height:${Math.max(2,d[chart]/top*100)}%;opacity:${d[chart]?1:.16}"></i><span>${span===7?fmt(d.d,{weekday:'short'}):i%5===0?d.d.slice(-2):''}</span>`,'',`title="${d.d} · ${num(d[chart])} ${modes[chart][1]}" aria-label="${d.d}, ${num(d[chart])} ${modes[chart][1]}"`)).join('')}</div>
  <div class="scale"><span>${fmt(data[0].d,{day:'numeric',month:'long'})}</span><span>${fmt(day,{day:'numeric',month:'long'})}</span></div>`,'charts wide',`<div class="modes mini">${[7,30].map(n=>action('span:'+n,n+' дней',span===n?'selected':'')).join('')}</div>`)
  +panel('Достижения',`<div class="awards">${achievements.map(([k,title,val,goal,text])=>`<div class="award ${val>=goal?'earned':''}">${px(k,38)}<b>${title}</b><small>${goal} ${text}</small>${bar(pct(val,goal))}<span>${val>=goal?'Получено':val+' / '+goal}</span></div>`).join('')}</div>`,'wide',action('player',ico('Trophy',18)+'Мой прогресс','link'))
  +(focus.length?panel('История за период',Array.from(new Set(focus.map(e=>e.date))).map(d=>`<h3>${fmt(d,{day:'numeric',month:'long'})}</h3>${list(d).map(detail).join('')}`).join(''),'wide history'):'')
}
function render(animate=false){
 const s=totals(),g=progress();
 header();
 const warning=!storage?'Браузер не сохраняет данные. Выгрузите копию в настройках.':conflicts().length?'Есть разные версии записи. Выберите нужную.':syncError?syncError:db.skips.length?'Есть строки с ошибками в таблице.':'';
 $('#main').innerHTML=`<div class="wrap ${animate?'enter':''}">${headline()}
 ${warning?action(storage?'cloud':'settings',ico('TriangleAlert')+esc(warning),'warn'):''}
 ${page==='home'||page==='stats'?hero(g):''}<div class="grid">${page==='home'?nutrition(s)+tasks(s)+workouts()+water(s)+stepsCard()+diary():page==='food'?foodPage(s):page==='exercise'?exercisePage():statsPage(g)}</div>
 <div class="foot">${action('cloud',ico(db.connection?'Cloud':'Smartphone',16)+(db.connection?'Google Таблицы · '+cond():'На этом устройстве · Подключить Google Таблицы'),'link')}${action('help','Как начисляется XP?','link')}</div></div>`
}
function go(name){page=name;render(true);window.scrollTo({top:0,behavior:'instant'})}
function modal(title,content,cls=''){
 dlg.className=cls;
 dlg.innerHTML=`<div class="modalhead"><h2 id="modal-title">${esc(title)}</h2>${iconBtn('close','X','Закрыть')}</div><div class="modalbody">${content}<p role="alert" class="formerr"></p></div>`;
 if(!dlg.open)dlg.showModal();
 dlg.scrollTop=0;document.body.classList.add('locked')
}
function close(){if(!who){profiles(true);return}dlg.close();document.body.classList.remove('locked')}
function error(msg){const out=dlg.querySelector('.formerr');if(out){out.textContent=msg;out.scrollIntoView({block:'nearest'})}else toast(msg)}
function field(name,title,value='',kind='text',attrs='',cls=''){
 return `<label class="field ${cls}"><span>${esc(title)}</span><input name="${name}" type="${kind}" value="${esc(value)}" ${attrs}></label>`
}
const numberField=(key,title,val,max=10000,min=0,required=true)=>field(key,title,val,'number',`min="${min}" max="${max}" step="0.01" inputmode="decimal" ${required?'required':''}`);
const memo=(name,title,val,limit,ph,rows=2)=>`<label class="field"><span>${title}</span><textarea rows="${rows}" maxlength="${limit}" name="${name}" placeholder="${esc(ph)}">${esc(val)}</textarea></label>`;
function choice(key,title,options,selected){return `<label class="field"><span>${title}</span><select name="${key}">${[...new Set(options.concat(selected?[selected]:[]))].map(s=>`<option ${s===selected?'selected':''}>${esc(s)}</option>`).join('')}</select></label>`}
const ok=label=>`<button class="primary save" type="submit">${label}</button>`;
const tile=(a,k,name,help)=>action(a,`<span class="sprite ${k}">${px(k in drawing?drawing[k]:k,28)}</span><span><b>${name}</b><small>${help}</small></span>`,'menuitem');
const forKey=key=>db.items.find(x=>keyOf(x)===key);
function form(t,existing=null,seed={}){
 editRow=existing;
 const r=existing||{date:day,time:now(),...seed};
 let content=`<div class="pair">${field('date','Дата',r.date,'date',`min="1900-01-01" max="${today()}" required`)}${field('time','Время',r.time,'time','required')}</div>`;
 if(t==='meal'){
   content+=`<div class="pair">${choice('slot','Приём пищи',slots,r.slot||slotFor(r.time))}${numberField('grams','Порция, г',r.grams,100000,0,false)}</div>
   ${field('name','Блюдо',r.name,'text','required maxlength="140" placeholder="Например, поке с лососем"')}
   <div class="four">${numberField('kcal','Ккал',r.kcal,100000)}${numberField('p','Белки, г',r.p)}${numberField('f','Жиры, г',r.f)}${numberField('c','Углев., г',r.c)}</div>
   ${choice('source','Источник',['Вручную','ChatGPT','Claude','ИИ','Этикетка'],r.source||'Вручную')}
   ${memo('note','Состав и уточнения',r.note,700,'Масло, соусы, сколько съедено…')}
   ${existing?'':action('paste',ico('ClipboardPaste',18)+'Вставить расчёт из чата','link')}`
 }else if(t==='work'){
   content+=field('name','Вид тренировки',r.name,'text','required maxlength="140" placeholder="Силовая, бег, падел…" list="worktypes"')+`<datalist id="worktypes">${['Силовая','Падел','Бег','Ходьба','Пилатес','Плавание','Йога','Велосипед'].map(n=>'<option>'+n+'</option>').join('')}</datalist>`
   +numberField('minutes','Длительность, мин',r.minutes,1440,1)+memo('sets','Упражнения и подходы',r.sets,3000,'Жим гантелей — 3 × 10, 12 кг',3)+action('set',ico('Plus',17)+'Добавить упражнение','link')+'<div id="setlist"></div>'+memo('note','Заметка',r.note,700,'Как прошла тренировка?')
 }else{
   content+=numberField('ml','Количество, мл',r.ml||250,50000,1)+`<div class="modes">${[150,200,250,330,500].map(v=>action('amount:'+v,v+' мл')).join('')}</div>`
 }
 modal(existing?'Изменить запись':label[t],`<form id="entry" data-type="${t}" data-import="${esc(seed.id||'')}">${content}<div class="formbuttons">${existing?iconBtn('delete','Trash2','Удалить запись','danger'):''}${ok(existing?'Сохранить изменения':'Добавить в дневник')}</div></form>`)
}
function exerciseRow(){
 $('#setlist').insertAdjacentHTML('beforeend',`<div class="setline">${field('lift','Упражнение','','text','maxlength="80" required')}<div class="setnums">${numberField('rounds','Подходы',3,300,1)}${numberField('reps','Повторы',10,5000,1)}${numberField('kg','Вес, кг','',3000,0,false)}${iconBtn('removeSet','X','Убрать упражнение')}</div></div>`)
}
function celebrate(){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 for(let i=0;i<20;i++){
  const el=document.createElement('i');el.className='confetti';
  el.style.background=['#b89262','#d8c3a0','#6f7d68','#2a2826'][i%4];
  document.body.append(el);
  const x=(Math.random()-.5)*310;
  el.animate([{opacity:1,transform:'translate(0,0)'},{opacity:1,transform:'translate('+x+'px,-100px) rotate(140deg)',offset:.4},{opacity:0,transform:'translate('+x*1.6+'px,75px) rotate(340deg)'}],{duration:900+Math.random()*400,easing:'ease-out'}).onfinish=()=>el.remove()
 }
}
function commit(candidate,previous=null,deleted=false){
 const r=clean(candidate);
 if(r.date>today())throw Error('Выберите сегодняшний или прошедший день');
 const old=forKey(keyOf(r));
 if(previous&&(!old||old.seq!==previous.seq||old.rev!==previous.rev))throw Error('Запись уже изменилась. Откройте её заново.');
 if(!previous&&old)throw Error('В дневнике уже есть запись с этим ID.');
 const before=progress();
 db.items=db.items.filter(x=>keyOf(x)!==keyOf(r));
 if(!deleted || previous?.rev || db.connection)db.items.push({...r,pending:true,seq:uid(),rev:previous?.rev||'',deleted});
 day=r.date;
 const after=progress(),delta=after.xp-before.xp;
 close();render();if(!save())return;
 if(delta>0)celebrate();
 toast((deleted?'Запись удалена':previous?'Изменения сохранены':r.type==='water'?num(r.ml)+' мл воды добавлено':'Запись добавлена')+(delta>0?'  +'+delta+' XP':'')+(after.level>before.level?' · Уровень '+after.level+'!':''));
 if(db.connection)sync()
}
function settings(){
 const g=db.goals;
 modal('Настройки',`<form id="settings"><h3>Цели на день</h3><p class="hint">${db.custom?'Изменения применятся к обзору на этом устройстве.':'Сейчас показаны примеры. Укажите свои цели для расчёта прогресса.'}</p>
 <div class="pair">${numberField('kcal','Калории, ккал',g.kcal,100000,1)}${numberField('p','Белки, г',g.p,10000,1)}${numberField('f','Жиры, г',g.f,10000,1)}${numberField('c','Углеводы, г',g.c,10000,1)}${numberField('ml','Вода, мл',g.ml,50000,1)}${field('weekly','Тренировок в неделю',g.weekly,'number','min="1" max="40" step="1" inputmode="numeric" required')}${field('steps','Шаги в день',g.steps,'number','min="100" max="300000" step="1" inputmode="numeric" required')}</div>
 ${ok('Сохранить цели')}</form><hr>
 ${action('cloud',ico('Cloud')+'Google Таблицы <small>'+esc(cond())+'</small>','option')}
 ${action('steps',ico('Footprints')+'Шаги из Mi Fitness <small>'+(db.steps&&Object.keys(db.steps).length?'подключены':'не подключены')+'</small>','option')}
 ${action('backup',ico('Download')+'Скачать копию дневника','option')}
 ${action('restore',ico('FileUp')+'Импортировать записи','option')}
 <input id="backupFile" type="file" accept=".json,application/json" hidden>
 ${action('profiles',ico('ArrowUpRight')+'Сменить профиль <small>'+esc(personName())+'</small>','option')}
 ${installed()?'':action('install',ico('Smartphone')+'Установить на телефон','option')}
 <p class="hint">Даты и время по Мадриду. У каждого профиля свои записи и цели. В резервную копию входят записи и цели без ключа подключения.</p>`)
}
function player(){
 const g=progress();
 modal('Мой прогресс',`<div class="playerInfo"><span class="avatar big"><span class="me">${esc(initial())}</span></span><div><h2>${g.title}</h2><p>Уровень ${g.level} · Всего ${g.xp} XP</p></div></div>
 ${bar(g.xp%100)}<p class="hint">До следующего уровня осталось ${100-g.xp%100} XP</p>
 <div class="scoreRow"><div><b>${g.days}</b>дней с записями</div><div><b>${g.best}</b>лучшая серия</div><div><b>${g.perfect}</b>дней со всеми заданиями</div></div>
 <h3>Как получать опыт</h3><p>За старт начислено 20 XP. Каждое задание приносит опыт один раз за день. Каждые 100 XP открывают новый уровень.</p>
 ${quests.map(([k,n,v,ic])=>`<div class="explain">${px(ic)}${n}<b>+${v} XP</b></div>`).join('')}
 <p class="hint">Для серии достаточно любой записи в день. При исправлении или удалении записи опыт и серия пересчитываются.</p>
 ${action('tab:stats',ico('Trophy')+'Посмотреть достижения','primary full')}`)
}
function profiles(first=false){
 const card=p=>action('profile:'+p,`<span class="me">${esc(initial(p))}</span><span><b>${esc(personName(p))}</b><small>${p===who?'Сейчас открыт':'Свой дневник и цели'}</small></span>${p===who?ico('Check',18):ico('ChevronRight',18)}`,'personCard'+(p===who?' current':''));
 modal(first?'Кто ведёт дневник?':'Профиль',`<p>${first?'Выберите профиль. На этом устройстве он запомнится, сменить можно в любой момент.':'У каждого свои записи, цели и прогресс. Записи хранятся в общей Google Таблице на разных листах.'}</p>
 <div class="people">${Object.keys(PROFILES).map(card).join('')}</div>`,'profiles');
 if(first)dlg.querySelector('.modalhead [data-a="close"]')?.remove()
}
function choose(p){
 if(!profileOf(p))return;
 if(busy)throw Error('Подождите окончания синхронизации.');
 const first=!who,base=read(storeFor('daniil')),mine=read(storeFor(p));
 if(first&&p==='nastya'&&(base.items||[]).some(x=>!x.deleted)&&!(mine.items||[]).length){
   modal('Записи на этом телефоне',`<p>Здесь уже есть записи (${base.items.filter(x=>!x.deleted).length}). Перенести их в профиль Насти?</p><div class="pair">${action('enter:daniil','Это записи Даниила','secondary')}${action('move:nastya','Перенести Насте','primary')}</div>`);return
 }
 enter(p)
}
function enter(p,move=false){
 const shared=db.connection||read(storeFor(p==='nastya'?'daniil':'nastya')).connection||null;
 if(move){
   const base={...blank(),...read(storeFor('daniil'))};
   const moved={...blank(),goals:base.goals,custom:base.custom,items:base.items.filter(x=>!x.deleted).map(x=>({...x,pending:true,rev:'',seq:uid(),conflict:false,remote:null}))};
   localStorage.setItem(storeFor('nastya'),JSON.stringify(moved));
   localStorage.setItem(storeFor('daniil'),JSON.stringify({...base,items:[],last:0,skips:[]}))
 }
 try{localStorage.setItem(PROFILE_KEY,p)}catch{}
 who=p;STORE=storeFor(p);db={...blank(),...read()};db.goals={...defaults,...db.goals};
 if(!db.connection&&shared){db.connection={url:shared.url,key:shared.key,sheet:shared.sheet};db.last=0}
 save();syncError='';day=today();actual=day;page='home';close();render(true);window.scrollTo({top:0,behavior:'instant'});
 toast('Профиль: '+personName());
 if(db.connection)sync()
}
function add(){
 modal('Добавить запись',tile('photo','star','Еда по фото','Оценить порцию в ChatGPT или Claude')+tile('new:meal','meal','Приём пищи','Ввести калории и БЖУ')+tile('new:work','work','Тренировка','Время, упражнения и подходы')+tile('new:water','water','Вода','Записать объём в миллилитрах'))
}
function showHistory(type){
 const a=list(day,type);
 modal(label[type],(a.length?a.map(detail).join(''):'<p>Записей пока нет.</p>')+action('new:'+type,ico('Plus')+'Добавить запись','primary full'))
}
let photoId='',photoTime='';
function promptText(){
 const url=linkSheet()||'«Ритм — питание и тренировки»',meta=$('#foodmeta')?.value.trim(),tab=sheetName('meal',who);
 return `Оцени по фото калории, белки, жиры и углеводы всей съеденной порции, включая масло и соусы. ${meta||'Если размер порции неоднозначен, уточни его у меня.'} Кратко укажи погрешность и допущения. Дата ${day}, время ${photoTime} по Мадриду.
Это дневник профиля «${personName()}». Если коннектор позволяет, внеси результат в Google Таблицу ${url} на лист «${tab}». Прочитай заголовки в B5:M5. Проверь ID ${photoId} в столбце M и не дублируй запись. В следующую свободную строку с B6 по M запиши дату ГГГГ-ММ-ДД, время ЧЧ:ММ, блюдо, массу в г, ккал, белки, жиры, углеводы в г, приём пищи, источник (ChatGPT или Claude), допущения и ID ${photoId}. Числа без единиц. Не сохраняй фото в таблице. Проверь, что строка появилась.
Если запись невозможна, верни для импорта в приложение JSON с полями id, date, time, name, grams, kcal, p, f, c, slot, source, note. Укажи тот же ID и честно сообщи о статусе записи.`
}
function photo(){
 photoId=uid();photoTime=now();photoFile=null;
 modal('Еда по фото',`<p>Прикрепите снимок в чате с ChatGPT или Claude. Помощник оценит порцию и сможет внести КБЖУ в таблицу, если у него есть доступ на запись.</p>
 <div class="photoBox"><div id="preview"></div><div class="photobtns">${action('camera',ico('Camera')+'Снять','tint sm')}${action('album',ico('ImagePlus')+'Из галереи','tint sm')}</div>
 <input type="file" id="camera" accept="image/*" capture="environment" hidden><input type="file" id="album" accept="image/*" hidden></div>
 ${memo('foodmeta','Размер порции и состав','',400,'Например, 300 г, ложка масла, съел всё').replace('name="foodmeta"','id="foodmeta"')}
 <div id="share"></div>
 ${action('copyPrompt',ico('Copy',18)+'Скопировать задание для чата','primary full')}
 <div class="pair chats"><a class="secondary" target="_blank" rel="noopener noreferrer" href="https://chatgpt.com/">ChatGPT</a><a class="secondary" target="_blank" rel="noopener noreferrer" href="https://claude.ai/new">Claude</a></div>
 <p class="hint" id="photoHint">Вставьте задание и прикрепите фото в выбранном чате. Само приложение снимки не отправляет и не хранит.</p>
 <hr>${action('paste',ico('ClipboardPaste',18)+'Вставить ответ с КБЖУ','option')}
 ${action('cloud',ico('Cloud',19)+(db.connection?'Google Таблицы и обновление':'Подключить Google Таблицы'),'option')}`)
}
function attach(file){
 if(!file||!file.type.startsWith('image/'))return error('Выберите изображение');
 if(photoUrl)URL.revokeObjectURL(photoUrl);
 photoFile=file;photoUrl=URL.createObjectURL(file);
 $('#preview').innerHTML=`<img src="${esc(photoUrl)}" alt="Выбранное блюдо"><small>${esc(file.name)}</small>`;
 const share=navigator.canShare?.({files:[file]});
 $('#share').innerHTML=share?action('sendPhoto',ico('Send',18)+'Поделиться фото и заданием','tint full'):'';
 $('#photoHint').textContent=share?'Выберите нужный чат в меню «Поделиться». Проверьте, что фото и текст прикрепились.':'Браузер не поддерживает передачу файлов в чат. Скопируйте задание и прикрепите фото в самом чате.'
}
async function clip(text,btn){
 try{await navigator.clipboard.writeText(text);btn.innerHTML=ico('Check',18)+'Скопировано';setTimeout(()=>{if(btn.isConnected)btn.textContent='Скопировать ещё раз'},2000)}
 catch{
  dlg.querySelector('#manualCopy')?.remove();
  const t=document.createElement('textarea');t.id='manualCopy';t.readOnly=true;t.value=text;t.rows=5;btn.after(t);t.select();error('Скопируйте выделенный текст вручную.')
 }
}
function paste(){
 modal('Вставить КБЖУ',`<form id="paste"><p>Вставьте JSON из чата или строку B–M с листа «Питание». Можно также использовать такой порядок полей.</p>
 <p class="hint">Блюдо | граммы | ккал | белки | жиры | углеводы</p>
 ${memo('text','Расчёт','',10000,'Омлет | 180 | 250 | 18 | 18 | 4',5)}${ok('Проверить порцию')}</form>`)
}
const appErrors={NOSHEET:'В таблице нет листов этого профиля.',PROFILE:'Обновите скрипт Google: он ещё не знает профиль Насти.',AUTH:'Код отклонён. Проверьте подключение.',BUSY:'Таблица занята. Попробуйте позже.',FORMAT:'Неверный формат данных.',SHEET:'Код относится к другой таблице.',SIZE:'Пакет слишком большой.',DATA:'Проверьте доступ скрипта и структуру таблицы.'};
function connection(raw){
 const [url,key]=raw.trim().split('#');
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]{12,}\/exec$/.test(url)||!/^[a-f0-9]{64}$/i.test(key))throw Error('Вставьте весь код из меню «Ритм» в таблице, включая часть после #.');
 return {url,key,sheet:linkSheet()?.match(/\/d\/([\w-]+)/)?.[1]||''}
}
function connectDialog(){
 const conf=db.connection,skips=db.skips,link=linkSheet();
 const file=link?`<a class="option sheet" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${ico('FileSpreadsheet')}Открыть мою таблицу</a>`:'';
 let issues=conflicts().map(r=>`<div class="issue"><b>Разные версии · ${esc(r.date)}</b><p>На устройстве — ${esc(describe(r))}</p><p>В таблице — ${esc(describe(r.remote))}</p>
 ${action('remote:'+keyOf(r),'Взять из таблицы','sm secondary')}${action('keep:'+keyOf(r),'Оставить свою','sm tint')}</div>`).join('');
 if(skips.length)issues+=`<p class="hint">Пропущены строки с ошибками или повторным ID. Проверьте ${esc(skips.slice(0,8).join(', '))}.</p>`;
 const status=conf?`<div class="connected">${ico('CloudCheck',24)}<div><b>${esc(cond())}</b><small>${db.last?'Последнее обновление '+new Date(db.last).toLocaleString('ru-RU',{timeZone:'Europe/Madrid'}):'Ожидаем первое обновление'}</small></div></div>
 <p>Пока дневник открыт, он проверяет изменения раз в минуту. В очереди — ${pending().length}.</p>
 ${action('refresh',ico('RefreshCw',19)+(busy?'Обновляю…':'Обновить сейчас'),'primary full',busy?'disabled':'')}
 ${issues}${file}${action('disconnect',ico('Unplug')+'Отключить на этом устройстве','option')}
`:`<p>Записи пока хранятся в этом браузере. После подключения дневник будет получать блюда из чата через таблицу и отправлять туда ваши записи.</p>
 ${file}
 <details ${conf?'':'open'}><summary>Как подключить в первый раз</summary>
 <ol><li>На компьютере откройте таблицу и выберите «Расширения» → Apps Script.</li>
 <li>Вставьте код в пустой проект вместо примера и сохраните его.</li></ol>
 ${action('copyScript',ico('Copy',18)+'Скопировать скрипт','tint full')}
 <ol start="3"><li>В разделе «Развернуть» выберите «Новое развёртывание» → «Веб-приложение». Выполнять от своего имени, доступ «Все». Таблицу оставьте закрытой. Для чтения и записи скрипт проверяет секретный код.</li>
 <li>Разверните проект. В редакторе запустите <b>setupRitm</b>, подтвердите доступ Google и вернитесь к таблице.</li>
 <li>Вставьте сюда всю строку из окна «Подключение Ритма». Получить её снова можно в меню «Ритм» после обновления таблицы.</li></ol></details>
 <form id="pairing">${field('connection','Код подключения','','password','required autocomplete="off" placeholder="https://script.google.com/…/exec#…"')}
 <p class="hint">Код хранится в этом браузере. Не передавайте его в чат и другим людям.</p>
 ${pending().length?`<label class="consent"><input required type="checkbox">Отправить в таблицу местные записи (${pending().length}) при подключении</label>`:''}
 ${ok('Проверить и подключить')}</form>`;
 modal('Google Таблицы',`<div id="connectView">${syncError?'<p class="err">'+esc(syncError)+'</p>':''}${status}</div>`)
}
function describe(r){
 if(!r||r.deleted)return 'удалено';
 return [r.name||'Вода',r.time,r.type==='meal'?[r.kcal+' ккал',r.p,r.f,r.c,r.note].join(' · '):r.type==='work'?[r.minutes+' мин',r.sets,r.note].join(' '):r.ml+' мл'].join(' · ')
}
async function request(conf,changes){
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),28000);
 try{
  const response=await fetch(conf.url,{method:'POST',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',signal:ctrl.signal,headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({op:'sync',key:conf.key,sheet:conf.sheet,profile:who,changes})});
  if(!response.ok)throw Error('HTTP '+response.status);
  const x=await response.json();
  if(x.error)throw Error(appErrors[x.error]||appErrors.DATA);
  if((x.profile||'daniil')!==who)throw Error(appErrors.PROFILE);
  if(x.app!=='ritm'||x.version!==1||!Array.isArray(x.items)||!Array.isArray(x.skip)||!Array.isArray(x.blocked)||!/^[\w-]{10,}$/.test(x.sheet))throw Error(appErrors.FORMAT);
  if(conf.sheet&&x.sheet!==conf.sheet)throw Error(appErrors.SHEET);
  x.items=x.items.map(r=>({...clean(r),rev:String(r.rev)}));
  if(x.steps&&typeof x.steps==='object'){const st={};for(const [d,n] of Object.entries(x.steps))if(isoDay(d)&&Number.isFinite(+n)&&+n>=0)st[d]=Math.round(+n);x.steps=st}else x.steps=null;
  return x
 }finally{clearTimeout(timer)}
}
async function sync(pair=null,force=false){
 const conf=pair||db.connection;if(!conf||busy||!who)return;
 busy=true;$('#cloud').innerHTML=cloudBtn();
 const refreshDlg=()=>{if(dlg.open&&$('#connectView')&&db.connection)connectDialog()};
 refreshDlg();
 let ok=false;
 try{
   let pre;
   if(pair){
    pre=await request(pair,[]);
    db.connection={...pair,sheet:pre.sheet};conf.sheet=pre.sheet;save()
   }
   const sent=pending().slice(0,25);
   const before=progress();
   const x=pre&&!sent.length?pre:await request(conf,sent);
   const hold=conflicts().map(keyOf);
   db.items=reconcile(db.items,x.items,sent,x.blocked.concat(hold));db.skips=x.skip;if(x.steps)db.steps=x.steps;
   db.last=Date.now();syncError='';save();ok=true;
   const after=progress();
   if(after.xp>before.xp){toast('Записи из таблицы · +'+(after.xp-before.xp)+' XP');celebrate()}
   else if((pair||force)&&!conflicts().length)toast('Таблица обновлена')
 }catch(e){
    syncError=Object.values(appErrors).includes(e.message)?e.message:'Связь с таблицей прервалась. Проверьте код и сеть.';
    if(pair&&dlg.open)error(syncError)
 }finally{
   busy=false;render();refreshDlg();
   if(ok&&pending().length&&!conflicts().length)setTimeout(()=>sync(),800)
 }
}
function resolve(key,keep){
 const r=forKey(key);if(!r?.conflict)return;
 const server=r.remote;db.items=db.items.filter(x=>keyOf(x)!==key);
 if(keep&&(!r.deleted||server))db.items.push({...clean(r),seq:uid(),rev:server?.rev||'',deleted:!!r.deleted,pending:true});
 else if(!keep&&server)db.items.push(server);
 save();render();connectDialog();if(keep)sync()
}
function backup(){
 const a=document.createElement('a'),data={ritm:1,goals:db.goals,custom:db.custom,items:visible().map(clean)};
 a.download='ritm-'+who+'-'+today()+'.json';
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
let imported;
async function restore(file){
 if(!file)return;
 if(file.size>5000000)throw Error('Файл больше 5 МБ');
 const b=JSON.parse(await file.text());
 if(b.ritm!==1||!Array.isArray(b.items))throw Error('Выберите резервную копию Ритма');
 const map=new Map();
 for(const x of b.items){
  const r=clean(x);if(r.date>today())throw Error('Запись из будущего');
  if(!forKey(keyOf(r)))map.set(keyOf(r),r)
 }
 const goals={};
 for(const k of Object.keys(defaults))goals[k]=numVal(b.goals?.[k]??defaults[k],k==='weekly'?40:k==='steps'?300000:k==='ml'?50000:k==='kcal'?100000:10000,1);
 imported={rows:[...map.values()],goals,custom:!!b.custom};
 modal('Импорт записей',`<p>Новых записей — ${map.size}. Записи с уже существующим ID останутся без изменений. ${db.connection?'Новые записи будут отправлены в таблицу.':''}</p>
 <label class="consent"><input type="checkbox" id="importGoals">Восстановить цели из копии</label>${action('acceptImport','Импортировать','primary full')}`)
}
function changeDate(d){if(!isoDay(d)||d>today())return;day=d;render(true)}
function confirmBox(title,body,act,btn){
 modal(title,`<p>${body}</p><div class="pair">${action('close','Отмена','secondary')}${action(act,btn,'danger')}</div>`)
}
async function click(a,el){
 const [op,...rest]=a.split(':'),k=rest.join(':');
 if(op==='tab'){close();go(k);return}
 if(op==='date'){changeDate(plusDate(day,+k));return}
 if(op==='jump'){changeDate(k);return}
 if(op==='graph'){day=k;go('home');return}
 if(op==='close'){close();return}
 if(op==='settings'){settings();return}
 if(op==='steps'){stepsHelp();return}
 if(op==='player'||op==='help'){player();return}
 if(op==='profiles'){profiles();return}
 if(op==='install'){await install();return}
 if(op==='profile'){choose(k);return}
 if(op==='enter'){enter(k);return}
 if(op==='move'){enter(k,true);return}
 if(op==='add'){add();return}
 if(op==='new'){form(k);return}
 if(op==='slot'){form('meal',null,{slot:[...new Set(slots.concat(list(day,'meal').map(x=>x.slot)))][+k]});return}
 if(op==='edit'){const r=forKey(k);if(r.conflict){connectDialog();return}form(r.type,r);return}
 if(op==='history'){showHistory(k);return}
 if(op==='preset'){form('work',null,{name:k});return}
 if(op==='repeat'){const r=forKey(k);form('work',null,{name:r.name,minutes:r.minutes,sets:r.sets});return}
 if(op==='set'){exerciseRow();return}
 if(op==='removeSet'){el.closest('.setline').remove();return}
 if(op==='glass'){commit({id:uid(),date:day,time:now(),type:'water',ml:250,source:'Вручную'});return}
 if(op==='amount'){$('#entry [name="ml"]').value=k;return}
 if(op==='delete'){confirmBox('Удалить запись?',esc(describe(editRow))+(db.connection?'. Изменение передастся в таблицу.':''),'deleteYes','Удалить');return}
 if(op==='deleteYes'){commit(editRow,editRow,true);return}
 if(op==='photo'){photo();return}
 if(op==='album'||op==='camera'){$('#'+op).click();return}
 if(op==='sendPhoto'){
  try{await navigator.share({files:[photoFile],text:promptText()})}
  catch(e){if(e.name!=='AbortError')error('Прикрепите снимок в чате вручную.')}return
 }
 if(op==='copyPrompt'){await clip(promptText(),el);return}
 if(op==='paste'){paste();return}
 if(op==='mode'){chart=k;render();return}
 if(op==='span'){span=+k;render();return}
 if(op==='backup'){backup();return}
 if(op==='restore'){$('#backupFile').click();return}
 if(op==='acceptImport'){
   const ids=new Set(db.items.map(keyOf));db.items.push(...imported.rows.filter(r=>!ids.has(keyOf(r))).map(r=>({...r,seq:uid(),pending:true})));
   if($('#importGoals').checked){db.goals=imported.goals;db.custom=imported.custom}
   close();save();render();toast('Импорт завершён');if(db.connection)sync();return
 }
 if(op==='cloud'){connectDialog();return}
 if(op==='refresh'){await sync(null,true);return}
 if(op==='remote'||op==='keep'){resolve(k,op==='keep');return}
 if(op==='copyScript'){
   const r=await fetch('Code.gs.txt');const text=await r.text();
   if(!r.ok||!text.includes('function setupRitm'))throw Error('Не удалось загрузить скрипт');
   await clip(text,el);return
 }
 if(op==='disconnect'){
   if(busy)throw Error('Подождите окончания синхронизации.');
   confirmBox('Отключить таблицу?','Код подключения будет удалён из браузера. Все записи останутся на этом устройстве. В Google Таблицах ничего не изменится.','unpair','Отключить');return
 }
 if(op==='unpair'){
   if(busy)throw Error('Дождитесь окончания синхронизации.');
   db.connection=null;db.last=0;db.skips=[];syncError='';save();close();render();return
 }
}
document.addEventListener('click',e=>{
 const el=e.target.closest('button[data-a]');
 if(el&&!el.disabled)click(el.dataset.a,el).catch(e=>error(e.message));
 if(e.target===dlg){const b=dlg.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()}
});
dlg.addEventListener('close',()=>{document.body.classList.remove('locked');if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=null;photoFile=null});
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.id==='day')changeDate(t.value);
 if(t.id==='album'||t.id==='camera')attach(t.files[0]);
 if(t.id==='backupFile')restore(t.files[0]).catch(e=>error('Ошибка чтения копии. '+e.message))
});
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target,data=Object.fromEntries(new FormData(f));
 try{
   if(f.id==='settings'){
    const goals={};for(const k of Object.keys(defaults))goals[k]=Number(data[k]);
    db.goals=goals;db.custom=true;close();render();if(save())toast('Цели сохранены');return
   }
   if(f.id==='entry'){
     const type=f.dataset.type;
     if(type==='work')for(const el of f.querySelectorAll('.setline')){
       const [name,n,r,kg]=[...el.querySelectorAll('input')].map(e=>e.value.trim());
       data.sets+=(data.sets?'\n':'')+name+' — '+n+' × '+r+(kg?', '+kg+' кг':'')
     }
     commit({...editRow,...data,type,id:editRow?.id||f.dataset.import||uid(),source:data.source||editRow?.source||'Вручную'},editRow);return
   }
   if(f.id==='paste'){
     const r=parseFood(data.text,{date:day,time:now(),id:uid()});
     if(forKey(keyOf(r)))throw Error('Это блюдо уже есть в дневнике.');
     form('meal',null,r);return
   }
   if(f.id==='pairing'){
     const conf=connection(data.connection);f.querySelector('button').disabled=true;
     await sync(conf,true);f.querySelector('button').disabled=false
   }
 }catch(err){error(err instanceof SyntaxError?'В ответе неполный JSON. Скопируйте его целиком.':err.message)}
});
function pulse(){
 const t=today();
 if(actual!==t){if(day===actual)day=t;actual=t;render()}
 if(!document.hidden&&db.connection&&Date.now()-db.last>15000)sync()
}
window.addEventListener('storage',e=>{if(e.key===STORE&&!busy){db={...db,...read()};render()}});
dlg.addEventListener('cancel',e=>{if(!who)e.preventDefault()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pulse()});
window.addEventListener('online',pulse);setInterval(pulse,60000);
// Installable app: offline shell and the system install prompt.
let installPrompt=null;
const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e});
window.addEventListener('appinstalled',()=>{installPrompt=null;toast('«Ритм» установлен на телефон')});
if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost'))navigator.serviceWorker.register('sw.js').catch(()=>{});
async function install(){
 if(installPrompt){installPrompt.prompt();const c=await installPrompt.userChoice;installPrompt=null;if(c.outcome==='accepted')close();return}
 const ios=/iPhone|iPad|iPod/.test(navigator.userAgent);
 modal('Установить «Ритм»',ios?`<ol><li>Откройте эту страницу в Safari.</li><li>Нажмите «Поделиться» внизу экрана.</li><li>Выберите «На экран Домой» и нажмите «Добавить».</li></ol>`:
 `<ol><li>Откройте эту страницу в Chrome.</li><li>Нажмите меню ⋮ в правом верхнем углу.</li><li>Выберите «Установить приложение» или «Добавить на главный экран» → «Установить».</li></ol><p class="hint">Записи и профиль сохранятся: приложение использует те же данные, что и сайт в Chrome.</p>`)
}
render(true);
if(!who)profiles(true);else if(db.connection)sync();


