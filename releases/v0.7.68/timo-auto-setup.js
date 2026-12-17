'use strict';
(()=>{
const $=id=>document.getElementById(id),K='timoAutomationSettingsV1',KG='timoGenerationKeywordGroupsV1',KGB='timoGenerationKeywordGroupsBackupV1',HM='timoHandleMetaV1',DB='TIMO_HANDLES_V1',BDB='TIMO_STATE_BACKUP_V1';
const keys=['images','references','titles','headers','overlays'],exclusion=['대출','이자'];
const ext={images:/\.(jpg|jpeg|png)$/i,references:/\.(txt|docx)$/i,titles:/\.(xls|xlsx|txt)$/i,headers:/\.(jpg|jpeg|png|gif|webp)$/i,overlays:/\.png$/i};
const DEFAULT_OTHER_URLS="https://windowking.pages.dev/\nhttps://windowking.pages.dev/1\nhttps://windowking.pages.dev/2\nhttps://windowking.pages.dev/3\nhttps://windowking.pages.dev/4";
let prefs={placeUrls:'',districts:'',extraKeywords:'',imagesPath:'',referencesPath:'',headersPath:'',overlaysPath:'',headerLayout:'가로',useHeaders:'',useOverlays:'',otherUrls:DEFAULT_OTHER_URLS,dailyLimit:'',postLimit:'',newPostType:'',newAccountKind:'',newGenType:'참고원고 기반 생성'};
const accountKinds=new Set(['','생성1년','첫글1년','1년미만','실명']);
let context={keywords:[],regions:[],districts:[],titlesCount:0,uniqueComplexCount:null,updatedAt:''},handles={},handleMeta={};
let keywordGroups=[],activeKeywordGroupId='';
const defaultKeywordGroups=()=>[{
 id:'shashi-replace',name:'샷시교체',selected:true,items:[
  {id:'k1',text:'샷시교체',enabled:true},
  {id:'k2',text:'창호교체',enabled:true},
  {id:'k3',text:'샤시',enabled:true},
  {id:'k4',text:'샷시',enabled:true},
  {id:'k5',text:'샤시교체',enabled:true},
  {id:'k6',text:'아파트 샷시',enabled:true},
  {id:'k7',text:'베란다 샷시',enabled:true},
  {id:'k8',text:'샷시 교체',enabled:true},
  {id:'k9',text:'그린리모델링',enabled:true}
 ]
}];
const uid=prefix=>prefix+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);

const logs=[];
function note(message,err=false,code='INFO'){
 $('status').textContent=message;$('status').className='status '+(err?'err':'ok');
 if(err){logs.push({time:new Date().toISOString(),code,message});$('diagnostic').textContent=logs.slice().reverse().map(x=>x.time+' ['+x.code+'] '+x.message).join('\n\n');}
}
const split=s=>[...new Set(String(s||'').split(/[,，\n]/).map(x=>x.trim()).filter(Boolean))];
const folderPath=key=>String(prefs[key+'Path']||'').trim();
const ambiguousDistricts=new Set(['중구','동구','서구','남구','북구','강서구']);
const db=new Promise((ok,no)=>{
 const r=indexedDB.open(DB,1);
 r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('handles'))r.result.createObjectStore('handles');};
 r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
});
const backupDb=new Promise((ok,no)=>{
 const r=indexedDB.open(BDB,1);
 r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('state'))r.result.createObjectStore('state');};
 r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
});
async function backupPut(key,value){
 try{
  const x=await backupDb;
  await new Promise((ok,no)=>{const tx=x.transaction('state','readwrite');const r=tx.objectStore('state').put(value,key);r.onsuccess=()=>ok();r.onerror=()=>no(r.error);});
  return true;
 }catch{return false;}
}
async function backupGet(key){
 try{
  const x=await backupDb;
  return await new Promise((ok,no)=>{const tx=x.transaction('state','readonly');const r=tx.objectStore('state').get(key);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
 }catch{return undefined;}
}
async function saveHandleMeta(key,h){
 const meta={name:String(h?.name||''),kind:String(h?.kind||''),savedAt:new Date().toISOString()};
 handleMeta={...handleMeta,[key]:meta};
 try{await chrome.storage.local.set({[HM]:handleMeta});}catch{}
 try{localStorage.setItem(HM,JSON.stringify(handleMeta));}catch{}
}
async function put(key,value){
 const x=await db;return new Promise((ok,no)=>{const tx=x.transaction('handles','readwrite');
 const r=tx.objectStore('handles').put(value,key);r.onsuccess=()=>ok();r.onerror=()=>no(r.error);});
}
async function get(key){
 const x=await db;return new Promise((ok,no)=>{const tx=x.transaction('handles','readonly');
 const r=tx.objectStore('handles').get(key);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
}
async function permission(h,request=false){
 if(!h)return 'missing';
 try{let v=await h.queryPermission({mode:'read'});if(v!=='granted'&&request)v=await h.requestPermission({mode:'read'});return v;}
 catch(e){return 'error:'+e.message;}
}
async function files(key){
 const h=handles[key];if(!h)return [];
 if(key==='titles'){const f=await h.getFile();return ext.titles.test(f.name)?[f]:[];}
 const out=[];for await(const [,child] of h.entries()){
 if(child.kind==='file'&&ext[key].test(child.name))out.push(await child.getFile());
 if(out.length>500)break;
 }return out.sort((a,b)=>a.name.localeCompare(b.name,'ko',{numeric:true}));
}
async function renderHandle(key){
 const out=$(key+'Name'),h=handles[key],savedPath=folderPath(key);
 if(!h){
  const meta=handleMeta[key],known=meta?.name?'이전 선택: '+meta.name:'폴더 연결 없음';
  out.textContent=known+(savedPath?'\n고정 경로: '+savedPath:'')+'\n실제 파일 사용 전 [폴더 선택 / 변경]으로 연결해 주세요.';
  return;
 }
 const p=await permission(h);
 let message=h.name+' · '+(p==='granted'?'접근 허용':'다시 접근 허용 필요');
 if(p==='granted'){try{message+=' · '+(await files(key)).length+'개 파일';}catch(e){message+=' · 오류: '+e.message;}}
 if(savedPath)message+='\n고정 경로: '+savedPath;
 out.textContent=message;
}
async function pick(key){
 try{
 let h;
 if(key==='titles'){
  if(!('showOpenFilePicker'in window))throw Error('파일 선택 API 미지원');
  const opts={multiple:false,id:'timo-titles-file'};if(handles[key])opts.startIn=handles[key];
  let result;
  try{result=await showOpenFilePicker(opts);}
  catch(e){if(e.name==='AbortError')throw e;result=await showOpenFilePicker({multiple:false,id:'timo-titles-file'});}
  h=result[0];
 }else{
  if(!('showDirectoryPicker'in window))throw Error('폴더 선택 API 미지원');
  const opts={mode:'read',id:'timo-'+key+'-folder'};if(handles[key])opts.startIn=handles[key];
  try{h=await showDirectoryPicker(opts);}
  catch(e){if(e.name==='AbortError')throw e;h=await showDirectoryPicker({mode:'read',id:'timo-'+key+'-folder'});}
 }
 handles[key]=h;
 await put(key,h);
 await backupPut('handle:'+key,h);
 await saveHandleMeta(key,h);
 await renderHandle(key);
 note(h.name+' 선택 저장 완료. '+(folderPath(key)?'고정 경로와 ':'')+'폴더 권한을 함께 기억합니다.');
 }catch(e){if(e.name!=='AbortError')note('E_FOLDER_SAVE · 선택/저장 실패: '+e.message+'\nChrome 브라우저에서 폴더 권한을 허용한 뒤 재시도하세요.',true,'E_FOLDER_SAVE');}
}
async function allow(key){
 if(!handles[key])return note('E_FOLDER_MISSING · 실제 폴더 연결이 없습니다.'+(folderPath(key)?' 저장된 경로: '+folderPath(key)+'.':'')+' [폴더 선택 / 변경]으로 연결해 주세요.',true,'E_FOLDER_MISSING');
 const p=await permission(handles[key],true);await renderHandle(key);
 if(p!=='granted')note('E_PERMISSION · 파일 접근 권한이 없습니다: '+p+'\n폴더 권한을 다시 허용하거나 재선택하세요.',true,'E_PERMISSION');
 else note('파일 접근 권한 확인 완료: '+handles[key].name);
}
function takeForm(){
 for(const f of Object.keys(prefs)){
  const node=$(f);
  if(node&&'value'in node)prefs[f]=node.value;
 }
 return prefs;
}
function loadForm(){
 for(const f of Object.keys(prefs)){
  const node=$(f);
  if(node&&'value'in node)node.value=prefs[f]||'';
 }
}
async function save(silent=false){
 takeForm();
 try{await chrome.storage.local.set({[K]:prefs});if(!silent)note('설정 저장 완료 · 다음 실행에도 URL/지역/키워드 입력값을 유지합니다.');}
 catch(e){note('E_STORAGE · 설정 저장 실패: '+e.message,true,'E_STORAGE');}
}
function normalizeKeywordGroups(raw){
 const groups=Array.isArray(raw)?raw:[];
 return groups.filter(g=>g&&typeof g.name==='string'&&g.name.trim()).slice(0,50).map((g,gi)=>({
  id:typeof g.id==='string'&&g.id?g.id:'group-'+gi+'-'+Date.now().toString(36),
  name:g.name.trim().slice(0,30),
  selected:g.selected!==false,
  items:(Array.isArray(g.items)?g.items:[]).filter(x=>x&&typeof x.text==='string'&&x.text.trim()).slice(0,100).map((x,ii)=>({
   id:typeof x.id==='string'&&x.id?x.id:'item-'+gi+'-'+ii,
   text:x.text.trim().slice(0,40),
   enabled:x.enabled!==false
  }))
 }));
}
async function saveKeywordGroups(){
 try{
  const snapshot=JSON.parse(JSON.stringify(keywordGroups));
  await chrome.storage.local.set({[KG]:snapshot,[KGB]:snapshot});
  try{localStorage.setItem(KGB,JSON.stringify(snapshot));}catch{}
  await backupPut('keywordGroups',snapshot);
 }catch(e){note('E_KEYWORD_GROUP_SAVE · 키워드 묶음 저장 실패: '+e.message,true,'E_KEYWORD_GROUP_SAVE');}
}
async function loadKeywordGroups(){
 const saved=await chrome.storage.local.get([KG,KGB]);
 let localBackup=null,idbBackup=null;
 try{localBackup=JSON.parse(localStorage.getItem(KGB)||'null');}catch{}
 idbBackup=await backupGet('keywordGroups');
 const candidates=[saved[KG],saved[KGB],localBackup,idbBackup]
   .map(normalizeKeywordGroups).filter(x=>x.length);
 const score=groups=>groups.length*1000+groups.reduce((n,g)=>n+(g.items?.length||0),0);
 keywordGroups=candidates.sort((a,b)=>score(b)-score(a))[0]||defaultKeywordGroups();
 await saveKeywordGroups();
 if(!keywordGroups.some(g=>g.id===activeKeywordGroupId))activeKeywordGroupId=keywordGroups[0]?.id||'';
}
function selectedGroupWords(){
 const out=[];
 for(const group of keywordGroups){
  if(!group.selected)continue;
  for(const item of group.items||[])if(item.enabled&&item.text.trim())out.push(item.text.trim());
 }
 return [...new Set(out)];
}
function renderKeywordGroups(){
 const tabs=$('keywordGroupTabs'),items=$('keywordGroupItems');
 if(!tabs||!items)return;
 tabs.textContent='';items.textContent='';
 if(!keywordGroups.length){
  activeKeywordGroupId='';
  $('keywordGroupEditorTitle').textContent='대키워드가 없습니다';
  $('deleteKeywordGroup').disabled=true;$('addKeywordItem').disabled=true;$('newKeywordItem').disabled=true;
  items.innerHTML='<div class="kg-empty">위 입력칸에서 대키워드를 추가하세요.</div>';
  updateWords();return;
 }
 if(!keywordGroups.some(g=>g.id===activeKeywordGroupId))activeKeywordGroupId=keywordGroups[0].id;
 for(const group of keywordGroups){
  const wrap=document.createElement('div');wrap.className='kg-tab'+(group.id===activeKeywordGroupId?' active':'');
  const check=document.createElement('input');check.type='checkbox';check.checked=!!group.selected;check.title='이 묶음을 생성시 포함 키워드에 사용';
  check.addEventListener('change',async e=>{e.stopPropagation();group.selected=check.checked;await saveKeywordGroups();renderKeywordGroups();});
  const btn=document.createElement('button');btn.type='button';btn.textContent=group.name;btn.title='하부키워드 보기/편집';
  btn.addEventListener('click',()=>{activeKeywordGroupId=group.id;renderKeywordGroups();});
  wrap.append(check,btn);tabs.append(wrap);
 }
 const group=keywordGroups.find(g=>g.id===activeKeywordGroupId);
 $('keywordGroupEditorTitle').textContent=group.name+' · 하부키워드';
 $('deleteKeywordGroup').disabled=false;$('addKeywordItem').disabled=false;$('newKeywordItem').disabled=false;
 if(!(group.items||[]).length)items.innerHTML='<div class="kg-empty">하부키워드가 없습니다. 아래에서 추가하세요.</div>';
 for(const item of group.items||[]){
  const row=document.createElement('div');row.className='kg-item';
  const check=document.createElement('input');check.type='checkbox';check.checked=!!item.enabled;check.title='이 하부키워드 사용';
  const input=document.createElement('input');input.type='text';input.maxLength=40;input.value=item.text;
  const del=document.createElement('button');del.type='button';del.textContent='삭제';
  check.addEventListener('change',async()=>{item.enabled=check.checked;await saveKeywordGroups();updateWords();});
  input.addEventListener('change',async()=>{const v=input.value.trim().replace(/\s+/g,' ');if(v)item.text=v;else input.value=item.text;await saveKeywordGroups();renderKeywordGroups();});
  del.addEventListener('click',async()=>{group.items=group.items.filter(x=>x.id!==item.id);await saveKeywordGroups();renderKeywordGroups();});
  row.append(check,input,del);items.append(row);
 }
 updateWords();
}
async function addKeywordGroup(){
 const input=$('newKeywordGroupName'),name=input.value.trim().replace(/\s+/g,' ');
 if(!name){input.focus();return;}
 if(keywordGroups.some(g=>g.name===name)){activeKeywordGroupId=keywordGroups.find(g=>g.name===name).id;input.value='';renderKeywordGroups();return;}
 const group={id:uid('group'),name:name.slice(0,30),selected:true,items:[{id:uid('item'),text:name.slice(0,40),enabled:true}]};
 keywordGroups.push(group);activeKeywordGroupId=group.id;input.value='';await saveKeywordGroups();renderKeywordGroups();
}
async function addKeywordItem(){
 const group=keywordGroups.find(g=>g.id===activeKeywordGroupId),input=$('newKeywordItem');
 if(!group)return;
 const text=input.value.trim().replace(/\s+/g,' ');
 if(!text){input.focus();return;}
 if(!group.items.some(x=>x.text===text))group.items.push({id:uid('item'),text:text.slice(0,40),enabled:true});
 input.value='';await saveKeywordGroups();renderKeywordGroups();input.focus();
}

// Geographic words left in the title generator are preserved but must not be
// used for a different province. This is NOT a silent edit of the user's titles.
const provinceAliases=[
 ['서울',['서울','서울특별시']],['부산',['부산','부산광역시']],
 ['대구',['대구','대구광역시']],['인천',['인천','인천광역시']],
 ['광주',['광주','광주광역시']],['대전',['대전','대전광역시']],
 ['울산',['울산','울산광역시']],['세종',['세종','세종특별자치시']],
 ['경기',['경기','경기도']],['강원',['강원','강원도','강원특별자치도']],
 ['충북',['충북','충청북도']],['충남',['충남','충청남도']],
 ['전북',['전북','전라북도','전북특별자치도']],['전남',['전남','전라남도']],
 ['경북',['경북','경상북도']],['경남',['경남','경상남도']],
 ['제주',['제주','제주도','제주특별자치도']]
];
function provinceOf(word){
 const value=String(word||'').trim(),compact=value.replace(/\s+/g,''),first=value.split(/\s+/)[0]||'';
 if(compact==='충북소도시')return '충북';
 if(compact==='충남소도시')return '충남';
 for(const [key,aliases] of provinceAliases)if(aliases.includes(value)||aliases.includes(first))return key;
 return null;
}
function foreignRegionKeywords(){
 const expected=new Set((context.regions||[]).map(provinceOf).filter(Boolean));
 if(!expected.size)return [];
 return (context.keywords||[]).filter(word=>{
   const region=provinceOf(word);return region&&!expected.has(region);
 });
}
function regionKeywordWords(){
 const regionWords=(context.regions||[]).map(word=>provinceOf(word)||String(word||'').trim()).filter(Boolean);
 // Region keywords must come from the latest title-generation result only.
 // Never reuse a retained/manual district list from a previous campaign.
 const districtWords=[...new Set((context.districts||[]).map(x=>String(x||'').trim()).filter(Boolean))]
   .filter(word=>!ambiguousDistricts.has(word));
 return [...new Set([...regionWords,...districtWords])];
}
function keywords(){
 return [...new Set([...selectedGroupWords(),...regionKeywordWords()])];
}
// The same region-localized tokens are shared by TiMO generation keywords and
// blog bottom hashtags in regional batch mode. Standalone campaigns remain untouched.
function regionalizeBottomTagWords(words,city,knownCities=[]){
 const region=String(city||'').trim();
 if(!/^[가-힣]{2,12}$/.test(region))throw Error('E_TAG_REGION · 태그에 적용할 시·군 이름을 확인하지 못했습니다.');
 const parts=(Array.isArray(words)?words:[]).map(w=>String(w||'').replace(/^#+/,'').trim().replace(/\s+/g,' ')).filter(Boolean);
 if(!parts.length)throw Error('E_TAG_GROUP_EMPTY · 사용할 하부키워드 묶음이 선택되지 않았습니다.');
 // When user-entered keywords already include another city from the imported
 // population list, swap that prefix instead of generating 경주포항샷시.
 const olderCities=[...new Set((Array.isArray(knownCities)?knownCities:[]).map(x=>String(x||'').trim()))]
   .filter(n=>n&&n!==region).sort((a,b)=>b.length-a.length);
 // Standalone city tag also contains the target region. Never create bare province tags.
 const result=[region];
 for(const word of parts){
   const oldCity=olderCities.find(n=>word.startsWith(n)&&word.length>n.length);
   const unprefixed=oldCity?word.slice(oldCity.length):word;
   const tag=unprefixed.startsWith(region)?unprefixed:(region+unprefixed);
   if([...tag].length>10)
     throw Error('E_TAG_LIMIT · 지역명 포함 하단 태그가 10자를 초과합니다: '+tag+' ('+[...tag].length+'자). 하부키워드를 줄이세요.');
   if(!result.includes(tag))result.push(tag);
 }
 if(result.length>60)throw Error('E_TAG_COUNT · 지역별 하단 태그는 최대 60개까지 지원합니다.');
 if(result.some(tag=>!tag.includes(region)))throw Error('E_TAG_REGION_MISSING · 지역명이 없는 태그가 있습니다.');
 return result;
}
function batchBottomTags(job){
 if(!job?.tagPrefixEnabled)return null;
 return regionalizeBottomTagWords(selectedGroupWords(),job.shortName,job.knownCities);
}
function updateWords(){
 $('titleKeywords').textContent=context.keywords.length?
 context.keywords.join(', ')+' · 제목 생성 '+(context.titlesCount||0)+'개 · 제목 전용':'제목 생성기에서 제목을 만들면 여기에 표시됩니다.';
 const groupWords=selectedGroupWords(),regionWords=regionKeywordWords(),list=keywords(),long=list.filter(x=>[...x].length>10);
 const selectedNames=keywordGroups.filter(g=>g.selected).map(g=>g.name);
 $('keywordSummary').textContent='대키워드 '+(selectedNames.length?selectedNames.join(', '):'미선택')+
    ' · 하부키워드 '+groupWords.length+'개 + 지역키워드 '+regionWords.length+'개 → 총 '+list.length+'개'+
    (long.length?' / 10자 초과: '+long.join(', '):'')+' / 고정 제외어: '+exclusion.join(', ');
 const foreign=foreignRegionKeywords();
 $('keywordPreview').textContent=(foreign.length
   ?'지역 불일치 제목키워드 감지: '+foreign.join(', ')+'\n제목 생성기에서 지역을 확인해 주세요.\n\n'
   :'')+(list.length?list.join(' · '):'전송할 생성 키워드가 없습니다.');
 $('keywordPreview').className='status'+(foreign.length?' err':'');
}
function renderLimitSummary(){
 const count=Number(context.titlesCount);
 const countText=Number.isSafeInteger(count)&&count>0?'최종 생성 제목 '+count.toLocaleString('ko-KR')+'개':'최종 생성 제목 미확인';
 const daily=String($('dailyLimit')?.value||prefs.dailyLimit||'').trim()||'미설정';
 const total=String($('postLimit')?.value||prefs.postLimit||'').trim()||'미설정';
 if($('limitSummary'))$('limitSummary').textContent=countText+' · 하루 제한 '+daily+'건 · 전체 제한 '+total+'건 · 두 값 모두 직접 수정/저장 가능';
}
async function titleSync(){
 try{
 const val=(await chrome.storage.local.get('timoTitleContext')).timoTitleContext;
 if(val&&Array.isArray(val.keywords)){
 context={
  titleBasis:val.titleBasis==='region'?'region':'apartment',
  keywords:val.keywords.filter(x=>typeof x==='string'),
  districts:Array.isArray(val.districts)?val.districts:[],
  regions:Array.isArray(val.regions)?val.regions.filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean):[],
  updatedAt:typeof val.updatedAt==='string'?val.updatedAt:'',
  titlesCount:val.titlesCount||0,
  uniqueComplexCount:Number.isSafeInteger(val.uniqueComplexCount)&&val.uniqueComplexCount>0?val.uniqueComplexCount:null
};
 // The latest title generation is authoritative for regional districts.
 // Replace any retained values from an older campaign every time context loads.
 if(context.regions.length){
   const nextDistricts=[...new Set((context.districts||[]).map(x=>String(x||'').trim()).filter(Boolean))];
   if($('districts'))$('districts').value=nextDistricts.join(', ');
   prefs.districts=nextDistricts.join(', ');
   await save(true);
   if(context.updatedAt)await chrome.storage.local.set({timoRegionContextSyncedAt:context.updatedAt});
 }
 }
 if($('selectedRegions'))$('selectedRegions').textContent=context.regions.length
   ?context.regions.join(', ')+' (제목 생성기에서 불러옴)'
   :'선택한 배포지역 정보를 확인할 수 없습니다. 제목 생성기에서 제목을 다시 생성해 주세요.';
 const count=Number(context.titlesCount);
 // Saved quotas are independent of title generation and must never be reset on refresh.
 if(Number.isSafeInteger(count)&&count>0&&count<=100000){
   if(!String(prefs.dailyLimit||'').trim())prefs.dailyLimit=String(count);
   if(!String(prefs.postLimit||'').trim())prefs.postLimit=String(count);
   if($('dailyLimit'))$('dailyLimit').value=prefs.dailyLimit;
   if($('postLimit'))$('postLimit').value=prefs.postLimit;
   await save(true); // Persist newly initialized defaults, without overwriting user edits.
 }
 renderLimitSummary();
 updateWords();
 }catch(e){note('E_TITLE_SYNC · 제목 키워드 읽기 실패: '+e.message,true,'E_TITLE_SYNC');}
}
function buildCampaignName(regions,districts,clock=new Date()){
 const list=[...new Set((districts||[]).map(s=>String(s).trim()).filter(x=>context.titleBasis==='region'?/^[가-힣 ]{1,12}$/.test(x):/^[가-힣]{1,12}(시|군|구)$/.test(x)))];
 if(!list.length)throw Error('E_CAMPAIGN_DISTRICT · 캠페인명에 사용할 시군구를 확인하지 못했습니다. 제목 생성기에서 다시 생성해 주세요.');
 const provinceKeys=[...new Set((regions||[]).map(provinceOf).filter(Boolean))];
 const majorRaw=provinceKeys[0]||String((regions||[])[0]||'').trim();
 const map={'서울특별시':'서울','부산광역시':'부산','대구광역시':'대구','인천광역시':'인천',
  '광주광역시':'광주','대전광역시':'대전','울산광역시':'울산','세종특별자치시':'세종',
  '경기도':'경기','강원특별자치도':'강원','충청북도':'충북','충청남도':'충남',
  '전북특별자치도':'전북','전라북도':'전북','전라남도':'전남','경상북도':'경북','경상남도':'경남','제주특별자치도':'제주'};
 const major=(map[majorRaw]||majorRaw.replace(/\s+/g,'')).replace(/[^가-힣0-9]/g,'');
 if(!major)throw Error('E_CAMPAIGN_REGION · 제목 생성기에서 선택한 지역이 없습니다.');
 const regionSuffix=provinceKeys.length>1?'외'+(provinceKeys.length-1)+'지역':'';
 const districtPart=list.slice(0,2).join('-')+(list.length>2?'외'+(list.length-2)+'곳':'');
 const two=n=>String(n).padStart(2,'0');
 const stamp=''+clock.getFullYear()+two(clock.getMonth()+1)+two(clock.getDate())+'_'+two(clock.getHours())+two(clock.getMinutes())+(batchPlan?'_'+two(clock.getSeconds())+String(clock.getMilliseconds()).padStart(3,'0'):'');
 return (major+regionSuffix+'_'+districtPart+(batchPlan?.phone?'_'+batchPlan.phone.slice(-4):'')+(batchPlan?.metro?'_'+(batchPlan.accountKind||'기본'):'')+'_'+stamp).slice(0,85);
}
function validURL(url){
 try{const u=new URL(url);return ['https:','http:'].includes(u.protocol)&&!!u.hostname;}catch{return false;}
}
function otherUrls(){
 return [...new Set(String(prefs.otherUrls||'').split(/\r?\n|[,，]/).map(x=>x.trim()).filter(Boolean))];
}
async function validate(){
 takeForm();const problems=[],push=(code,msg,fix)=>problems.push(code+' · '+msg+'\n해결: '+fix);
 if(!context.regions.length)push('E_REGION_MISSING','제목 생성기의 배포지역 선택 정보가 없습니다.','지역을 선택하고 제목을 다시 생성해 주세요.');
 if(!Number.isSafeInteger(Number(context.titlesCount))||Number(context.titlesCount)<=0||Number(context.titlesCount)>100000)
 push('E_TITLE_COUNT','중복 제거 후 최종 제목 수를 확인할 수 없습니다.','제목 생성기에서 제목을 다시 생성해 주세요.');
 // Publishing quotas are chosen by the user, not forced to match the title count.
 const foreign=foreignRegionKeywords();
 if(foreign.length)push('E_FOREIGN_REGION_KEYWORD','선택 지역과 맞지 않는 제목 키워드: '+foreign.join(', '),'제목 생성기의 키워드를 수정하고 제목을 다시 생성하세요.');
 const urls=split(prefs.placeUrls);
 if(!urls.length||urls.some(u=>!validURL(u)))push('E_PLACE_URL','플레이스 주소 누락/오류','실제 플레이스 URL을 줄마다 입력하세요.');
 const extraUrls=otherUrls();
 // An empty list is a valid optional setting. Only validate URLs that are present.
 const badUrls=extraUrls.filter(u=>!validURL(u));
 if(badUrls.length)push('E_OTHER_URL','기타 URL 오류: '+badUrls.join(', '),'각 줄을 http:// 또는 https:// 전체 주소로 입력하세요.');
 if(!/^\d+$/.test(prefs.dailyLimit)||+prefs.dailyLimit<1||+prefs.dailyLimit>100000)
 push('E_DAILY_LIMIT','하루 제한 오류','1~100000 범위의 숫자만 입력하세요.');
 if(!/^\d+$/.test(prefs.postLimit)||+prefs.postLimit<1||+prefs.postLimit>100000)
 push('E_POST_LIMIT','전체 제한 오류','1~100000 범위의 숫자만 입력하세요.');
 const words=keywords(),long=words.filter(s=>[...s].length>10);
 if((context.titleBasis!=='region'&&!context.keywords.length)||!split(prefs.districts).length)push('E_KEYWORDS','제목 생성 결과 또는 시군구 없음','제목을 생성하고 시군구를 확인하세요.');
 if(!selectedGroupWords().length)push('E_GEN_KEYWORD_GROUP','선택된 생성 키워드 묶음이 없습니다.','샷시교체 등 사용할 대키워드 묶음을 하나 이상 체크하세요.');
 if(long.length)push('E_KEYWORD_LIMIT','10자 초과: '+long.join(', '),'각 키워드를 10자 이내로 수정하세요. 자동으로 자르지 않습니다.');
 const bad=words.filter(x=>exclusion.some(w=>x.includes(w)));
 if(bad.length)push('E_EXCLUDED','고정 제외어 포함: '+bad.join(', '),'대출·이자 문구를 키워드에서 빼세요.');
 for(const key of keys){
  const h=handles[key];if(!h){
   if(key==='titles'||(key==='headers'&&!prefs.useHeaders)||(key==='overlays'&&!prefs.useOverlays))continue;
   const savedPath=folderPath(key);
   push('E_MISSING_'+key,key+' 미연결'+(savedPath?' · 저장 경로 '+savedPath:''),
     savedPath?'고정 경로는 기억되어 있습니다. [폴더 선택 / 변경]에서 실제 폴더 접근만 다시 연결하세요.':'폴더를 선택해 주세요.');
   continue;
  }
  const p=await permission(h);
  if(p!=='granted'){push('E_PERMISSION_'+key,key+' 파일 권한 없음','[접근 권한 다시 확인]을 누르세요.');continue;}
  try{
    const fs=await files(key);
    if(key==='images'&&fs.length!==39)push('E_IMAGE_COUNT','리소스 이미지 '+fs.length+'장','선택한 폴더의 최상위에 39장의 JPG/PNG 이미지를 준비하세요.');
    if(key==='references'&&!fs.length)push('E_REFERENCES','참고원고 없음','TXT/DOCX 파일을 폴더에 넣으세요.');
    if(key==='titles'&&fs.length!==1)push('E_TITLES','제목 엑셀 오류','제목 생성기의 XLSX 파일을 선택하세요.');
  }catch(e){push('E_FILES_'+key,'파일 읽기 실패: '+e.message,'파일/폴더 위치와 접근 권한을 확인하세요.');}
 }
 if(problems.length){
  problems.forEach(p=>logs.push({time:new Date().toISOString(),code:'PREFLIGHT',message:p}));
  $('diagnostic').textContent=problems.join('\n\n');
  note('사전 검사 실패 ('+problems.length+'건)\n\n'+problems.join('\n\n'),true,'PREFLIGHT');
  return false;
 }
 note('사전 검사 통과: 이미지 39장, 참고원고, 플레이스 주소 '+urls.length+'개, 생성 키워드 '+words.length+'개 확인.\n티모 사이트에 업로드/등록됐다는 뜻은 아닙니다.');
 return true;
}
function downloadLogs(){
 const body=JSON.stringify({version:'0.7.29',date:new Date().toISOString(),logs},null,2);
 const u=URL.createObjectURL(new Blob([body],{type:'application/json'}));
 const a=document.createElement('a');a.href=u;a.download='TIMO_ERROR_LOG_'+new Date().toISOString().slice(0,10)+'.json';
 document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);
}
function ensureFolderPathInputs(){
 const defs=[
  {key:'images',id:'imagesPath',label:'리소스 이미지 폴더 고정 경로',placeholder:'예: C:\\TIMO\\images'},
  {key:'references',id:'referencesPath',label:'참고원고 폴더 고정 경로',placeholder:'예: C:\\TIMO\\references'}
 ];
 for(const def of defs){
  if($(def.id))continue;
  const status=$(def.key+'Name');
  if(!status?.parentElement)continue;
  const label=document.createElement('label');
  label.htmlFor=def.id;label.textContent=def.label;
  const input=document.createElement('input');
  input.id=def.id;input.type='text';input.spellcheck=false;input.autocomplete='off';input.placeholder=def.placeholder;
  status.insertAdjacentElement('afterend',label);
  label.insertAdjacentElement('afterend',input);
 }
}
async function init(){
 try{
  ensureFolderPathInputs();
  try{if(navigator.storage?.persist)await navigator.storage.persist();}catch{}
  const all=await chrome.storage.local.get([K,HM]);
  const s=all[K];
  if(s&&typeof s==='object'){
    prefs={...prefs,...s};
    // Restore defaults only when upgrading settings that did not store this field.
    // A deliberately saved empty otherUrls value is authoritative and must stay empty.
    if(!Object.prototype.hasOwnProperty.call(s,'otherUrls')){
      const legacy=String(s.otherUrl||'').trim();
      prefs.otherUrls=legacy&&legacy!=='https://windowking.pages.dev/'?
        [...new Set([legacy,...DEFAULT_OTHER_URLS.split(/\n/).filter(Boolean)])].join('\n'):
        DEFAULT_OTHER_URLS;
    }
  }
  let localMeta=null;try{localMeta=JSON.parse(localStorage.getItem(HM)||'null');}catch{}
  handleMeta=(all[HM]&&typeof all[HM]==='object'?all[HM]:(localMeta&&typeof localMeta==='object'?localMeta:{}));
  if(!prefs.newGenType)prefs.newGenType='참고원고 기반 생성';
  if(!accountKinds.has(prefs.newAccountKind))prefs.newAccountKind='';
  loadForm();
  await loadKeywordGroups();renderKeywordGroups();
  for(const k of keys){
   try{
    let h=await get(k);
    if(!h)h=await backupGet('handle:'+k);
    if(h){
      handles[k]=h;
      try{await put(k,h);}catch{}
      await backupPut('handle:'+k,h);
      await saveHandleMeta(k,h);
    }
    await renderHandle(k);
   }catch(e){
    await renderHandle(k);
    note('E_FOLDER_LOAD · '+k+' 정보 확인 실패: '+e.message,true,'E_FOLDER_LOAD');
   }
  }
  await titleSync();
 }catch(e){note('E_INIT · 이전 설정 불러오기 실패: '+e.message,true,'E_INIT');}
}
for(const k of keys){
 const label=k[0].toUpperCase()+k.slice(1);
 $('pick'+label).addEventListener('click',()=>pick(k));
 $('allow'+label).addEventListener('click',()=>allow(k));
}
for(const id of Object.keys(prefs)){
 const node=$(id);if(!node)continue;
 node.addEventListener('change',()=>{save(true);updateWords();if(id==='dailyLimit'||id==='postLimit')renderLimitSummary();if(id==='imagesPath')renderHandle('images');if(id==='referencesPath')renderHandle('references');});
}
for(const id of ['dailyLimit','postLimit'])$(id).addEventListener('input',renderLimitSummary);
for(const id of ['imagesPath','referencesPath']){
 const node=$(id);if(!node)continue;
 let timer=null;
 node.addEventListener('input',()=>{
  clearTimeout(timer);
  timer=setTimeout(()=>{save(true);renderHandle(id==='imagesPath'?'images':'references');},250);
 });
}
$('save').addEventListener('click',async()=>{await save();await saveKeywordGroups();});
$('addKeywordGroup').addEventListener('click',addKeywordGroup);
$('newKeywordGroupName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addKeywordGroup();}});
$('addKeywordItem').addEventListener('click',addKeywordItem);
$('newKeywordItem').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addKeywordItem();}});
$('deleteKeywordGroup').addEventListener('click',async()=>{
 const group=keywordGroups.find(g=>g.id===activeKeywordGroupId);if(!group)return;
 if(!confirm('대키워드 "'+group.name+'" 묶음을 삭제할까요?'))return;
 keywordGroups=keywordGroups.filter(g=>g.id!==group.id);activeKeywordGroupId=keywordGroups[0]?.id||'';await saveKeywordGroups();renderKeywordGroups();
});
$('refreshTitle').addEventListener('click',titleSync);
$('validate').addEventListener('click',validate);
$('exportLogs').addEventListener('click',downloadLogs);
$('openTimo').addEventListener('click',()=>createTimoTab({url:'https://xn--v52b175b.site/posts/places'}));
// Retry Chrome's temporary tab-strip lock without repeating a TiMO registration.
const isTransientTabLock=e=>/Tabs cannot be edited right now|user may be dragging a tab/i.test(String(e?.message||e||''));
const tabControlPause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function repeatTabOperation(operation,kind){
 let last=null;
 for(let attempt=1;attempt<=8;attempt++){
   try{return await operation();}
   catch(e){
     if(!isTransientTabLock(e))throw e;
     last=e;
     if(attempt===8)break;
     await tabControlPause(Math.min(350*attempt,2100));
   }
 }
 throw Error('E_CHROME_TAB_BUSY · 크롬 탭 제어가 일시적으로 차단돼 8회 재시도했습니다 ('+kind+'). '+String(last?.message||last)+' · 현재 캠페인을 중복 등록하지 않도록 해당 도시 작업을 중단했습니다.');
}
const createTimoTab=options=>repeatTabOperation(()=>chrome.tabs.create(options),'탭 생성');
const updateTimoTab=(tabId,options)=>repeatTabOperation(()=>chrome.tabs.update(tabId,options),'탭 이동·활성화');

// First run is intentionally non-committing: no click on [저장] / [진행].
let staging=false,integratedLaunch=false,integratedBusy=false,stageFailure='';
let batchPlan=null,batchSession=null;

// Nationwide batch automation reuses one owned tab. Up to two failed-city tabs
// are retained for inspection, keeping extension-created tabs at <= 3.
const BATCH_ERROR_TAB_LIMIT=2;
async function acquireBatchAutomationTab(url,active=false){
 if(!batchSession)return createTimoTab({url,active});
 if(batchSession.tabLimitReached)throw Error('E_BATCH_TAB_LIMIT · 오류 확인용 탭 정리에 실패해 추가 브라우저 탭 생성을 중단했습니다.');
 let tab=null;
 if(batchSession.tabId){
   try{tab=await chrome.tabs.get(batchSession.tabId);}
   catch{batchSession.tabId=null;}
 }
 if(tab){
   if(String(tab.url||'')===url){
     if(active)await updateTimoTab(tab.id,{active:true});
     await repeatTabOperation(()=>chrome.tabs.reload(tab.id),'전국 일괄배포 탭 새로고침');
   }else{
     await updateTimoTab(tab.id,{url,active});
   }
 }else{
   tab=await createTimoTab({url,active});
   batchSession.tabId=tab.id;
 }
 batchSession.activeRunTabId=tab.id;
 return tab;
}
async function retainBatchErrorTab(reason){
 const session=batchSession;
 const tabId=session?.activeRunTabId;
 if(!tabId)return false;
 session.activeRunTabId=null;
 if(session.tabId===tabId)session.tabId=null;
 const retained=session.retainedErrorTabs||(session.retainedErrorTabs=[]);
 if(!retained.some(item=>item.tabId===tabId)){
   retained.push({tabId,reason:String(reason||'').slice(0,300),retainedAt:new Date().toISOString()});
 }
 while(retained.length>BATCH_ERROR_TAB_LIMIT){
   const oldest=retained[0];
   let exists=true;
   try{await chrome.tabs.get(oldest.tabId);}catch{exists=false;}
   if(!exists){retained.shift();continue;}
   try{
     await repeatTabOperation(()=>chrome.tabs.remove(oldest.tabId),'오래된 오류 탭 정리');
     retained.shift();
   }catch(error){
     session.tabLimitReached=true;
     throw Error('E_BATCH_TAB_LIMIT · 오류 확인용 탭을 정리하지 못해 추가 브라우저 탭 생성을 중단했습니다. 남아 있는 티모 탭을 확인한 뒤 다시 실행하세요. '+String(error?.message||error));
   }
 }
 return true;
}
const waitTabReady=(id,limit=25000)=>new Promise(async(resolve,reject)=>{
 let finished=false;
 let timeout=null;
 function end(error){if(finished)return;finished=true;clearTimeout(timeout);chrome.tabs.onUpdated.removeListener(onUpdate);error?reject(error):resolve();}
 function onUpdate(tabId,change){if(tabId===id&&change.status==='complete')end();}
 chrome.tabs.onUpdated.addListener(onUpdate);
 timeout=setTimeout(()=>end(new Error('E_PAGE_LOAD · 티모 화면 로딩이 25초를 초과했습니다.')),limit);
 try{const tab=await chrome.tabs.get(id);if(tab.status==='complete')end();}catch(e){end(e);}
});
$('start').addEventListener('click',async()=>{
 if(staging||slotBusy||(batchSession&&!integratedLaunch))return;
 staging=true;stageFailure='';$('start').disabled=true;$('newAccountKind').disabled=true;
 try{
  // Pull the canonical address freshly from storage before starting the campaign.
  const savedAddress=(await chrome.storage.local.get(K))[K]?.placeUrls;
  if(savedAddress!==undefined){
    $('placeUrls').value=String(savedAddress);
    prefs.placeUrls=String(savedAddress);
  }
  await save(true);await titleSync();takeForm();
  // Compare the *currently visible* title-generator region with the last
  // successfully generated title context. Region edits alone must not launch
  // a campaign using old apartment counts, old district names or old titles.
  const generatorFrame=window.parent.document.getElementById('generator');
  const generatorDoc=generatorFrame?.contentDocument;
  const currentRegionField=generatorDoc?.getElementById('regions');
  if(!batchPlan&&!currentRegionField)
    throw Error('E_REGION_SOURCE · 제목 생성기의 현재 배포지역 입력칸을 찾지 못했습니다. 통합 제목 생성기를 다시 열어 주세요.');
  const currentBasis=generatorDoc.getElementById('timoTitleBasis')?.value||'apartment';
  if(!batchPlan&&currentBasis!==(context.titleBasis||'apartment'))
    throw Error('E_TITLE_MODE_STALE · 제목 기준을 바꾼 뒤 제목을 다시 생성해 주세요.');
  const currentRegions=batchPlan?[...context.regions]:split(currentRegionField.value);
  const storedRegions=context.regions||[];
  const regionKey=list=>[...new Set(list.map(x=>String(x).trim()).filter(Boolean))].sort().join('|');
  if(!currentRegions.length)
    throw Error('E_REGION_EMPTY · 제목 생성기의 배포지역이 비어 있습니다. 지역을 선택하세요.');
  if(!batchPlan&&regionKey(currentRegions)!==regionKey(storedRegions))
    throw Error('E_REGION_STALE · 현재 제목 생성기 배포지역 ['+currentRegions.join(', ')+']과 마지막 제목 생성 결과 ['+storedRegions.join(', ')+']가 다릅니다. 제목 생성 탭에서 [대상 단지 추출 · 제목 생성]을 다시 눌러 새 지역으로 생성해 주세요.');
  // Districts from the latest title-generation context are authoritative.
  prefs.districts=[...new Set((context.districts||[]).map(x=>String(x||'').trim()).filter(Boolean))].join(', ');
  if($('districts'))$('districts').value=prefs.districts;
  const placeUrls=split(prefs.placeUrls);
  if(placeUrls.length!==1)throw Error('E_PLACE_COUNT · 이번 시험은 플레이스 주소 1개만 지원합니다. 한 줄에 실제 주소 1개만 입력해 주세요.');
  const placeUrl=placeUrls[0];
  const u=new URL(placeUrl);
  if(!['http:','https:'].includes(u.protocol)||!(/(^|\.)naver\.com$/.test(u.hostname)||/(^|\.)naver\.me$/.test(u.hostname)))
    throw Error('E_PLACE_URL · 네이버 플레이스 주소인지 확인하세요.');
  if(!context.regions.length)throw Error('E_REGION_MISSING · 제목 생성기에서 배포지역을 선택하고 제목을 다시 생성해 주세요.');
  const finalCount=Number(context.titlesCount);
  if(!Number.isSafeInteger(finalCount)||finalCount<=0||finalCount>100000)
    throw Error('E_TITLE_COUNT · 중복 제거 후 최종 제목 수를 확인할 수 없습니다. 다시 생성해 주세요.');
  // Title count is the template size; it does not constrain either publishing limit.
  const foreign=foreignRegionKeywords();
  if(foreign.length)throw Error('E_FOREIGN_REGION_KEYWORD · 선택 배포지역 ['+context.regions.join(', ')+']에 맞지 않는 제목 생성기 키워드 ['+foreign.join(', ')+']가 있습니다. 제목 생성기에서 수정 후 다시 생성하세요.');
  // Use an identical region-prefixed list for generation keywords and bottom
  // hashtags in regional batch mode. Never append bare province/district tokens.
  const regionalBottomTags=batchBottomTags(batchPlan);
  const words=regionalBottomTags||keywords();
  if(!context.keywords.length&&context.titleBasis!=='region')throw Error('E_TITLE_CONTEXT · 제목 생성기에서 제목을 먼저 생성하세요. 이후 [키워드 다시 읽기]를 누르세요.');
  if(!selectedGroupWords().length)throw Error('E_GEN_KEYWORD_GROUP · 생성시 포함할 대키워드 묶음을 하나 이상 선택하세요.');
  if(!split(prefs.districts).length)throw Error('E_DISTRICT · 시·군·구 키워드를 확인하세요.');
  if(words.some(w=>[...w].length>10))
    throw Error('E_KEYWORD_LIMIT · 티모 10자 제한을 초과했습니다: '+words.filter(w=>[...w].length>10).join(', '));
  if(words.some(w=>exclusion.some(x=>w.includes(x))))
    throw Error('E_EXCLUDED · 생성 키워드에 고정 제외어 대출 또는 이자가 포함되어 있습니다.');
  const extraUrls=otherUrls();
  // Zero other URLs means skip the TiMO optional URL entry step entirely.
  const invalidUrls=extraUrls.filter(u=>!validURL(u));
  if(invalidUrls.length)throw Error('E_OTHER_URL · 기타 URL 형식 오류: '+invalidUrls.join(', '));
  if(!/^\d+$/.test(prefs.dailyLimit)||+prefs.dailyLimit<1||+prefs.dailyLimit>100000)
    throw Error('E_DAILY_LIMIT · 하루 발행 제한 값(1~100000)을 확인하세요.');
  if(!/^\d+$/.test(prefs.postLimit)||+prefs.postLimit<1||+prefs.postLimit>100000)
    throw Error('E_POST_LIMIT · 전체 발행 제한 값(1~100000)을 확인하세요.');
  const type=prefs.newPostType||'',genType=prefs.newGenType||'참고원고 기반 생성';
  const accountKind=batchSession?batchSession.accountKind:prefs.newAccountKind;
  if(!accountKinds.has(accountKind))throw Error('E_ACCOUNT_KIND_CONFIG · 등록요청 아이디 종류를 다시 선택하세요.');
  if(!batchPlan&&!confirm(
    '새 티모 배포 설정 자동입력 시험\n\n캠페인명: '+buildCampaignName(context.regions,context.districts)+'\n플레이스: '+placeUrl+
    '\n배포지역: '+context.regions.join(', ')+
    '\n생성 키워드: '+words.join(', ')+
    '\n최종 배포 제목 수: '+finalCount+'개 (중복 제거 후)'+
    '\n하루 제한: '+prefs.dailyLimit+'건 / 전체 제한: '+prefs.postLimit+'건'+
    '\n기타 URL '+extraUrls.length+'개: '+extraUrls.join(', ')+
    '\n제목 템플릿: 미등록 (생성한 제목을 별도로 연결해야 함)'+
    '\n배포 유형: '+(type||'티모 선택 유지')+
    '\n등록요청 아이디 종류: '+(accountKind||'티모 기본 선택 유지')+
    '\n원고 방식: '+(genType||'티모 선택 유지')+
    '\n\n'+(integratedLaunch
      ?'[등록]부터 입력 → [저장] → [등록] 확인 → 자료 전송 → 신규 캠페인의 [진행]까지 자동 처리합니다. 실제 배포가 시작될 수 있습니다. 실행할까요?'
      :'[등록]부터 자동으로 입력하지만 마지막 [저장]과 [진행]은 누르지 않습니다. 실행할까요?')))return;
  const campaignName=buildCampaignName(context.regions,context.districts);
  const config={placeUrl,campaignName,keywords:words,
    ...(regionalBottomTags?{bottomTags:regionalBottomTags}:{}),type,genType,accountKind,
    dailyLimit:String(prefs.dailyLimit),postLimit:String(prefs.postLimit),titleCount:finalCount,
    uniqueComplexCount:Number.isSafeInteger(context.uniqueComplexCount)?context.uniqueComplexCount:null,
    deploymentRegions:[...context.regions],
    otherUrls:[...extraUrls],autoContinue:integratedLaunch===true,
    autoPublish:integratedLaunch===true?'생성 후 자동배포':null,requestedAt:new Date().toISOString()};
  await chrome.storage.local.set({timoNewCampaignPendingV1:config});
  note('새 배포 시험 중: 티모 목록 열기 → [등록] → [조회] → 기본설정 → [저장] 직전 대기');
  const tab=batchSession
    ?await acquireBatchAutomationTab('https://xn--v52b175b.site/posts/places',true)
    :await createTimoTab({url:'https://xn--v52b175b.site/posts/places',active:true});
  await waitTabReady(tab.id);
  // The wizard is packaged as an extension file and returns only a stage result.
  // Scope native alert handling to the exact address-lookup phase only.
  await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:()=>{
    const key='__timoPlaceAlert065';
    if(window[key])return;
    const prior=window.alert;
    const handler=function(message){
      const t=String(message||'').replace(/\s+/g,' ').trim();
      if(document.documentElement.getAttribute('data-timo-place-lookup')==='active'&&
         document.querySelector('input[placeholder="https://m.place.naver.com/..."]')&&
         /(?:잘못된\s*(?:플레이스\s*)?(?:주소|URL)|(?:주소|URL)(?:가|이)?\s*(?:잘못|유효하지)|유효하지\s*않은\s*(?:플레이스\s*)?(?:주소|URL)|플레이스\s*(?:주소|URL)(?:를|을)?\s*확인)/i.test(t)){
        document.documentElement.setAttribute('data-timo-place-lookup-error','1');return;
      }
      return prior.call(window,message);
    };
    window[key]={prior,handler};window.alert=handler;
  }});
  let result;
  try{result=await chrome.scripting.executeScript({target:{tabId:tab.id},files:['timo-new-campaign.js']});}
  finally{await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:()=>{
    const state=window.__timoPlaceAlert065;
    if(state&&window.alert===state.handler)window.alert=state.prior;
    delete window.__timoPlaceAlert065;
    document.documentElement.removeAttribute('data-timo-place-lookup');
    document.documentElement.removeAttribute('data-timo-place-lookup-error');
  }}).catch(()=>{});}
  const outcome=result?.[0]?.result;
  if(!outcome)throw Error('E_RESULT · 티모 화면에서 실행 결과가 돌아오지 않았습니다. 시험용 탭을 확인하세요.');
  if(outcome.ok&&outcome.code==='STAGED'){
    if(accountKind&&outcome.details?.accountKind!==accountKind)throw Error('E_ACCOUNT_KIND_NOT_APPLIED · 지정한 아이디 종류 적용 결과를 확인하지 못했습니다.');
    await chrome.storage.local.set({timoNewCampaignStagedV1:{tabId:tab.id,placeUrl,created:false,accountKind:accountKind||'',stagedAt:new Date().toISOString()}});
    if(config.autoContinue)note('신규 캠페인 설정 3단계 입력 완료 · [저장]과 [등록] 확인창을 자동으로 처리합니다.');
    else note('STAGED · '+outcome.message+'\n\n설정 3단계까지 입력했습니다. [저장]은 시험 모드에서 자동 실행하지 않았습니다.');
  }else{
    throw Error((outcome.code||'E_STEP')+' · '+(outcome.stage||'알 수 없는 단계')+' · '+(outcome.message||'입력 실패'));
  }
 }catch(e){stageFailure=String(e?.message||e);note('신규 배포 시험 중단: '+e.message+'\n\n티모 테스트 탭을 확인하고, 오류 기록을 내려받아 보내주세요.',true,'E_NEW_CAMPAIGN');}
 finally{staging=false;$('start').disabled=false;$('newAccountKind').disabled=!!(batchSession||integratedBusy);}
});

