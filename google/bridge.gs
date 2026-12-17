// Ритм. Вставьте этот файл целиком в Расширения → Apps Script таблицы.
// Разверните веб-приложение от своего имени, доступ «Все». Таблицу не публикуйте.
// Один раз выполните setupRitm из редактора. Не передавайте код подключения другим людям.
function setupRitm() {
  const sh=SpreadsheetApp.getActiveSpreadsheet();
  if(!sh)throw Error('Откройте Apps Script из таблицы «Ритм»');
  checkSheets_(sh,'daniil');
  const props=PropertiesService.getScriptProperties();
  props.setProperty('sheet',sh.getId());
  if(!props.getProperty('key'))props.setProperty('key',newKey_());
  showRitmCode();
}
function newKey_(){return (Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'')}
function onOpen(){
  SpreadsheetApp.getUi().createMenu('Ритм').addItem('Код подключения','showRitmCode').addItem('Сменить код','resetRitmCode').addToUi()
}
function resetRitmCode(){
  const ui=SpreadsheetApp.getUi();
  if(ui.alert('Сменить код?','Все устройства потребуется подключить заново.',ui.ButtonSet.YES_NO)!==ui.Button.YES)return;
  PropertiesService.getScriptProperties().setProperty('key',newKey_());
  showRitmCode()
}
function showRitmCode(){
  const props=PropertiesService.getScriptProperties(), url=ScriptApp.getService().getUrl();
  if(!url||!props.getProperty('sheet')){SpreadsheetApp.getUi().alert('Разверните веб-приложение и запустите setupRitm.');return}
  const code=url.replace(/\/dev$/,'/exec')+'#'+props.getProperty('key');
  const box=HtmlService.createHtmlOutput('<div style="font:16px/1.5 Arial;padding:12px">Скопируйте всю строку и вставьте в «Ритм» в разделе Google Таблицы.<textarea style="width:100%;margin:12px 0;height:106px" readonly onclick="this.select()">'+code+'</textarea>Храните этот код как пароль. Не отправляйте его в чат.</div>').setWidth(465).setHeight(260);
  SpreadsheetApp.getUi().showModalDialog(box,'Подключение «Ритма»')
}
function checkSheets_(book,profile){
  for(const t of kinds){
    const sheet=book.getSheetByName(sheetName(t,profile));
    if(!sheet)throw Error('Не найден лист '+sheetName(t,profile));
    const cols=sheet.getRange(5,2,1,fields(t).length).getValues()[0];
    if(cols[0]!=='Дата'||cols[cols.length-1]!=='ID')throw Error('Проверьте заголовки таблицы')
  }
}
function out_(data){
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON)
}
function doGet(){return out_({app:'ritm',version:1,profiles:Object.keys(PROFILES)})}
function doPost(e){
  let lock;
  try {
    if(!e.postData||e.postData.contents.length>500000) return out_({error:'SIZE'});
    const data=JSON.parse(e.postData.contents);
    const props=PropertiesService.getScriptProperties();
    const key=props.getProperty('key');
    if(!key||typeof data.key!=='string'||data.key!==key)return out_({error:'AUTH'});
    const isSteps=data.op==='steps';
    if(isSteps?(!Array.isArray(data.days)||!data.days.length||data.days.length>62):(data.op!=='sync'||!Array.isArray(data.changes)||data.changes.length>80))return out_({error:'FORMAT'});
    const profile=profileOf(data.profile);
    if(!profile)return out_({error:'FORMAT'});
    lock=LockService.getScriptLock();
    if(!lock.tryLock(12000))return out_({error:'BUSY'});
    const book=SpreadsheetApp.openById(props.getProperty('sheet'));
    if(data.sheet && data.sheet!==book.getId())return out_({error:'SHEET'});
    if(isSteps){
      const sh=book.getSheetByName(stepsSheet_(profile));
      if(!sh)return out_({error:'NOSHEET'});
      return out_(saveSteps_(book,sh,data.days,data.source,profile))
    }
    if(kinds.some(t=>!book.getSheetByName(sheetName(t,profile))))return out_({error:'NOSHEET'});
    checkSheets_(book,profile);
    const edits=data.changes.map(x=>({value:clean(x),deleted:x.deleted===true,rev:x.rev||''}));
    return out_(snapshot_(book,edits,profile))
  } catch(err){return out_({error:'DATA'})}
  finally{if(lock&&lock.hasLock())lock.releaseLock()}
}
function date_(v,zone){
  if(v instanceof Date)return Utilities.formatDate(v,zone,'yyyy-MM-dd');
  if(typeof v==='number')return new Date(Math.round((v-25569)*86400000)).toISOString().slice(0,10);
  return String(v).trim().replace(/^(\d\d)[.\/](\d\d)[.\/](\d{4})$/,'$3-$2-$1')
}
function time_(v,zone){
  if(v instanceof Date)return Utilities.formatDate(v,zone,'HH:mm');
  if(typeof v==='number'){
    const n=Math.round(v*1440)%1440;
    return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
  }
  return String(v||'12:00').trim().replace(/^(\d):/,'0$1:').slice(0,5)
}
function rev_(r){
  const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(fields(r.type).map(k=>r[k])),Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes).slice(0,22)
}
function safeCell_(v){return typeof v==='string'&&/^[=+@'\-]/.test(v)?"'"+v:v}
function snapshot_(book,changes,profile){
  const cache=new Map(),skip=[],locked=new Set(),blocked=[],zone=book.getSpreadsheetTimeZone();
  for(const t of kinds){
    const sheet=book.getSheetByName(sheetName(t,profile));
    const keys=fields(t),count=sheet.getLastRow()-5;
    if(count<=0)continue;
    const rows=sheet.getRange(6,2,count,keys.length).getValues();
    rows.forEach((v,i)=>{
      if(v.every(a=>a===''))return;
      const raw={type:t};
      keys.forEach((k,j)=>raw[k]=v[j]);
      if(raw.id!=='')locked.add(keyOf(raw));
      try{
        raw.date=date_(raw.date,zone);raw.time=time_(raw.time,zone);
        const missing=raw.id==='';
        if(missing)raw.id=Utilities.getUuid();
        const value=clean(raw);
        if(missing)sheet.getRange(i+6,keys.length+1).setValue(value.id);
        const key=keyOf(value);
        if(cache.has(key)){cache.get(key).ambiguous=true;throw Error('dup')}
        cache.set(key,{value:{...value,rev:rev_(value)},index:i+6})
      }catch(err){skip.push(sheetName(t,profile)+' '+(i+6))}
    })
  }
  for(const edit of changes){
    const r=edit.value,k=keyOf(r),old=cache.get(k),keys=fields(r.type);
    if(old&&old.ambiguous){blocked.push(k);continue}
    if(old&&!edit.deleted&&equalRows(r,old.value))continue;
    if(!old&&edit.deleted&&!locked.has(k))continue;
    if(old?old.value.rev!==edit.rev:!!edit.rev||locked.has(k)){
      blocked.push(k);continue
    }
    const sh=book.getSheetByName(sheetName(r.type,profile)),at=old?old.index:Math.max(sh.getLastRow()+1,6);
    if(at>sh.getMaxRows())sh.insertRowsAfter(sh.getMaxRows(),200);
    if(old&&String(sh.getRange(at,1+keys.length).getValue())!==r.id){blocked.push(k);continue}
    const range=sh.getRange(at,2,1,keys.length);
    if(edit.deleted){range.clearContent();cache.delete(k);continue}
    const row=keys.map(key=>safeCell_(r[key]));
    row[0]=Math.round(Date.parse(r.date)/86400000)+25569;
    row[1]=(+r.time.slice(0,2)*60+ +r.time.slice(3))/1440;
    sh.getRange(at,2,1,2).setNumberFormats([['yyyy-mm-dd','hh:mm']]);
    sh.getRange(at,keys.length+1).setNumberFormat('@');
    range.setValues([row]);
    cache.set(k,{value:{...r,rev:rev_(r)},index:at})
  }
  SpreadsheetApp.flush();
  const steps=readSteps_(book,profile);
  return {app:'ritm',version:1,profile,steps,items:Array.from(cache.values()).map(x=>x.value),blocked,skip,sheet:book.getId()}
}
// Steps: one row per day on «Шаги» (Nastya: «Шаги · Настя»). Columns B–F: date | steps | updated | source | ID.
function stepsSheet_(profile){return 'Шаги'+PROFILES[profileOf(profile)||'daniil'][1]}
function stepRows_(sh,zone){
  const count=sh.getLastRow()-5,rows=new Map();
  if(count<=0)return rows;
  sh.getRange(6,2,count,2).getValues().forEach((v,i)=>{
    if(v[0]==='')return;
    const d=date_(v[0],zone);
    if(isoDay(d))rows.set(d,{index:i+6,steps:+v[1]||0})
  });
  return rows
}
function readSteps_(book,profile){
  const sh=book.getSheetByName(stepsSheet_(profile));
  if(!sh)return null;
  const out={},rows=[...stepRows_(sh,book.getSpreadsheetTimeZone()).entries()].sort((a,b)=>a[0]<b[0]?1:-1).slice(0,62);
  rows.forEach(([d,x])=>out[d]=x.steps);
  return out
}
function saveSteps_(book,sh,days,source,profile){
  const zone=book.getSpreadsheetTimeZone(),rows=stepRows_(sh,zone),now=Utilities.formatDate(new Date(),zone,'yyyy-MM-dd HH:mm');
  const from=String(source||'Health Connect').trim().slice(0,60)||'Health Connect';
  for(const day of days){
    const d=String(day&&day.date||''),n=Math.round(Number(day&&day.steps));
    if(!isoDay(d)||!Number.isFinite(n)||n<0||n>300000)return {error:'DATA'}
  }
  let saved=0;
  for(const day of days){
    const d=String(day.date),n=Math.round(Number(day.steps)),old=rows.get(d);
    if(old&&old.steps===n)continue;
    const at=old?old.index:Math.max(sh.getLastRow()+1,6);
    if(at>sh.getMaxRows())sh.insertRowsAfter(sh.getMaxRows(),200);
    sh.getRange(at,2,1,2).setNumberFormats([['yyyy-mm-dd','#,##0']]);
    sh.getRange(at,6).setNumberFormat('@');
    sh.getRange(at,2,1,5).setValues([[Math.round(Date.parse(d)/86400000)+25569,n,now,from,'steps-'+d]]);
    rows.set(d,{index:at,steps:n});saved++
  }
  SpreadsheetApp.flush();
  return {app:'ritm',version:1,profile,saved,steps:readSteps_(book,profile)}
}
