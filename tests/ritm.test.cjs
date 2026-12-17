// Run with Node.js 18+. No network. These sheets exist only in process memory.
const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto')
const test=require('node:test'),assert=require('node:assert/strict')
const core=fs.readFileSync('dist/core.js','utf8')
const bridge=fs.readFileSync('dist/Code.gs.txt','utf8')
const client=vm.runInNewContext(core+'\n;({clean,parseFood,summary,game,plusDate,monday,reconcile,fields})')
const {clean,parseFood,summary,game,plusDate,monday,reconcile}=client
const base={date:'2026-12-16',time:'13:10'}
const food=clean({...base,id:'a',type:'meal',name:'Обед',grams:'200',kcal:410,p:25,f:10,c:55,source:'Claude'})
const drink=clean({...base,id:'b',type:'water',ml:250})
const work=clean({...base,id:'c',type:'work',name:'Силовая',minutes:45,sets:'Тяга 2 × 8'})
function mockSheet(n){
 const data=Array.from({length:5},()=>[]);
 data[4][1]='Дата';data[4][n]='ID'
 return {data,getLastRow:()=>data.length,getMaxRows:()=>500,
 getRange(r,c,h=1,w=1){
  const values=()=>Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>data[r-1+i]?.[c-1+j]??''))
  const update=a=>a.forEach((row,i)=>row.forEach((cell,j)=>{if(!data[r-1+i])data[r-1+i]=[];data[r-1+i][c-1+j]=cell}))
  return {getValues:values,getValue:()=>values()[0][0],setValue:v=>update([[v]]),setValues:update,
    clearContent:()=>update([Array(w).fill('')]),setNumberFormats:()=>{},setNumberFormat:()=>{}}
 }}
}
function server(){
 const tabs={'Питание':mockSheet(12),'Тренировки':mockSheet(8),'Вода':mockSheet(5),'Шаги':mockSheet(5),'Шаги · Настя':mockSheet(5),'Питание · Настя':mockSheet(12),'Тренировки · Настя':mockSheet(8),'Вода · Настя':mockSheet(5)}
 const book={getSheetByName:n=>tabs[n],getSpreadsheetTimeZone:()=>'Europe/Madrid',getId:()=>'spreadsheet-test'}
 const ctx={
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='key'?'test':'spreadsheet-test'})},
  SpreadsheetApp:{openById:()=>book,flush:()=>{}},
  LockService:{getScriptLock:()=>({tryLock:()=>true,hasLock:()=>true,releaseLock(){}})},
  Utilities:{formatDate:()=>'2026-12-17 14:30',getUuid:crypto.randomUUID,DigestAlgorithm:{},Charset:{},computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),base64EncodeWebSafe:b=>b.toString('base64url')},
  ContentService:{MimeType:{},createTextOutput:t=>({setMimeType:()=>JSON.parse(t)})}}
 const doPost=vm.runInNewContext(bridge+'\n;doPost',ctx)
 const sync=(changes=[],key='test',sheet=book.getId(),profile)=>doPost({postData:{contents:JSON.stringify({op:'sync',changes,key,sheet,profile})}})
 const steps=(days,profile,key='test')=>doPost({postData:{contents:JSON.stringify({op:'steps',days,key,profile,source:'Mi Fitness'})}})
 return {sync,tabs,steps}
}
test('Script contains the shared schema',()=>assert(bridge.endsWith(core.split('function plusDate')[0])))
test('Connector row → normalized record → overview',()=>{
 const {sync,tabs}=server()
 tabs.Питание.data.push(['','16.12.2026','9:13','Омлет',170,310,'18,5',20,10,'Завтрак','ChatGPT','Оценка',''])
 const x=sync();assert.equal(x.items.length,1);const r=x.items[0]
 assert.equal(r.time,'09:13'); assert.equal(r.date,base.date);assert.equal(r.p,18.5); assert.equal(r.id,sync().items[0].id)
 assert.equal(summary(x.items).kcal,310)
})
test('All three types round trip, retries do not duplicate; edits and delete use revisions',()=>{
 const {sync}=server()
 const x=sync([food,drink,work]);assert.equal(x.items.length,3);assert.equal(sync([food,drink,work]).items.length,3)
 for(const original of [food,drink,work]){
  const stored=sync().items.find(x=>x.type===original.type)
  assert.deepEqual(clean(stored),original)
 }
 const edit={...x.items[0],kcal:480};const next=sync([edit])
 assert.equal(next.items[0].kcal,480);assert.equal(sync([edit]).blocked.length,0)
 assert.equal(sync([{...edit,kcal:610}]).blocked[0],'meal:a')
 assert.equal(sync([{...edit,deleted:true}]).blocked.length,1)
 const del={...next.items[0],deleted:true}
 assert.equal(sync([del]).items.length,2);assert.equal(sync([del]).blocked.length,0)
})
test('Auth, malformed input, formula escaping and duplicate ID handling',()=>{
 const {sync,tabs}=server()
 assert.equal(sync([food],'bad').error,'AUTH');assert.equal(sync([food],'test','different').error,'SHEET')
 assert.equal(sync([work,{...drink,ml:-3}]).error,'DATA');assert.equal(sync().items.length,0)
 sync([{...food,name:'=2+2'}]);assert.equal(tabs.Питание.data[5][3],"'=2+2")
 tabs.Питание.data.push([...tabs.Питание.data[5]])
 assert.equal(sync().skip.length,1);assert.equal(sync().items.length,1)
})
test('No double XP. Editing history recomputes streaks, rewards and Monday dates',()=>{
 const r=[food,drink,work,{...food,id:'other'}]
 assert.equal(game(r,base.date).xp,70)
 assert.equal(game([...r,...r.map(x=>({...x,date:plusDate(x.date,-1)}))],base.date).level,2)
 assert.equal(game(r,plusDate(base.date,1)).streak,1)
 assert.equal(game(r,plusDate(base.date,2)).streak,0)
 assert.equal(game(r,base.date).perfect,1)
 assert.equal(monday('2026-12-20'),'2026-12-14')
 assert.equal(plusDate('2026-12-31',1),'2027-01-01')
 assert.equal(summary([...r,{...work,deleted:true}]).minutes,45)
})
test('Import from chat and manual paste, revisions and a change during upload',()=>{
 const a=parseFood(JSON.stringify(food),base);assert.equal(a.name,food.name)
 const b=parseFood('Омлет | 180 | 250 | 18 | 18 | 4',{...base,id:'b'});assert.equal(b.kcal,250)
 assert.throws(()=>clean({...food,date:'2026-02-31'}));assert.throws(()=>clean({...food,kcal:''}))
 const local={...food,pending:true,seq:'1'},cloud={...food,rev:'v1'}
 assert.equal(reconcile([local],[cloud],[local],[]).length,1)
 const newer={...local,kcal:550,seq:'2'}
 const merged=reconcile([newer],[cloud],[local],[]);assert.equal(merged[0].rev,'v1');assert.equal(merged[0].kcal,550)
 assert.equal(reconcile([newer],[cloud],[newer],['meal:a'])[0].conflict,true)
})