// Single source of truth for the place URL. Title generator edits the URL.
$('editPlaceUrl').addEventListener('click',()=>{
  try{
    const top=window.parent.document;
    const tab=top.getElementById('tabGenerator');
    if(!tab)throw Error('통합 제목 생성기 탭을 찾지 못했습니다.');
    tab.click();
    const input=top.getElementById('generator')?.contentDocument?.getElementById('placeUrl');
    if(input){input.scrollIntoView({block:'center',behavior:'smooth'});input.focus();}
  }catch(error){note('E_PLACE_EDIT · '+error.message,true,'E_PLACE_EDIT');}
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!changes[K])return;
  const value=String(changes[K].newValue?.placeUrls||'');
  if($('placeUrls').value!==value)$('placeUrls').value=value;
  prefs.placeUrls=value;
});

// Region edits always happen in the existing title generator to avoid duplicate settings.
$('editRegion').addEventListener('click',()=>{
  try{
    const outer=window.parent.document;
    const button=outer.getElementById('tabGenerator');
    if(!button)throw Error('통합 제목 생성기 탭을 찾지 못했습니다.');
    button.click();
    const input=outer.getElementById('generator')?.contentDocument?.getElementById('regions');
    if(input){input.scrollIntoView({block:'center',behavior:'smooth'});input.focus();}
  }catch(e){note('E_REGION_EDIT · '+e.message,true,'E_REGION_EDIT');}
});
// Switching to the deployment tab after building new titles refreshes the region and count.
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&changes.timoTitleContext)titleSync();
});

// TIMO 0.6.0 — explicit, per-resource transfer after a newly created
// campaign was SAVED. No deletion, no publish, no unverified success claim.
const transferTag='TIMO_TRANSFER_V060';
let transferBusy=false;
const kindSpecs={
 images:{path:'images',label:'리소스 이미지',max:39},
 references:{path:'references',kind:'references',label:'참고원고',max:60},
 titles:{path:'references',kind:'templates',label:'제목',max:1},
 headers:{path:'features',kind:'headers',label:'헤더용 이미지',max:5},
 overlays:{path:'features',kind:'overlays',label:'오버레이 이미지',max:60}
};

// Independent phone-image folders; do not overwrite the normal deployment handles or prefs.
const PHONE_IDS=['1668-3101','1668-2886','1668-3291'];
const phoneFolders=new Map();
let phoneFolderBusy=false;
function phoneFolderKey(phone,kind){
 if(!PHONE_IDS.includes(phone)||!['headers','overlays'].includes(kind))throw Error('E_PHONE_SET · 지원하지 않는 전화번호 또는 이미지 종류입니다.');
 return 'phone-image-v1:'+phone+':'+kind;
}
async function phoneFiles(phone,kind){
 const key=phoneFolderKey(phone,kind),h=phoneFolders.get(key);
 if(!h||await permission(h)!=='granted')throw Error('E_PHONE_FOLDER · '+phone+' '+kindSpecs[kind].label+' 폴더를 연결하고 접근 권한을 허용하세요.');
 const out=[];
 for await(const [,child] of h.entries()){
  if(child.kind==='file'&&ext[kind].test(child.name))out.push(await child.getFile());
  if(out.length>kindSpecs[kind].max)break;
 }
 out.sort((a,b)=>a.name.localeCompare(b.name,'ko',{numeric:true}));
 if(!out.length||out.length>kindSpecs[kind].max)throw Error('E_PHONE_COUNT · '+phone+' '+kindSpecs[kind].label+' 파일은 1~'+kindSpecs[kind].max+'개여야 합니다.');
 if(out.some(f=>f.size===0)||out.reduce((s,f)=>s+f.size,0)>200*1024*1024)throw Error('E_PHONE_SIZE · '+phone+' '+kindSpecs[kind].label+' 빈 파일 또는 총 200MB 초과');
 return out;
}
async function loadPhoneFolders(){
 for(const phone of PHONE_IDS)for(const kind of ['headers','overlays']){
  const key=phoneFolderKey(phone,kind);
  let h=await get(key).catch(()=>null);
  if(!h)h=await backupGet('handle:'+key);
  if(h?.kind==='directory')phoneFolders.set(key,h);
 }
}
async function renderPhoneFolder(phone,kind){
 const key=phoneFolderKey(phone,kind),el=$('phoneFolder-'+phone+'-'+kind),h=phoneFolders.get(key);
 if(!el)return;
 if(!h){el.textContent='폴더 미연결';return;}
 try{const fs=await phoneFiles(phone,kind);el.textContent=h.name+' · '+fs.length+'개 · '+fs.map(f=>f.name).join(', ');}
 catch(e){el.textContent=h.name+' · '+e.message;}
}
async function phoneFolderAction(phone,kind,action){
 if(phoneFolderBusy||batchSession||batchPlan||integratedBusy||staging||transferBusy||slotBusy)return;
 phoneFolderBusy=true;
 const status=$('phoneImageStatus'),key=phoneFolderKey(phone,kind);
 try{
  if(action==='pick'){
   const opts={mode:'read',id:'timo-phone-'+phone+'-'+kind};
   const prior=phoneFolders.get(key);if(prior)opts.startIn=prior;
   const h=await showDirectoryPicker(opts);
   // A single identical directory must not be assigned to two different phone numbers.
   for(const other of PHONE_IDS)if(other!==phone){
    for(const k of ['headers','overlays']){
     const existing=phoneFolders.get(phoneFolderKey(other,k));
     if(existing&&await h.isSameEntry(existing))throw Error(other+' 번호에 이미 등록된 폴더입니다. 번호별 폴더를 구분하세요.');
    }
   }
   await put(key,h);await backupPut('handle:'+key,h);
   phoneFolders.set(key,h);
  }else{
   const h=phoneFolders.get(key);
   if(!h||await permission(h,true)!=='granted')throw Error('폴더를 먼저 연결하고 읽기 권한을 허용하세요.');
  }
  status.textContent=phone+' · '+kindSpecs[kind].label+' 설정 저장 완료';
 }catch(e){if(e.name!=='AbortError')status.textContent='설정 실패: '+e.message;}
 finally{phoneFolderBusy=false;await renderPhoneFolder(phone,kind);}
}
async function inspectPhoneAssets(phone){
 if(!PHONE_IDS.includes(phone))throw Error('E_PHONE_SET · 전화번호를 선택하세요.');
 if(phoneFolderBusy)throw Error('이미지 폴더 설정이 끝난 뒤 실행하세요.');
 const headers=await phoneFiles(phone,'headers'),overlays=await phoneFiles(phone,'overlays');
 return {phone,headers,overlays};
}
function initPhoneFolders(){
 const root=$('phoneImageSets');if(!root)return;
 for(const phone of PHONE_IDS){
  const section=document.createElement('div');section.style.cssText='border:1px solid #d6e0ef;border-radius:8px;padding:9px;margin:7px 0';
  const title=document.createElement('strong');title.textContent=phone;section.append(title);
  for(const kind of ['headers','overlays']){
   const row=document.createElement('div');row.className='row';
   const name=document.createElement('span');name.textContent=kindSpecs[kind].label;
   const pickBtn=document.createElement('button');pickBtn.type='button';pickBtn.textContent='폴더 선택 / 변경';pickBtn.onclick=()=>phoneFolderAction(phone,kind,'pick');
   const allowBtn=document.createElement('button');allowBtn.type='button';allowBtn.textContent='접근 권한 확인';allowBtn.onclick=()=>phoneFolderAction(phone,kind,'allow');
   const info=document.createElement('div');info.id='phoneFolder-'+phone+'-'+kind;info.className='small';info.textContent='폴더 확인 중';info.style.overflowWrap='anywhere';
   row.append(name,pickBtn,allowBtn);section.append(row,info);
  }
  root.append(section);
 }
 return loadPhoneFolders().then(()=>Promise.all(PHONE_IDS.flatMap(phone=>['headers','overlays'].map(kind=>renderPhoneFolder(phone,kind))))).catch(e=>{$('phoneImageStatus').textContent='번호별 이미지 설정 불러오기 실패: '+e.message;});
}
function batchFeatureFiles(kind){
 if(!batchPlan?.phone||!['headers','overlays'].includes(kind))return null;
 if(batchSession?.phoneAssets?.phone!==batchPlan.phone)throw Error('E_PHONE_MISMATCH · 작업 번호와 이미지 세트 번호가 다릅니다.');
 const fs=batchSession.phoneAssets[kind];
 if(!Array.isArray(fs)||!fs.length)throw Error('E_PHONE_FOLDER · 해당 번호 이미지 세트가 없습니다.');
 return fs;
}