test('Profiles write to their own sheets and never mix',()=>{
 const {sync,tabs}=server()
 const a=sync([food]);assert.equal(a.profile,'daniil');assert.equal(tabs['Питание'].data.length,6)
 const n=sync([{...food,id:'n1',name:'Салат'}],'test','spreadsheet-test','nastya')
 assert.equal(n.profile,'nastya');assert.equal(n.items.length,1);assert.equal(n.items[0].name,'Салат')
 assert.equal(tabs['Питание · Настя'].data[5][3],'Салат');assert.equal(tabs['Питание'].data.length,6)
 assert.equal(sync().items.length,1);assert.equal(sync().items[0].name,'Обед')
 assert.equal(sync([],'test','spreadsheet-test','someone').error,'FORMAT')
 delete tabs['Вода · Настя'];assert.equal(sync([],'test','spreadsheet-test','nastya').error,'NOSHEET')
})
test('Steps: one row per day, updates in place, per profile, returned with sync',()=>{
 const {sync,tabs,steps}=server()
 let x=steps([{date:'2026-12-16',steps:8123},{date:'2026-12-17',steps:2701}])
 assert.equal(x.saved,2);assert.deepEqual(x.steps,{'2026-12-17':2701,'2026-12-16':8123})
 x=steps([{date:'2026-12-17',steps:4005}]);assert.equal(x.saved,1);assert.equal(tabs['Шаги'].data.length,7)
 assert.equal(tabs['Шаги'].data[6][2],4005);assert.equal(tabs['Шаги'].data[6][4],'Mi Fitness');assert.equal(tabs['Шаги'].data[6][5],'steps-2026-12-17')
 assert.equal(steps([{date:'2026-12-17',steps:4005}]).saved,0)
 assert.equal(sync().steps['2026-12-17'],4005)
 steps([{date:'2026-12-17',steps:900}],'nastya');assert.equal(tabs['Шаги · Настя'].data[5][2],900);assert.equal(sync().steps['2026-12-17'],4005)
 assert.equal(steps([{date:'2026-12-17',steps:10}],undefined,'bad').error,'AUTH')
 assert.equal(steps([{date:'17.12.2026',steps:10}]).error,'DATA')
 assert.equal(steps([]).error,'FORMAT')
 delete tabs['Шаги · Настя'];assert.equal(steps([{date:'2026-12-17',steps:1}],'nastya').error,'NOSHEET')
})