const statusAsset=(message,bad=false)=>{
 $('assetStatus').className='status'+(bad?' err':'');
 $('assetStatus').textContent=message;
 const summary=$('runStatus');
 if(summary){summary.textContent=message;summary.className='status'+(bad?' err':'');}
 if(bad){
  logs.push({time:new Date().toISOString(),code:'E_ASSET_TRANSFER',message});
  $('diagnostic').textContent=logs.slice().reverse().map(x=>x.time+' ['+x.code+'] '+x.message).join('\n\n');
  const panel=$('diagnostic').closest('section');
  if(panel?.classList.contains('tm-folded'))panel.querySelector('.tm-toggle')?.click();
 }

};
// v0.6.2 SAFETY: never select an arbitrary open campaign as a destination.
// A browser tab does not establish that the campaign was just created.
const discoverCampaign=async()=>{
 // READ-ONLY correlation with the exact tab opened by this new-campaign run.
 // Do not reuse an arbitrary tab or treat a matching row as save-response proof.
 $('campaignId').value='';
 const state=await chrome.storage.local.get(['timoNewCampaignPendingV1','timoNewCampaignStagedV1']);
 const pending=state.timoNewCampaignPendingV1,staged=state.timoNewCampaignStagedV1;
 if(!pending?.campaignName||!staged?.tabId)
   throw Error('E_CAMPAIGN_TRACE_MISSING · 이번 확장프로그램에서 시작한 신규 캠페인 기록이 없습니다. 먼저 신규 배포 설정 시험을 실행하세요.');
 if(staged.created!==false||staged.placeUrl!==pending.placeUrl)
   throw Error('E_CAMPAIGN_TRACE_CHANGED · 시작 기록과 저장 대기 기록이 일치하지 않습니다.');
 let tab;try{tab=await chrome.tabs.get(staged.tabId);}
 catch{throw Error('E_ORIGINAL_TAB_CLOSED · 새 배포를 시작했던 티모 탭이 닫혀 있어 저장 결과를 대조할 수 없습니다.');}
 const url=new URL(tab.url||'about:blank');
 if(!['xn--v52b175b.site','www.xn--v52b175b.site'].includes(url.hostname)
    ||url.pathname!=='/posts/places')
   throw Error('E_LIST_NOT_OPEN · 신규 캠페인 시험에서 열린 티모 탭이 배포 목록으로 돌아오지 않았습니다. 저장 결과를 확인할 수 없습니다.');
 const inspected=await chrome.scripting.executeScript({
   target:{tabId:staged.tabId},
   func:(expected)=>{
     if(location.pathname!=='/posts/places')return {ok:false,code:'E_PAGE_CHANGED'};
     const clean=t=>String(t||'').replace(/\s+/g,' ').trim();
     const rows=[...document.querySelectorAll('tbody tr')];
     // Match the *whole* campaign name inside one table cell, not substring.
     const matches=rows.filter(row=>[...row.querySelectorAll('td')]
       .some(td=>clean(td.innerText||td.textContent)===expected));
     if(matches.length!==1)return {ok:false,code:matches.length?'E_AMBIGUOUS_CAMPAIGN':'E_CAMPAIGN_NOT_ON_PAGE',
       matches:matches.length,visibleRows:rows.length};
     const row=matches[0];
     const headers=[...document.querySelectorAll('thead th')].map(th=>clean(th.innerText||th.textContent));
     const cells=[...row.querySelectorAll('td')];
     const idHeaderIndex=headers.findIndex(t=>t==='ID'||t==='아이디'||t==='번호');
     const possible=[];
     if(idHeaderIndex>=0&&cells[idHeaderIndex]){
       const c=clean(cells[idHeaderIndex].innerText||cells[idHeaderIndex].textContent);
       if(/^\d{3,12}$/.test(c))possible.push({value:c,source:'ID 열'});
     }
     const links=[...row.querySelectorAll('a[href]')];
     for(const a of links){
       try{
         const u=new URL(a.href,location.href);
         const m=u.pathname.match(/^\/posts\/places\/(\d{3,12})(?:\/|$)/);
         if(m)possible.push({value:m[1],source:'해당 행의 상세 링크'});
       }catch{}
     }
     const values=[...new Set(possible.map(x=>x.value))];
     return {ok:true,matchedCampaignName:true,visibleRows:rows.length,matchingRows:1,
       candidateId:values.length===1?values[0]:null,
       candidateSource:values.length===1?possible[0].source:null,
       idAmbiguous:values.length>1,source:'현재 티모 목록의 캠페인 이름 일치 행'};
   },
   args:[pending.campaignName]
 });
 const res=inspected?.[0]?.result;
 if(!res?.ok){
   const errorCodes={E_PAGE_CHANGED:'검사 중 화면이 바뀌었습니다.',
     E_AMBIGUOUS_CAMPAIGN:'같은 캠페인 이름을 가진 행이 여러 개 있습니다.',
     E_CAMPAIGN_NOT_ON_PAGE:'현재 목록에 이번 캠페인 이름과 완전히 일치하는 행이 없습니다. 목록 페이지 정렬 또는 검색 결과를 확인해 주세요.'};
   throw Error((res?.code||'E_SCAN_FAILED')+' · '+(errorCodes[res?.code]||'티모 목록을 읽지 못했습니다.'));
 }
 // Read-only evidence; never treat a matching row as authenticated save.
 const candidate=res.candidateId
   ?'후보 ID '+res.candidateId+' ('+res.candidateSource+')'
   :'ID 열/상세 링크에서 ID를 찾지 못했습니다.';
 const checked={campaignName:pending.campaignName,placeUrl:pending.placeUrl,
   candidateId:res.candidateId||null,candidateSource:res.candidateSource||null,
   tabId:staged.tabId,checkedAt:new Date().toISOString(),
   matchingRows:res.matchingRows,verifiedNewSave:false};
 await chrome.storage.local.set({timoCampaignListCandidateV064:checked});
 statusAsset('목록 대조 완료 (읽기 전용)\n캠페인명: '+pending.campaignName+
   '\n'+candidate+
   '\n검사 일시: '+new Date(checked.checkedAt).toLocaleString('ko-KR')+
   '\n저장 응답 미검증 · 업로드 안전 잠금 유지');

};
$('findCampaignId').addEventListener('click',()=>discoverCampaign().catch(e=>statusAsset(e.message,true)));
function readTitleWorkbook(){
 return new Promise((resolve,reject)=>{
   const req=indexedDB.open('TIMO_GENERATED_TITLE_V1',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('title');
   req.onerror=()=>reject(req.error||Error('제목 XLSX 저장소 읽기 실패'));
   req.onsuccess=()=>{
     const db=req.result;
     if(!db.objectStoreNames.contains('title')){db.close();reject(Error('제목을 다시 생성해 주세요.'));return;}
     const tx=db.transaction('title','readonly');
     const r=tx.objectStore('title').get('latest');
     r.onsuccess=()=>{db.close();resolve(r.result);};
     r.onerror=()=>{db.close();reject(r.error);};
   };
 });
}

// Regional reference copies are created in memory; the original folder is read-only.
let batchReferenceCache=null;
async function prepareRegionReferences(sourceFiles,job){
 if(!job?.bodyEnabled)return null;
 if(!window.timoRegionReference?.transformFiles)
   throw Error('E_BODY_ENGINE · 지역별 참고원고 생성 모듈을 찾지 못했습니다. 배포 설정 페이지를 다시 열어 주세요.');
 return window.timoRegionReference.transformFiles(sourceFiles,{city:job.shortName,minCount:job.bodyMinCount,shatsiMinCount:job.shatsiMinCount??0,shasiMinCount:job.shasiMinCount??0});
}

async function transferFiles(kind,options={}){
 const spec=kindSpecs[kind];
 if(!spec)throw Error('E_TRANSFER_KIND · 지원하지 않는 자료 종류');
 const id=String($('campaignId').value||'').trim();
 if(!/^[0-9]{3,12}$/.test(id))throw Error('E_CAMPAIGN_ID · 저장한 신규 배포의 숫자 ID를 확인해 주세요.');
 let fs=[];
 if(kind==='titles'){
   const foreign=foreignRegionKeywords();
   if(foreign.length)throw Error('E_TITLE_REGION · 제목에 다른 지역 키워드 '+foreign.join(', ')+'가 포함되어 있습니다. 제목 생성기에서 수정 후 다시 생성하세요.');
   const result=await readTitleWorkbook();
   if(!result?.blob||!(result.blob instanceof Blob))throw Error('E_WORKBOOK_MISSING · 생성 제목 XLSX를 찾지 못했습니다. 제목 생성기에서 다시 생성해 주세요.');
   if(result.titleCount!==context.titlesCount||result.uniqueComplexCount!==context.uniqueComplexCount)
     throw Error('E_WORKBOOK_STALE · 제목 XLSX와 현재 생성기 단지/제목 수가 다릅니다. 제목을 다시 생성해 주세요.');
   const normalizeRegions=v=>[...new Set((v||[]).map(x=>String(x).trim()))].sort().join('|');
   if(normalizeRegions(result.regions)!==normalizeRegions(context.regions))
     throw Error('E_WORKBOOK_REGION · 생성 제목 파일의 배포지역이 다릅니다. 다시 제목을 생성해 주세요.');
   fs=[new File([result.blob],'TIMO_generated_titles_'+String(result.createdAt||'').slice(0,10)+'.xlsx',
     {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})];
 }else{
   const key=kind;
   const phoneAssets=batchFeatureFiles(kind);
   if(phoneAssets){fs=phoneAssets;}else{
   if(!handles[key])throw Error('E_FOLDER_MISSING · '+spec.label+' 폴더가 실제로 연결되지 않았습니다.'+(folderPath(key)?' 저장된 경로: '+folderPath(key)+'.':'')+' [폴더 선택 / 변경]으로 접근을 연결해 주세요.');
   const p=await permission(handles[key]);
   if(p!=='granted')throw Error('E_FOLDER_PERMISSION · '+spec.label+' 폴더 접근 권한을 다시 허용하세요.');
   fs=await files(key);
   }
   if(kind==='references'&&batchPlan?.bodyEnabled){
     const prepared=batchReferenceCache?.job===batchPlan?batchReferenceCache.prepared:
       await prepareRegionReferences(fs,batchPlan);
     fs=prepared.files;
   }
   if(kind==='images'&&fs.length!==39)
     throw Error('E_IMAGE_COUNT · 리소스 이미지 39장이 필요합니다. 현재 '+fs.length+'장입니다.');
   if(kind==='references'&&fs.length<1)
     throw Error('E_REFERENCE_COUNT · 참고원고 폴더에 TXT/DOCX 파일이 없습니다.');
 }
 if(!fs.length||fs.length>spec.max)throw Error('E_FILE_COUNT · '+spec.label+' 파일은 1~'+spec.max+'개여야 합니다.');
 const total=fs.reduce((sum,f)=>sum+f.size,0);
 if(total>200*1024*1024)throw Error('E_UPLOAD_SIZE · 전체 파일이 200MB를 초과합니다.');
 const pending=(await chrome.storage.local.get('timoNewCampaignPendingV1')).timoNewCampaignPendingV1;
 const name=String(pending?.campaignName||'확인 필요');
 if(!options.skipConfirm&&!confirm('자료 등록 시험\n\n캠페인 ID: '+id+'\n최근 생성 캠페인명: '+name+
     '\n자료: '+spec.label+'\n파일: '+fs.length+'개 ('+Math.round(total/1024/1024*10)/10+' MB)\n\n기존 자료는 삭제하지 않습니다. 잘못된 ID에 보내면 기존 자료에 추가될 수 있습니다. 이 배포가 신규로 저장한 캠페인인지 직접 확인하셨습니까?'))return {skipped:true};
 const target='https://xn--v52b175b.site/posts/places/'+id+'/'+spec.path;
 const tab=options.reuseBatchTab===true&&batchSession
   ?await acquireBatchAutomationTab(target,false)
   :await createTimoTab({url:target,active:false});
 let loaded=false;
 for(let retries=0;retries<35;retries++){
   const state=await chrome.tabs.get(tab.id);
   if(state.status==='complete'){loaded=true;break;}
   await new Promise(resolve=>setTimeout(resolve,400));
 }
 if(!loaded)throw Error('E_TAB_LOAD · 티모 자료 화면이 열리지 않습니다.');
 // Manual-ID safety check: TiMO renders the campaign header after the tab
 // reports complete, so retry the check for up to 10 seconds. Transfer only
 // when both the exact resource path and latest campaign name are present.
 const expectedName=String(pending?.campaignName||'').trim();
 if(!expectedName)throw Error('E_CAMPAIGN_NAME_MISSING · 최근 생성 캠페인명이 없습니다. 신규 배포 설정 시험부터 다시 실행해 주세요.');
 const expectedPath='/posts/places/'+id+'/'+spec.path;
 let check=null;
 for(let attempt=1;attempt<=20;attempt++){
   const verified=await chrome.scripting.executeScript({
     target:{tabId:tab.id},
     func:(expected,pathExpected)=>{
       const clean=t=>String(t||'').replace(/\s+/g,' ').trim();
       const bodyText=clean(document.body?.innerText||document.body?.textContent||'');
       const heading=[...document.querySelectorAll('h1,h2,h3')]
         .map(x=>clean(x.innerText||x.textContent)).join(' | ');
       return {
         ok:location.pathname===pathExpected&&(heading.includes(expected)||bodyText.includes(expected)),
         heading,path:location.pathname,ready:document.readyState,
         textSample:bodyText.slice(0,240)
       };
     },
     args:[expectedName,expectedPath]
   });
   check=verified?.[0]?.result||null;
   if(check?.ok)break;
   if(attempt<20)await new Promise(resolve=>setTimeout(resolve,500));
 }
 if(!check?.ok){
   await updateTimoTab(tab.id,{active:true}).catch(()=>{});
   throw Error('E_CAMPAIGN_TARGET_MISMATCH · 입력한 ID '+id+' 화면에서 최근 캠페인명 "'+
     expectedName+'"을 10초 동안 확인하지 못했습니다. 현재 경로: '+(check?.path||'확인불가')+
     ' · 화면 제목: '+(check?.heading||'없음')+' · 파일은 전송하지 않았습니다.');
 }
 statusAsset('캠페인 대상 확인 완료 · ID '+id+' · '+spec.label+' 전송을 시작합니다.');
 await chrome.scripting.executeScript({target:{tabId:tab.id},files:['timo-file-transfer.js']});
 const send=async msg=>{
   const answer=await chrome.tabs.sendMessage(tab.id,{tag:transferTag,...msg});
   if(!answer?.ok)throw Error(answer?.error||'티모 파일 전송 응답이 없습니다.');
   return answer;
 };
 const session='asset-'+Date.now()+'-'+kind;
 try{
   await send({cmd:'INIT',session,kind:spec.kind||spec.path,campaignId:id,headerLayout:prefs.headerLayout,

     files:fs.map(f=>({name:f.name,size:f.size,type:f.type||''}))});
   const maxChunk=256*1024;
   for(let i=0;i<fs.length;i++){
     const file=fs[i];let chunkIndex=0;
     for(let at=0;at<file.size;at+=maxChunk){
       const buffer=new Uint8Array(await file.slice(at,at+maxChunk).arrayBuffer());
       let binary='';
       for(let j=0;j<buffer.length;j+=32768)
         binary+=String.fromCharCode(...buffer.subarray(j,j+32768));
       await send({cmd:'CHUNK',session,fileIndex:i,chunkIndex:chunkIndex++,payload:btoa(binary)});
     }
     statusAsset(spec.label+' 전송 중: '+(i+1)+'/'+fs.length+'개 · 캠페인 ID '+id);
   }
   const reply=await send({cmd:'COMMIT',session});
   if(reply.state!=='FILES_SELECTED'||reply.selectedCount!==fs.length)
     throw Error('E_TRANSFER_CONFIRM · 티모의 파일 선택칸에 모두 전달되지 않았습니다.');
   statusAsset(spec.label+' '+fs.length+'개가 티모 파일 선택칸에 전달됐습니다.\n서버 등록 성공 여부는 미확인입니다. 티모 화면에서 실제 업로드 목록/건수를 확인하세요.\n캠페인 ID: '+id);
   if(options.activateOnFinish!==false)await updateTimoTab(tab.id,{active:true});
   return {ok:true,kind,count:fs.length,tabId:tab.id,campaignId:id};
 }catch(e){
   await send({cmd:'CANCEL',session}).catch(()=>{});
   throw e;
 }
}

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));


// Keep the previous upload workflow when TiMO has no readable count.
 // A positive shortage, wrong target, conflicting count or active upload must not be ignored.
async function waitResourceImages(tabId,id,name,expected,timeout=75000){
 const began=Date.now(),end=began+timeout;let last=null,stable=0,quietSince=0,seenCount=false;
 while(Date.now()<end){
  const r=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:(id,name)=>{
   const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
   const body=clean(document.body?.innerText||document.body?.textContent);
   if(location.pathname.replace(/\/$/,'')!=='/posts/places/'+id+'/images'||!body.includes(name))return {target:false,count:null};
   const visible=e=>e.getClientRects().length>0;
   const nodes=[...document.querySelectorAll('button,h1,h2,h3,h4,label,span,p,div')].filter(visible);
   const texts=nodes.map(e=>clean(e.innerText)).filter(t=>t.length>0&&t.length<100);
   const found=new Set();
   for(const t of texts){
    const m=t.match(/^(?:리소스\s*)?이미지(?:\s*(?:등록|업로드|목록|추가|선택))?\s*\(?\s*(\d{1,3})\s*\/\s*100\s*\)?$/)
      ||t.match(/^(?:등록된|등록\s*완료|업로드\s*완료)\s*(?:리소스\s*)?이미지\s*[:：]?\s*(\d{1,3})\s*(?:개|장)$/)
      ||t.match(/^(?:리소스\s*)?이미지\s*(?:등록\s*수량|등록\s*완료|등록\s*건수|총)\s*[:：]?\s*(\d{1,3})\s*(?:개|장)$/)
      ||t.match(/^(?:리소스\s*)?이미지\s*(?:등록|업로드|목록)?\s*\(\s*(\d{1,3})\s*(?:개|장)\s*\)$/);
    if(m)found.add(Number(m[1]));
   }
   // Count on the unique image-upload control, e.g. "파일 선택 (39/100)".
   for(const el of nodes.filter(e=>e.matches('button,label'))){
    const t=clean(el.innerText),m=t.match(/^(?:리소스\s*이미지|이미지|파일)\s*(?:추가|등록|선택|업로드)\s*\(\s*(\d{1,3})\s*\/\s*100\s*\)$/);
    if(m)found.add(Number(m[1]));
   }
   const dialogs=[...document.querySelectorAll('[role="dialog"],[aria-modal="true"],.swal2-popup,.ant-modal,.modal-dialog')].filter(visible);
   const shortage=dialogs.some(e=>/이미지가\s*부족|30개\s*이상\s*업로드/.test(clean(e.textContent)));
   const pending=dialogs.length>0||[...document.querySelectorAll('[role="progressbar"],progress,[aria-busy="true"]')].some(visible)||texts.some(t=>/^(?:이미지\s*)?(?:업로드|등록|전송|처리)\s*중(?:[.\s…0-9/%]*)$/.test(t));
   return {target:true,count:found.size===1?[...found][0]:null,conflict:found.size>1,shortage,pending};
  },args:[String(id),String(name)]});
  last=r?.[0]?.result||null;
  if(last?.shortage)throw Error('E_RESOURCE_IMAGE_SHORTAGE · ID '+id+' · 티모에서 이미지 부족을 표시했습니다.');
  if(Number.isInteger(last?.count))seenCount=true;
  if(last?.target&&!last.pending&&!last.conflict&&Number.isInteger(last.count)&&last.count>=expected){
   if(++stable>=2)return {count:last.count,verified:true};
  }else stable=0;
  if(last?.target&&!last.pending&&!last.conflict&&last.count===null&&!seenCount){
   if(!quietSince)quietSince=Date.now();
   // No numeric label is not a negative server response. Retain the verified
   // file-selection result, allow the original workflow, and let TiMO gate start.
   if(Date.now()-began>=30000&&Date.now()-quietSince>=5000){
    statusAsset('리소스 이미지 '+expected+'장 전달 · 화면 수량 표시 없음 · 티모 [진행] 검증으로 계속');
    return {count:null,verified:false};
   }
  }else quietSince=0;
  statusAsset('리소스 이미지 확인 중 · '+(last?.count??'표시 없음')+'/'+expected+'장 · ID '+id);
  await sleep(1000);
 }
 const code=last?.target&&Number.isInteger(last.count)&&last.count<expected?'E_RESOURCE_IMAGE_SHORTAGE':'E_RESOURCE_IMAGE_UNVERIFIED';
 throw Error(code+' · ID '+id+' · 이미지 '+expected+'장 확인 실패 (표시 '+(last?.count??'미확인')+'). [진행]하지 않았습니다.');
}

// Recover only the precise v0.7.64 failure before any other assets were sent.
async function reopenImageStage(rec){
 const id=String(rec.campaignId),name=String(rec.campaignName);
 const expectedPrefix=buildCampaignName(context.regions,context.districts).replace(/\d{8}_\d{4}_\d{5}$/,'');
 if(!/^\d{3,12}$/.test(id)||!expectedPrefix||!name.startsWith(expectedPrefix))
   throw Error('E_RESUME_IDENTITY · 기존 캠페인과 선택 지역/번호가 일치하지 않습니다.');
 const tab=await acquireBatchAutomationTab('https://xn--v52b175b.site/posts/places',false);
 await waitTabReady(tab.id);
 let result=null;
 for(let i=0;i<30;i++){
  const r=await chrome.scripting.executeScript({target:{tabId:tab.id},func:(id,name)=>{
   const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
   if(location.pathname!=='/posts/places')return 'waiting';
   const rows=[...document.querySelectorAll('tbody tr')].filter(row=>[...row.querySelectorAll('td')].some(td=>norm(td.innerText||td.textContent)===name));
   if(!rows.length)return 'waiting';
   if(rows.length!==1)return 'mismatch';
   const row=rows[0],ids=[...new Set([...row.querySelectorAll('a[href]')].map(a=>{try{return new URL(a.href,location.href).pathname.match(/^\/posts\/places\/(\d{3,12})(?:\/|$)/)?.[1];}catch{return null;}}).filter(Boolean))];
   if(ids.length!==1||ids[0]!==id)return 'mismatch';
   const actions=[...row.querySelectorAll('button,[role="button"]')].filter(b=>b.getClientRects().length);
   const start=actions.filter(b=>norm(b.textContent)==='진행'),stop=actions.filter(b=>norm(b.textContent)==='중단');
   if(/진행 중|배포 중|실행 중/.test(norm(row.innerText))||stop.some(b=>!b.disabled&&b.getAttribute('aria-disabled')!=='true'))return 'active';
   return start.length===1&&!start[0].disabled&&start[0].getAttribute('aria-disabled')!=='true'?'idle':'waiting';
  },args:[id,name]});
  result=r?.[0]?.result;
  if(result==='idle')break;
  if(result==='active'||result==='mismatch')break;
  await sleep(500);
 }
 if(result!=='idle')throw Error('E_RESUME_IDENTITY · ID '+id+'의 정확한 미실행 캠페인 행을 확인하지 못했습니다 ('+result+').');
 const imageTab=await acquireBatchAutomationTab('https://xn--v52b175b.site/posts/places/'+id+'/images',false);
 await waitTabReady(imageTab.id);
 await chrome.storage.local.set({timoNewCampaignPendingV1:{campaignName:name,placeUrl:batchPlan.placeUrl},
  timoNewCampaignStagedV1:{created:true,campaignId:id,campaignName:name,tabId:imageTab.id}});
 $('campaignId').value=id;
 return {id,campaignName:name,tabId:imageTab.id};
}

async function preflightIntegratedAssets(){
 await titleSync();
 if(batchPlan?.tagPrefixEnabled)batchBottomTags(batchPlan);
 // Images
 if(!handles.images)throw Error('E_FOLDER_MISSING · 리소스 이미지 폴더를 먼저 연결하세요.');
 if(await permission(handles.images)!=='granted')throw Error('E_FOLDER_PERMISSION · 리소스 이미지 폴더 접근 권한을 허용하세요.');
 const imageFiles=await files('images');
 if(imageFiles.length!==39)throw Error('E_IMAGE_COUNT · 리소스 이미지 39장이 필요합니다. 현재 '+imageFiles.length+'장입니다.');
 // References
 if(!handles.references)throw Error('E_FOLDER_MISSING · 참고원고 폴더를 먼저 연결하세요.');
 if(await permission(handles.references)!=='granted')throw Error('E_FOLDER_PERMISSION · 참고원고 폴더 접근 권한을 허용하세요.');
 const referenceFiles=await files('references');
 if(referenceFiles.length<1)throw Error('E_REFERENCE_COUNT · 참고원고 폴더에 TXT/DOCX 파일이 없습니다.');
 if(referenceFiles.length>60)throw Error('E_REFERENCE_COUNT · 참고원고는 60개까지 사용할 수 있습니다.');
 if(referenceFiles.some(f=>f.size>30*1024*1024))throw Error('E_REFERENCE_SIZE · 참고원고 파일당 30MB를 초과할 수 없습니다.');
 batchReferenceCache=null;
 if(batchPlan?.bodyEnabled){
   const prepared=await prepareRegionReferences(referenceFiles,batchPlan);
   batchReferenceCache={job:batchPlan,prepared};
 }
 // Titles
 const workbook=await readTitleWorkbook();
 if(!workbook?.blob||!(workbook.blob instanceof Blob))throw Error('E_WORKBOOK_MISSING · 생성 제목 XLSX를 찾지 못했습니다. 제목을 다시 생성하세요.');
 if(workbook.titleCount!==context.titlesCount||workbook.uniqueComplexCount!==context.uniqueComplexCount)
   throw Error('E_WORKBOOK_STALE · 제목 XLSX와 현재 제목 생성 결과가 다릅니다. 제목을 다시 생성하세요.');
 const normalizeRegions=v=>[...new Set((v||[]).map(x=>String(x).trim()))].sort().join('|');
 if(normalizeRegions(workbook.regions)!==normalizeRegions(context.regions))
   throw Error('E_WORKBOOK_REGION · 제목 XLSX의 배포지역이 현재 선택과 다릅니다.');
 for(const key of ['headers','overlays']){
  if(batchPlan?.phone){batchFeatureFiles(key);continue;}
  if(!prefs[key==='headers'?'useHeaders':'useOverlays'])continue;
  if(!handles[key]||await permission(handles[key])!=='granted')throw Error('E_FEATURE_PERMISSION · '+kindSpecs[key].label+' 폴더를 연결하고 권한을 허용하세요.');
  const fs=await files(key);
  if(!fs.length||fs.length>kindSpecs[key].max)throw Error('E_FEATURE_COUNT · '+kindSpecs[key].label+' 파일은 1~'+kindSpecs[key].max+'개여야 합니다.');
 }
 return {images:imageFiles.length,references:referenceFiles.length,titles:workbook.titleCount};
}

async function waitForNewStaging(previousStamp,timeout=330000){
 const end=Date.now()+timeout;
 let sawBusy=false;
 while(Date.now()<end){
   if(staging)sawBusy=true;
   const data=(await chrome.storage.local.get('timoNewCampaignStagedV1')).timoNewCampaignStagedV1;
   if(data?.stagedAt&&data.stagedAt!==previousStamp&&data.created===false&&data.tabId)return data;
   if(!staging&&(sawBusy||stageFailure))throw Error('E_INTEGRATED_STAGE · '+(stageFailure||'자동입력 종료 · 상세 원인 없음'));
   await sleep(250);
 }
 throw Error('E_INTEGRATED_STAGE_TIMEOUT · 새 배포 자동입력 완료를 330초 동안 기다렸습니다.');
}

async function clickSaveAndFindCampaignId(staged){
 const state=await chrome.storage.local.get('timoNewCampaignPendingV1');
 const pending=state.timoNewCampaignPendingV1;
 if(!pending?.campaignName)throw Error('E_CAMPAIGN_NAME_MISSING · 저장할 신규 캠페인명이 없습니다.');
 const tabId=staged.tabId;
 const clicked=await chrome.scripting.executeScript({
   target:{tabId},
   func:()=>{
     const visible=el=>!!el&&!!el.getClientRects().length&&!el.disabled;
     const clean=t=>String(t||'').replace(/\s+/g,' ').trim();
     const saves=[...document.querySelectorAll('button')].filter(b=>visible(b)&&clean(b.textContent)==='저장');
     if(saves.length!==1)return {ok:false,count:saves.length};
     saves[0].click();
     return {ok:true};
   }
 });
 if(!clicked?.[0]?.result?.ok)
   throw Error('E_SAVE_BUTTON · 저장 버튼을 유일하게 찾지 못했습니다 ('+(clicked?.[0]?.result?.count??'확인불가')+'개).');

 // Treat registration confirmations like the verified [진행] dialog:
 // execute in TiMO's MAIN world and recognize the visible dialog and its controls.
 // No global [등록] button is clicked without an exact matching confirmation.
 const confirmEnd=Date.now()+25000;
 let confirmHandled=false,confirmState=null;
 while(Date.now()<confirmEnd){
   await sleep(250);
   const checked=await chrome.scripting.executeScript({
     target:{tabId},world:'MAIN',
     func:(expectedName)=>{
       const clean=t=>String(t||'').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim();
       const visible=el=>!!el&&el.getClientRects().length>0&&!el.disabled;
       const label=el=>clean(el?.innerText||el?.textContent);
       const question=/등록\s*하시겠습니까\s*[?？]?/;
       // Do not infer completion from the URL: TiMO can keep /posts/places
       // while the registration confirmation modal is still visible.
       const buttons=[...document.querySelectorAll('button,[role="button"]')].filter(visible);
       const registerButtons=buttons.filter(b=>label(b)==='등록');
       const cancelButtons=buttons.filter(b=>label(b)==='취소');
       const matching=[];
       const scopeIsRegistrationDialog=scope=>{
         if(!question.test(label(scope)))return false;
         const controls=[...scope.querySelectorAll('button,[role="button"]')].filter(visible);
         return controls.filter(b=>label(b)==='등록').length===1
           &&controls.filter(b=>label(b)==='취소').length===1;
       };
       // Match the same visible dialog containers used by the working [진행] handler.
       const dialogs=[...document.querySelectorAll('[role="dialog"],[aria-modal="true"],.swal2-popup,.ant-modal,.ant-modal-content,.modal-dialog,.el-dialog')].filter(visible);
       for(const dialog of dialogs){
         if(!scopeIsRegistrationDialog(dialog))continue;
         const register=[...dialog.querySelectorAll('button,[role="button"]')].filter(b=>visible(b)&&label(b)==='등록');
         if(register.length===1)matching.push(register[0]);
       }
       // Fallback for sites whose modal has no dialog role/class: traverse from the
       // visible [등록] button, requiring the question and a unique [취소] sibling.
       if(!matching.length){
         for(const btn of registerButtons){
           for(let el=btn.parentElement,depth=0;el&&el!==document.body&&depth<16;el=el.parentElement,depth++){
             if(label(el).length>6000)break;
             if(!scopeIsRegistrationDialog(el))continue;
             const registers=[...el.querySelectorAll('button,[role="button"]')].filter(b=>visible(b)&&label(b)==='등록');
             if(registers[0]===btn){matching.push(btn);break;}
           }
         }
       }
       const unique=[...new Set(matching)];
       if(unique.length===1){
         unique[0].click();
         return {ok:true,clicked:true,path:location.pathname};
       }
       // A person may have manually clicked [등록] before this check.
       // Accept that case only when the modal is gone, the save form is gone,
       // and exactly one campaign row with the EXPECTED name and numeric ID exists.
       if(unique.length===0&&location.pathname==='/posts/places'&&
          !question.test(label(document.body))&&
          !buttons.some(b=>label(b)==='저장')){
         const rows=[...document.querySelectorAll('tbody tr')];
         const matches=rows.filter(row=>[...row.querySelectorAll('td')].some(td=>label(td)===expectedName));
         if(matches.length===1){
           const links=[...matches[0].querySelectorAll('a[href]')];
           const ids=[];
           for(const a of links){
             try{const m=new URL(a.href,location.href).pathname.match(/^\/posts\/places\/(\d{3,12})(?:\/|$)/);
               if(m)ids.push(m[1]);}catch{}
           }
           if(new Set(ids).size===1)return {ok:true,alreadyRegistered:true,path:location.pathname};
         }
       }
       return {ok:false,code:'E_REGISTER_MODAL_UNRESOLVED',
         dialogs:dialogs.length,registerButtons:registerButtons.length,cancelButtons:cancelButtons.length,
         matching:unique.length,promptVisible:question.test(label(document.body)),
         path:location.pathname};
     },
     args:[pending.campaignName]
   });
   confirmState=checked?.[0]?.result||null;
   if(confirmState?.ok){confirmHandled=true;break;}
 }
 if(!confirmHandled)
   throw Error('E_REGISTER_CONFIRM · [저장] 후 등록 확인창의 [등록] 버튼을 찾지 못했습니다. 상태: '+JSON.stringify(confirmState));

 const end=Date.now()+20000;
 let last=null;
 while(Date.now()<end){
   await sleep(500);
   let tab;
   try{tab=await chrome.tabs.get(tabId);}catch{throw Error('E_SAVE_TAB_CLOSED · 신규 배포 탭이 저장 후 닫혔습니다.');}
   const url=new URL(tab.url||'about:blank');
   if(!['xn--v52b175b.site','www.xn--v52b175b.site'].includes(url.hostname))continue;
   const inspected=await chrome.scripting.executeScript({
     target:{tabId},
     func:(expected)=>{
       if(location.pathname!=='/posts/places')return {ok:false,code:'E_WAIT_LIST',path:location.pathname};
       const clean=t=>String(t||'').replace(/\s+/g,' ').trim();
       const rows=[...document.querySelectorAll('tbody tr')];
       const matches=rows.filter(row=>[...row.querySelectorAll('td')].some(td=>clean(td.innerText||td.textContent)===expected));
       if(matches.length!==1)return {ok:false,code:matches.length?'E_AMBIGUOUS_CAMPAIGN':'E_CAMPAIGN_NOT_ON_PAGE',matches:matches.length};
       const row=matches[0],headers=[...document.querySelectorAll('thead th')].map(th=>clean(th.innerText||th.textContent));
       const cells=[...row.querySelectorAll('td')],possible=[];
       const idx=headers.findIndex(t=>t==='ID'||t==='아이디'||t==='번호');
       if(idx>=0&&cells[idx]){
         const v=clean(cells[idx].innerText||cells[idx].textContent);
         if(/^\d{3,12}$/.test(v))possible.push(v);
       }
       for(const a of row.querySelectorAll('a[href]')){
         try{const m=new URL(a.href,location.href).pathname.match(/^\/posts\/places\/(\d{3,12})(?:\/|$)/);if(m)possible.push(m[1]);}catch{}
       }
       const ids=[...new Set(possible)];
       return {ok:ids.length===1,id:ids[0]||null,ids,campaignMatches:matches.length};
     },
     args:[pending.campaignName]
   });
   last=inspected?.[0]?.result||null;
   if(last?.ok&&/^\d{3,12}$/.test(last.id)){
     const savedState={...staged,created:true,savedAt:new Date().toISOString(),campaignId:last.id,campaignName:pending.campaignName};
     await chrome.storage.local.set({
       timoNewCampaignStagedV1:savedState,
       timoCampaignListCandidateV064:{
         campaignName:pending.campaignName,placeUrl:pending.placeUrl,candidateId:last.id,
         candidateSource:'통합 새배포 저장 후 정확한 캠페인명 일치 행',tabId,checkedAt:new Date().toISOString(),
         matchingRows:1,verifiedNewSave:true
       }
     });
     $('campaignId').value=last.id;
     $('campaignId').dispatchEvent(new Event('input',{bubbles:true}));
     return {id:last.id,tabId};
   }
 }
 await updateTimoTab(tabId,{active:true}).catch(()=>{});
 throw Error('E_SAVED_CAMPAIGN_ID · [저장] 후 20초 동안 신규 캠페인 ID를 확인하지 못했습니다. 마지막 상태: '+JSON.stringify(last));
}

// Confirm only a context-specific TiMO upload/start dialog, never every [확인] on the page.
async function acknowledgeTimoDialog(tabId,kind,timeout=3200){
 const end=Date.now()+timeout;
 let found=false;
 while(Date.now()<end){
   await sleep(250);
   const rows=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:(phase)=>{
     const normalize=s=>String(s||'').replace(/\s+/g,' ').trim();
     const visible=x=>!!x&&x.getClientRects().length>0;
     const dialog=[...document.querySelectorAll('[role="dialog"],[aria-modal="true"],.swal2-popup,.ant-modal,.modal-dialog')]
       .filter(visible);
     if(dialog.length===0)return {state:'none'};
     if(dialog.length!==1)return {state:'unexpected',reason:'동시에 표시된 확인창 '+dialog.length+'개'};
     const panel=dialog[0],label=normalize(panel.textContent);
     if(/이미지가\s*부족|30개\s*이상\s*업로드/.test(label))return {state:'image_shortage',reason:label.slice(0,180)};
     const expected=phase==='start'?/(배포|진행|실행|시작)/:/(파일|업로드|등록|자료)/;
     if(!expected.test(label)||/(삭제하시겠|초기화하시겠|덮어쓰시겠|제거하시겠)/.test(label))
       return {state:'unexpected',reason:'예상하지 못한 확인창: '+label.slice(0,180)};
     const buttons=[...panel.querySelectorAll('button,[role="button"]')]
       .filter(b=>visible(b)&&!b.disabled&&['확인','등록','진행','시작','실행','예','업로드'].includes(normalize(b.textContent)));
     if(buttons.length===0)return {state:'waiting',reason:label.slice(0,160)};
     if(buttons.length!==1)return {state:'unexpected',reason:'확인창 버튼이 '+buttons.length+'개입니다: '+label.slice(0,160)};
     buttons[0].click();
     return {state:'confirmed',label:label.slice(0,120)};
   },args:[kind]});
   const r=rows?.[0]?.result||{state:'none'};
   if(r.state==='confirmed')return r;
   if(r.state==='waiting')found=true;
   if(r.state==='image_shortage')throw Error('E_RESOURCE_IMAGE_SHORTAGE · '+r.reason);
   if(r.state==='unexpected')throw Error('E_UNEXPECTED_TIMO_DIALOG · '+r.reason);
 }
 if(found)throw Error('E_UNEXPECTED_TIMO_DIALOG · 확인창 버튼이 활성화되지 않았습니다.');
 return {state:'none'};
}

async function startExactNewCampaign(saved){
 const state=(await chrome.storage.local.get('timoNewCampaignStagedV1')).timoNewCampaignStagedV1;
 const id=String(saved?.id||''),name=String(saved?.campaignName||'').trim();
 if(!/^\d{3,12}$/.test(id)||!name||state?.campaignId!==id||state?.campaignName!==name||state?.created!==true)
   throw Error('E_START_IDENTITY · 방금 등록한 캠페인의 이름과 ID가 일치하지 않습니다. [진행]을 누르지 않았습니다.');
 const tabId=saved.tabId;
 await updateTimoTab(tabId,{url:'https://xn--v52b175b.site/posts/places',active:false});
 await waitTabReady(tabId,25000);
 let last=null,clicked=false;
 for(let n=0;n<48;n++){
   await sleep(350);
   const result=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:(expectedId,expectedName)=>{
     if(location.pathname!=='/posts/places')return {state:'loading',path:location.pathname};
     const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
     const visible=x=>!!x&&x.getClientRects().length>0;
     const rows=[...document.querySelectorAll('tbody tr')];
     const matching=rows.filter(row=>[...row.querySelectorAll('td')].some(td=>norm(td.innerText||td.textContent)===expectedName));
     if(matching.length===0)return {state:'loading',rows:rows.length};
     if(matching.length!==1)return {state:'fatal',code:'E_START_DUPLICATE_NAME',matches:matching.length};
     const row=matching[0],headers=[...document.querySelectorAll('thead th')].map(th=>norm(th.innerText||th.textContent));
     const cells=[...row.querySelectorAll('td')],possible=[];
     const idx=headers.findIndex(t=>['ID','아이디','번호'].includes(t));
     if(idx>=0&&cells[idx]&&/^\d{3,12}$/.test(norm(cells[idx].innerText||cells[idx].textContent)))possible.push(norm(cells[idx].innerText||cells[idx].textContent));
     for(const a of row.querySelectorAll('a[href]')){
       try{const m=new URL(a.href,location.href).pathname.match(/^\/posts\/places\/(\d{3,12})(?:\/|$)/);if(m)possible.push(m[1]);}catch{}
     }
     const ids=[...new Set(possible)];
     if(ids.length!==1||ids[0]!==expectedId)return {state:'fatal',code:'E_START_CAMPAIGN_MISMATCH',ids,expectedId};
     const buttons=[...row.querySelectorAll('button,[role="button"]')].filter(visible);
     const actions=buttons.filter(b=>norm(b.textContent)==='진행');
     if(actions.length!==1)return {state:'fatal',code:'E_START_BUTTON',matches:actions.length};
     if(actions[0].disabled)return {state:'waiting',code:'E_START_DISABLED'};
     // Accept only an immediate synchronous native confirm for this campaign's
     // "진행" action. Never auto-approve delete, overwrite, or unrecognized prompts.
     let nativeConfirm=null;
     const prior=window.confirm;
     window.confirm=function(message){
       const t=norm(message);nativeConfirm=t.slice(0,180);
       return /(배포|진행|시작|실행)/.test(t)&&!/(삭제|초기화|덮어쓰기|제거|이미지가\s*부족|30개\s*이상\s*업로드)/.test(t);
     };
     try{actions[0].click();}finally{window.confirm=prior;}
     return {state:'clicked',nativeConfirm};
   },args:[id,name]});
   last=result?.[0]?.result||null;
   if(last?.state==='clicked'){
     if(/이미지가\s*부족|30개\s*이상\s*업로드/.test(last.nativeConfirm||''))throw Error('E_RESOURCE_IMAGE_SHORTAGE · '+last.nativeConfirm);
     clicked=true;break;
   }
   if(last?.state==='fatal')throw Error(last.code+' · '+JSON.stringify(last));
 }
 if(!clicked)throw Error('E_START_NOT_READY · 티모 [진행]을 17초 동안 활성 상태로 확인하지 못했습니다. '+JSON.stringify(last));
 await acknowledgeTimoDialog(tabId,'start',4500);
 // Read-only evidence: never click a second time if the first click was ambiguous.
 for(let retry=0;retry<34;retry++){
   await sleep(400);
   const result=await chrome.scripting.executeScript({target:{tabId},func:(expectedId,expectedName)=>{
     if(location.pathname!=='/posts/places')return {state:'navigation',path:location.pathname};
     const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
     const rows=[...document.querySelectorAll('tbody tr')];
     const matches=rows.filter(row=>[...row.querySelectorAll('td')].some(td=>norm(td.innerText||td.textContent)===expectedName));
     if(matches.length!==1)return {state:'unknown',matches:matches.length};
     const row=matches[0];
     const links=[...row.querySelectorAll('a[href]')].some(a=>{
       try{return new URL(a.href,location.href).pathname.match(new RegExp('^/posts/places/'+expectedId+'(?:/|$)'));}catch{return false;}
     });
     if(!links)return {state:'unknown',reason:'ID 링크 확인 불가'};
     const buttons=[...row.querySelectorAll('button')];
     const forward=buttons.find(b=>norm(b.textContent)==='진행');
     const stop=buttons.find(b=>norm(b.textContent)==='중단');
     const status=norm(row.innerText||row.textContent);
     if((forward?.disabled===true&&stop?.disabled===false)||/진행 중|배포 중|실행 중/.test(status))return {state:'started',status:status.slice(0,130)};
     return {state:'pending',status:status.slice(0,130)};
   },args:[id,name]});
   const state=result?.[0]?.result||null;
   if(state?.state==='started')return {verified:true,tabId,id};
 }
 await updateTimoTab(tabId,{active:true}).catch(()=>{});
 throw Error('E_START_UNVERIFIED · 신규 배포 ID '+id+'에서 [진행]은 클릭했지만 티모 목록의 실행 상태를 확인하지 못했습니다. 중복 클릭하지 않았습니다.');
}

async function runIntegratedOnce(onProgress,resume=null){
 if(integratedBusy||staging||transferBusy||slotBusy)throw Error('E_BATCH_BUSY · 이미 실행 중인 작업이 있습니다.');
 integratedBusy=true;
 $('newAccountKind').disabled=true;
 if(batchSession)batchSession.activeRunTabId=null;
 $('runAll').disabled=true;
 statusAsset('통합 실행 준비 검사 중 · 리소스 이미지 39장과 원고·제목·폴더 권한을 확인합니다.');
 let phase=resume?'resuming_images':'before_save',saved=resume?{id:String(resume.campaignId)}:null,campaignName=resume?.campaignName||'';
 const mark=async(next,detail={})=>{phase=next;if(onProgress)await onProgress({phase:next,...detail});};
 try{
   await mark(resume?'resuming_images':'before_save');
   const ready=await preflightIntegratedAssets();
   statusAsset('통합 실행 준비 완료 · 이미지 '+ready.images+'개 · 원고 '+ready.references+'개 · 제목 '+ready.titles+'개');
   if(resume){
     saved=await reopenImageStage(resume);
     statusAsset('기존 캠페인 ID '+saved.id+' · 이미지 중복 전송 없이 이어서 확인');
   }else{
   const old=(await chrome.storage.local.get('timoNewCampaignStagedV1')).timoNewCampaignStagedV1;
   const previousStamp=old?.stagedAt||'';
   await chrome.storage.local.remove(['timoNewCampaignStagedV1','timoCampaignListCandidateV064']);
   stageFailure='';
   integratedLaunch=true;
   $('start').click();
   const staged=await waitForNewStaging(previousStamp);
   integratedLaunch=false;

   statusAsset('새 배포 입력 완료 · [저장] → 확인창 [등록] 자동진행 → 신규 ID 확인 중…');
   campaignName=(await chrome.storage.local.get('timoNewCampaignPendingV1')).timoNewCampaignPendingV1?.campaignName||'';
   await mark('save_attempted',{campaignName});
   saved=await clickSaveAndFindCampaignId(staged);
   saved.campaignName=campaignName;
   await mark('created',{campaignId:saved.id,campaignName});
   statusAsset('신규 배포 저장 확인 · ID '+saved.id+'\n자료 업로드 시작 전 2초 대기 중…');
   await sleep(2000);
   }

   transferBusy=true;
   for(const id of ['uploadImageSet','uploadReferenceSet','uploadTitleSet','uploadHeaderSet','uploadOverlaySet'])$(id).disabled=true;
   const transferOptions={skipConfirm:true,activateOnFinish:false,reuseBatchTab:!!batchSession};
   statusAsset('통합 업로드 1/3 · 이미지 전송 중… · 전용 탭 재사용');
   const imageTransfer=resume?{tabId:saved.tabId,count:39}:await transferFiles('images',transferOptions);
   if(!resume)await acknowledgeTimoDialog(imageTransfer.tabId,'upload');
   const imageResult=await waitResourceImages(imageTransfer.tabId,saved.id,saved.campaignName,imageTransfer.count);
   await mark(imageResult.verified?'images_verified':'images_transferred',{campaignId:saved.id,campaignName});
   statusAsset('통합 업로드 2/3 · 참고원고 전송 중…');
   const referenceTransfer=await transferFiles('references',transferOptions);
   await acknowledgeTimoDialog(referenceTransfer.tabId,'upload');
   statusAsset('통합 업로드 3/3 · 제목 전송 중…');
   const titleTransfer=await transferFiles('titles',transferOptions);
   await acknowledgeTimoDialog(titleTransfer.tabId,'upload');
   if(batchPlan?.phone||prefs.useHeaders){const header=await transferFiles('headers',transferOptions);await acknowledgeTimoDialog(header.tabId,'upload');}
   if(batchPlan?.phone||prefs.useOverlays){const overlay=await transferFiles('overlays',transferOptions);await acknowledgeTimoDialog(overlay.tabId,'upload');}
   statusAsset('자료 선택칸 전송 완료 · 신규 배포 '+saved.id+'의 [진행] 및 예상된 확인창을 자동 처리합니다.');
   await mark('start_attempted',{campaignId:saved.id,campaignName});
   const begun=await startExactNewCampaign(saved);
   statusAsset('캠페인 자동 진행 확인 · 신규 배포 ID '+saved.id+
     '\n티모 목록에서 신규 캠페인의 실행 상태를 확인했습니다. 이미지·원고·제목 파일은 각 업로드 입력칸에 전달됐습니다.'+
     '\n서버의 최종 업로드·게시 성공 여부는 별도 확인이 필요합니다.');
   return {campaignId:saved.id,tabId:saved.tabId,campaignName:saved.campaignName,startVerified:begun.verified};
 }catch(e){
   integratedLaunch=false;
   let retained=false;
   if(batchSession?.activeRunTabId){
     try{retained=await retainBatchErrorTab(e.message);}catch(tabError){statusAsset(tabError.message,true);}
   }
   statusAsset('통합 실행 중단 · '+e.message+(retained?' · 오류 확인용 탭을 유지했습니다.':'') ,true);
   e.timoFailure={phase,campaignId:saved?.id||null,campaignName:campaignName||'',retrySafe:phase==='before_save'};
   throw e;
 }finally{
   if(batchSession)batchSession.activeRunTabId=null;
   integratedLaunch=false;
   batchReferenceCache=null;
   transferBusy=false;
   integratedBusy=false;
   $('newAccountKind').disabled=!!batchSession;
   $('runAll').disabled=false;
   syncManualCampaignId(false);
 }
}
$('runAll').addEventListener('click',()=>{if(!batchSession)runIntegratedOnce().catch(()=>{});});

for(const [kind,button] of [['images','uploadImageSet'],['references','uploadReferenceSet'],['titles','uploadTitleSet'],['headers','uploadHeaderSet'],['overlays','uploadOverlaySet']]){
 $(button).addEventListener('click',async()=>{
   if(batchSession||transferBusy||integratedBusy||slotBusy)return;
   transferBusy=true;
   for(const id of ['uploadImageSet','uploadReferenceSet','uploadTitleSet','uploadHeaderSet','uploadOverlaySet'])$(id).disabled=true;
   try{await transferFiles(kind);}
   catch(e){statusAsset(e.message,true);}
   finally{
     transferBusy=false;
     for(const id of ['uploadImageSet','uploadReferenceSet','uploadTitleSet','uploadHeaderSet','uploadOverlaySet'])$(id).disabled=false;
   }
 });
}

function setupFolding(){
 if(new URLSearchParams(location.search).get('embedded')==='1')document.body.classList.add('embedded');
 const sections=[...document.querySelectorAll('section.panel')];
 let saved={};try{saved=JSON.parse(localStorage.getItem('timo-deploy-fold-v1')||'{}')||{};}catch{}
 sections.forEach((section,i)=>{
   const h=section.querySelector(':scope > h2');if(!h)return;
   const button=document.createElement('button');button.type='button';button.className='tm-toggle';
   const change=hidden=>{
     section.classList.toggle('tm-folded',hidden);
     button.textContent=hidden?'펼치기 ＋':'접기 −';
     button.setAttribute('aria-expanded',String(!hidden));
   };
   change(Boolean(saved[i]));
   button.addEventListener('click',()=>{
     const hidden=!section.classList.contains('tm-folded');change(hidden);
     saved[i]=hidden;try{localStorage.setItem('timo-deploy-fold-v1',JSON.stringify(saved));}catch{}
   });h.append(button);
 });
}
// v0.6.5 manual-ID trial. The user confirms the newly saved TiMO campaign ID,
 // and each upload re-checks that the target page shows the latest campaign name.
$('campaignId').value='';
$('campaignId').readOnly=false;
const syncManualCampaignId=(showStatus=true)=>{
 const id=String($('campaignId').value||'').trim();
 const ok=/^[0-9]{3,12}$/.test(id);
 for(const key of ['uploadImageSet','uploadReferenceSet','uploadTitleSet','uploadHeaderSet','uploadOverlaySet'])$(key).disabled=!ok||transferBusy;
 if(!showStatus)return;
 if(ok)statusAsset('배포 ID '+id+' 입력됨. 업로드 직전에 캠페인명을 다시 확인합니다.');
 else statusAsset('티모에서 확인한 신규 배포 ID를 숫자로 입력하세요. ID 확인 전에는 자료를 전송하지 않습니다.');
};
$('campaignId').addEventListener('input',()=>syncManualCampaignId());
syncManualCampaignId();
setupFolding();
let slotBusy=false;
const setupReady=init();
const phoneFoldersReady=initPhoneFolders();

function writeSlotWorkbook(workbook){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('TIMO_GENERATED_TITLE_V1',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('title');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const connection=request.result,tx=connection.transaction('title','readwrite');
   const store=tx.objectStore('title');
   if(workbook)store.put(workbook,'latest');else store.delete('latest');
   tx.oncomplete=()=>{connection.close();resolve();};
   tx.onabort=()=>{connection.close();reject(tx.error);};
  };
 });
}

async function renderSlots(){
 const selected=$('timoSlotSelect').value||'1';
 const slots=await Promise.all(Array.from({length:10},(_,i)=>backupGet('deployment-slot:'+(i+1))));
 $('timoSlotSelect').replaceChildren(...slots.map((slot,i)=>new Option(
   (i+1)+'번 · '+(slot?.name||'빈 슬롯'),String(i+1))));
 $('timoSlotSelect').value=selected;
 $('timoSlotName').value=slots[Number(selected)-1]?.name||'';
}

async function runSlotAction(action){
 if(batchSession||slotBusy||staging||integratedBusy||transferBusy)return;
 slotBusy=true;
 $('timoSlots').querySelectorAll('button,select,input').forEach(node=>node.disabled=true);
 document.querySelector('.layout').inert=true;
 try{
  await setupReady;
  const generator=window.parent.document.getElementById('generator')?.contentWindow;
  if(!generator?.timoCaptureGenerator)throw Error('통합 제목 생성기에서 배포 설정 탭을 열어 주세요.');
  const id=$('timoSlotSelect').value;
  const key='deployment-slot:'+id;
  const slot=await backupGet(key);
  if(action==='save'){
   const name=$('timoSlotName').value.trim()||'배포 구성 '+id;
   if(slot&&!confirm(id+'번 '+slot.name+' 구성을 현재 설정으로 바꿀까요?'))return;
   const generatorState=generator.timoCaptureGenerator();
   const snapshot={name,prefs:{...takeForm(),placeUrls:generatorState.placeUrl},
     keywordGroups:structuredClone(keywordGroups), handles:{...handles}, generator:generatorState};
   if(!await backupPut(key,snapshot))throw Error('저장 공간 또는 폴더 연결 상태를 확인해 주세요.');
   await renderSlots();
   $('timoSlotStatus').textContent=id+'번 '+name+' 저장 완료'+
     (generatorState.generation?.workbook?' · 생성 제목 포함':' · 불러온 뒤 제목 생성 필요');
   return;
  }
  if(!slot)throw Error('선택한 슬롯이 비어 있습니다.');
  if(!confirm(id+'번 '+slot.name+' 구성을 현재 화면에 불러올까요?'))return;
  const generation=slot.generator.generation;
  await writeSlotWorkbook(generation?.workbook||null);
  const connection=await db;
  await new Promise((resolve,reject)=>{
   const tx=connection.transaction('handles','readwrite');
   for(const k of keys)tx.objectStore('handles').put(slot.handles[k]||null,k);
   tx.oncomplete=resolve;
   tx.onabort=()=>reject(tx.error);
  });
  for(const k of keys)await backupPut('handle:'+k,slot.handles[k]||null);
  handles={...slot.handles};
  handleMeta={};
  for(const k of keys)if(handles[k])handleMeta[k]={name:handles[k].name,kind:handles[k].kind};
  localStorage.setItem(HM,JSON.stringify(handleMeta));
  prefs={...slot.prefs,newAccountKind:accountKinds.has(slot.prefs?.newAccountKind)?slot.prefs.newAccountKind:''};
  keywordGroups=normalizeKeywordGroups(slot.keywordGroups);
  activeKeywordGroupId=keywordGroups[0]?.id||'';
  await backupPut('keywordGroups',keywordGroups);
  localStorage.setItem(KGB,JSON.stringify(keywordGroups));
  loadForm();
  generator.timoRestoreGenerator(slot.generator);
  await chrome.storage.local.remove(['timoNewCampaignPendingV1','timoNewCampaignStagedV1','timoCampaignListCandidateV064','timoGeneratedWorkbookMeta']);
  const restoredContext=generation?.context||{keywords:[],regions:[],districts:[],titlesCount:0,uniqueComplexCount:null};
  await chrome.storage.local.set({[K]:prefs,[KG]:keywordGroups,[KGB]:keywordGroups,[HM]:handleMeta,
   timoTitleContext:{...restoredContext,updatedAt:new Date().toISOString()}});
  $('campaignId').value='';
  syncManualCampaignId(false);
  renderKeywordGroups();
  await Promise.all(keys.map(renderHandle));
  await titleSync();
  $('timoSlotStatus').textContent=id+'번 '+slot.name+' 불러오기 완료 · '+(generation?.workbook
    ?generation.titles.length+'개 제목 복원':'제목 생성 필요')+' · 폴더 권한은 아래에서 확인하세요.';
 }catch(error){
  $('timoSlotStatus').textContent='슬롯 처리 실패 · '+error.message;
  statusAsset('슬롯 처리 실패 · '+error.message,true);
 }finally{
  document.querySelector('.layout').inert=false;
  $('timoSlots').querySelectorAll('button,select,input').forEach(node=>node.disabled=false);
  slotBusy=false;
 }
}
$('timoSlotSelect').addEventListener('change',async()=>{
 const id=$('timoSlotSelect').value,slot=await backupGet('deployment-slot:'+id);
 if(!slotBusy&&$('timoSlotSelect').value===id)$('timoSlotName').value=slot?.name||'';
});
$('timoSlotSave').addEventListener('click',()=>runSlotAction('save'));
$('timoSlotLoad').addEventListener('click',()=>runSlotAction('load'));
renderSlots().catch(error=>statusAsset(error.message,true));


// v0.7.37: isolated one-at-a-time batch bridge. Keeps existing manual deploy UI stable.
window.timoBatchBridge={
 async previewBottomTags(job){
   if(!job?.shortName)throw Error('미리보기할 시·군을 선택하세요.');
   const originals=selectedGroupWords();
   const transformed=job.tagPrefixEnabled?regionalizeBottomTagWords(originals,job.shortName,job.knownCities):keywords();
   const generationKeywords=job.tagPrefixEnabled?[...transformed]:keywords();
   return {city:job.shortName,originals,transformed,generationKeywords,enabled:job.tagPrefixEnabled===true};
 },
 async previewReferences(job){
   if(!job?.shortName)throw Error('배포할 시·군을 먼저 선택하세요.');
   if(!handles.references||await permission(handles.references)!=='granted')
     throw Error('참고원고 폴더가 연결되지 않았습니다. 배포 설정에서 [참고원고 폴더 선택/변경]을 사용해 주세요.');
   const source=await files('references');
   const processed=await prepareRegionReferences(source,{...job,bodyEnabled:true});
   return {city:job.shortName,count:processed.files.length,details:processed.summaries};
 },
 async inspectPhone(phone){await phoneFoldersReady;const a=await inspectPhoneAssets(phone);return {phone,headers:a.headers.map(f=>f.name),overlays:a.overlays.map(f=>f.name)};},
 async begin(options={}){
  if(phoneFolderBusy||batchSession||integratedBusy||staging||transferBusy||slotBusy)throw Error('일괄배포가 이미 진행 중입니다.');
  await setupReady;
  const generator=window.parent.document.getElementById('generator')?.contentWindow;
  if(!generator?.timoBatchBuildRegionTemplate||!generator.timoIsRegionMode?.())
    throw Error('제목 생성 탭에서 제목 기준을 지역명으로 선택하고 랜덤·고정 단어를 설정하세요.');
  const originalWorkbook=await readTitleWorkbook().catch(()=>null);
  await phoneFoldersReady;
  const phones=[...new Set(options.phones||[options.phone||''])];
  const phoneSets=new Map();
  for(const phone of phones)if(phone)phoneSets.set(phone,await inspectPhoneAssets(phone));
  const selectedAccount=$('newAccountKind').value;
  const accountKind=options.accountKind??selectedAccount;
  let allowedKinds=null;
  if(options.metro===true){
   const visibleKinds=Array.from(document.querySelectorAll('input[name="metroAccountKind"]:checked'),el=>el.value);
   allowedKinds=new Set(options.accountKinds||[]);
   if(!allowedKinds.size||visibleKinds.length!==allowedKinds.size||visibleKinds.some(k=>!accountKinds.has(k)||!allowedKinds.has(k))||(allowedKinds.has('')&&allowedKinds.size>1))
    throw Error('E_ACCOUNT_KIND_CONFIG · 광역시 발행 종류를 다시 선택하세요.');
  }else if(!accountKinds.has(accountKind)||accountKind!==selectedAccount)throw Error('E_ACCOUNT_KIND_CONFIG · 일괄배포 아이디 종류가 변경되었습니다. 다시 실행하세요.');
  batchSession={accountKind,allowedKinds,originalPrefs:{...takeForm()},originalContext:{...context},originalWorkbook,phones,phoneSets,phoneAssets:null,
    tabId:null,activeRunTabId:null,retainedErrorTabs:[],tabLimitReached:false};
 },
 async one(job,onPrepared,onProgress,resume=null){
  if(!batchSession||batchPlan)throw Error('일괄배포 작업 상태가 올바르지 않습니다.');
  if(batchSession.allowedKinds){
   if(job.metro!==true||!batchSession.allowedKinds.has(job.accountKind))throw Error('E_ACCOUNT_KIND_CONFIG · 승인하지 않은 광역시 발행 종류');
   batchSession.accountKind=job.accountKind;
  }
  const phone=job.phone||'';
  if(!batchSession.phones.includes(phone))throw Error('E_PHONE_MISMATCH · 승인하지 않은 이미지 번호');
  batchSession.phoneAssets=phone?batchSession.phoneSets.get(phone):null;
  if(phone&&batchSession.phoneAssets?.phone!==phone)throw Error('E_PHONE_MISMATCH · 작업 번호와 이미지 세트가 다릅니다.');
  if(batchSession.tabLimitReached)throw Error('E_BATCH_TAB_LIMIT · 오류 확인용 브라우저 탭을 정리하지 못해 추가 배포를 중단했습니다. 남아 있는 티모 탭을 확인한 뒤 다시 실행하세요.');
  if(!/^[가-힣]{2,12}$/.test(job.shortName)||!/^[가-힣]{2,20}$/.test(job.formalName))throw Error('지역명 형식 오류');
  const url=new URL(job.placeUrl);
  if(!url.hostname.endsWith('.naver.com'))throw Error('네이버 플레이스 주소가 아닙니다.');
  const generator=window.parent.document.getElementById('generator')?.contentWindow;
  const generated=generator.timoBatchBuildRegionTemplate({shortName:job.shortName,count:job.titleCount});
  if(!generated.titleCount)throw Error('제목이 생성되지 않았습니다.');
  const newContext={titleBasis:'region',keywords:generated.keywords,regions:[job.formalName===job.provinceFull?job.provinceFull:job.provinceFull+' '+job.formalName],
    districts:[job.formalName],titlesCount:generated.titleCount,uniqueComplexCount:null,updatedAt:new Date().toISOString()};
  const workbook={blob:generated.blob,titleCount:generated.titleCount,uniqueComplexCount:null,
    regions:newContext.regions,createdAt:new Date().toISOString()};
  if(typeof onPrepared==='function')await onPrepared({filename:job.provinceShort+'_'+job.shortName+(job.phone?'_'+job.phone.slice(-4):'')+(job.metro?'_'+(job.accountKind||'기본'):'')+'.xlsx',generated,workbook});
  await writeSlotWorkbook(workbook);
  context=newContext;
  prefs={...prefs,placeUrls:job.placeUrl,dailyLimit:String(job.dailyLimit),postLimit:String(job.postLimit),districts:job.formalName};
  for(const field of ['placeUrls','dailyLimit','postLimit','districts'])if($(field))$(field).value=prefs[field];
  await chrome.storage.local.set({[K]:prefs,timoTitleContext:newContext});
  batchPlan=job;
  try{
    const result=await runIntegratedOnce(onProgress,resume);
    return {...result,filename:job.shortName+(job.phone?'_'+job.phone.slice(-4):'')+(job.metro?'_'+(job.accountKind||'기본'):'')+'.xlsx',generated,job};
  }finally{
    batchPlan=null;
  }
 },
 async end(){
  if(!batchSession)return;
  const saved=batchSession;batchSession=null;batchPlan=null;
  if(saved.tabId&&!saved.retainedErrorTabs?.some(item=>item.tabId===saved.tabId))
    await chrome.tabs.remove(saved.tabId).catch(()=>{});
  const retainedCount=(saved.retainedErrorTabs||[]).length;
  statusAsset(retainedCount
    ?'일괄배포 탭 정리 완료 · 정상 작업 탭 종료 · 오류 확인용 탭 '+retainedCount+'개 유지'
    :'일괄배포 탭 정리 완료 · 재사용한 정상 작업 탭을 자동 종료했습니다.');
  prefs=saved.originalPrefs;context=saved.originalContext;
  await writeSlotWorkbook(saved.originalWorkbook);
  loadForm();
  await chrome.storage.local.set({[K]:prefs,timoTitleContext:context});
  renderLimitSummary();updateWords();
 },
 isBusy(){return !!(batchPlan||integratedBusy||staging||transferBusy);}
};

})();
