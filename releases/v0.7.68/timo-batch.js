'use strict';
// TIMO 0.7.68 - verified population import, city/county batch campaign queue.
// Runs only on the visible extension setup page. It creates and starts
// only the exact newly-identified TiMO campaign, never unrelated rows.
(()=>{
const $=id=>document.getElementById(id);
if(!$('timoBatchPanel'))return;
const KEY='timoRegionBatchHistoryV1',POPKEY='timoPopulationImportV1',BODYKEY='timoRegionBodyConfigV1',MIXKEY='timoMixedBatchConfigV1',SETKEY='timoBatchSettingsV1',POP_PARSER_VERSION=3;
const OFFICE_URLS={
 '본사':'https://m.place.naver.com/place/1092585417/home',
 '전북지사':'https://m.place.naver.com/place/1733954252/home',
 '전남지사':'https://m.place.naver.com/place/1703575111/home',
 '경남지사':'https://m.place.naver.com/place/1143478244/home',
 '경기지사':'https://m.place.naver.com/place/1277280295/home',
 '경북지사':'https://m.place.naver.com/place/1558745244/home',
 '강원지사':'https://m.place.naver.com/place/1404048366/home',
 '서울지사':'https://m.place.naver.com/place/1466463154/home',
 '충청지사':'https://m.place.naver.com/place/1783339221/home'
};
const PROVINCES={
 '서울':'서울특별시','부산':'부산광역시','대구':'대구광역시','인천':'인천광역시',
 '광주':'광주광역시','대전':'대전광역시','울산':'울산광역시','세종':'세종특별자치시',
 '경기':'경기도','강원':'강원특별자치도','충북':'충청북도','충남':'충청남도',
 '전북':'전북특별자치도','전남':'전라남도','경북':'경상북도','경남':'경상남도','제주':'제주특별자치도'
};
const PROVINCE_ALIASES={
 '강원도':'강원','강원특별자치도':'강원','전라북도':'전북','전북특별자치도':'전북',
 '제주도':'제주','제주특별자치도':'제주','충청남도':'충남','충청북도':'충북',
 '전라남도':'전남','전남광주통합특별시':'전남','광주전남통합특별시':'전남',
 '광주전남특별시':'전남','경상북도':'경북','경상남도':'경남','경기도':'경기',
 ...Object.fromEntries(Object.entries(PROVINCES).map(([k,v])=>[v,k]))
};
const DEFAULT_OFFICE={경북:'경북지사',경남:'경남지사',전북:'전북지사',전남:'전남지사',경기:'경기지사',강원:'강원지사',서울:'서울지사',충북:'충청지사',충남:'충청지사'};
const GYEONGBUK_202610=[
 ['포항시',486739],['구미시',402774],['경산시',262570],['경주시',242191],
 ['안동시',151224],['김천시',132149],['칠곡군',103225],['영주시',95991],
 ['영천시',93168],['상주시',88664]
].map(([formalName,population])=>({province:'경북',formalName,population}));
const aliases={}; for(const [key,full] of Object.entries(PROVINCES)){aliases[key]=key;aliases[full]=key;}
Object.assign(aliases,PROVINCE_ALIASES);
const normalizeProvince=s=>aliases[String(s||'').trim().replace(/\s+/g,'')]||'';
const stripSuffix=s=>String(s||'').trim().replace(/(?:특별자치시|특별시|광역시|시|군)$/,'');
const metroStatus=(message,error=false)=>{const el=$('metroStatus');el.className='status'+(error?' err':'');el.textContent=message;};
const status=(message,error=false)=>{const el=$('batchStatus');el.className='status'+(error?' err':'');el.textContent=message;if(metroRun||document.body.classList.contains('metro-view'))metroStatus(message,error);};
const popStatus=message=>$('batchPopulationStatus').textContent=message;
const integer=(id,min,max)=>{const s=String($(id).value).trim(),n=Number(s);if(!/^\d+$/.test(s)||!Number.isSafeInteger(n)||n<min||n>max)throw Error(id+' : '+min+'~'+max+' 정수를 입력하세요.');return n;};
const isMetro=k=>['서울','부산','대구','인천','광주','대전','울산','세종'].includes(k);
let imported=null,folder=null,busy=false,stopRequested=false,selected=new Set();
let mixedSelected=new Set(),mixedMappings={};
let singleSelections={},singleOffices={};
let metroReady=false,metroRun=false,metroSelected=new Set(),metroPhones=new Set(),metroKinds=new Set();
const METRO_KEY='timoMetroBatchConfigV1',METRO_REGIONS=Object.keys(PROVINCES).filter(isMetro),METRO_KINDS=['생성1년','첫글1년','1년미만','실명',''];
// User-confirmed metropolitan branch routing.
const METRO_OFFICES={서울:'서울지사',부산:'경남지사',대구:'경북지사',인천:'경기지사',광주:'전남지사',대전:'충청지사',울산:'경남지사',세종:'충청지사'};
const kindLabel=k=>k||'티모 기본';
const persistBatchPrefs=()=>{
 const data={
  minPopulation:$('batchMinPop').value,
  titleCount:$('batchTitleCount').value,
  dailyLimit:$('batchDailyLimit').value,
  totalLimit:$('batchTotalLimit').value,
  singleProvince:$('batchProvince').value,
  singleSelections,singleOffices
 };
 return chrome.storage.local.set({[SETKEY]:data})
  .catch(e=>status('배포 수량·인구 설정 저장 실패: '+e.message,true));
};
const restoreNumeric=(key,value,min,max)=>{
 const n=Number(value);
 if(typeof value==='string'&&/^\d+$/.test(value)&&Number.isSafeInteger(n)&&n>=min&&n<=max)$(key).value=String(n);
};

const cityKey=(province,formalName)=>province+'|'+formalName;
const baseHistoryKey=j=>cityKey(j.provinceShort,j.formalName)+(j.phone?'|'+j.phone:'');
const jobHistoryKey=j=>baseHistoryKey(j)+(j.metro?'|계정:'+kindLabel(j.accountKind):'');
function jobHistoryInfo(saved,j){
 const base=baseHistoryKey(j),exact=jobHistoryKey(j),legacy=saved[base];
 if(j.metro){
  if(saved[exact])return {key:exact,record:saved[exact]};
  // Prior versions did not identify account type. Preserve their duplicate guard
  // for every kind until explicitly republished or safely retried.
  if(legacy&&(legacy.accountKind==null||legacy.accountKind===''||legacy.accountKind===j.accountKind))
   return {key:base,record:legacy,unknown:!legacy.accountKind};
  // TiMO's default may be one of the explicit kinds. Do not assume it is distinct.
  const related=Object.entries(saved).filter(([k,v])=>k.startsWith(base+'|계정:')&&['prepared','running','review'].includes(v?.status)&&(!j.accountKind||!v.accountKind));
  const ambiguous=related.find(([,v])=>['running','review'].includes(v.status))||related[0];
  if(ambiguous)return {key:ambiguous[0],record:{...ambiguous[1],managedMetro:true}};
  return {key:exact,record:null};
 }
 if(legacy)return {key:base,record:legacy};
 // The ordinary batch must not silently re-create an existing metro campaign.
 const matches=Object.entries(saved).filter(([k,v])=>k.startsWith(base+'|계정:')&&['prepared','running','review'].includes(v?.status));
 const found=matches.find(([,v])=>['running','review'].includes(v.status))||matches[0];
 if(found)return {key:found[0],record:{...found[1],managedMetro:true}};
 return {key:base,record:null};
}
const jobRecord=(saved,j)=>jobHistoryInfo(saved,j).record;
const batchPhone=()=>{const v=$('batchPhone').value;if(!['','1668-3101','1668-2886','1668-3291','handoff'].includes(v))throw Error('전화번호 선택 오류');return v;};

const HANDOFF_PHONES=['1668-3101','1668-2886','1668-3291'];
let handoffSelections=new Map(HANDOFF_PHONES.map(p=>[p,new Set()]));
let handoffCandidates=new Map(HANDOFF_PHONES.map(p=>[p,new Set()]));
let handoffSource='',handoffDashboard=null;
const HANDOFF_KEY='timoHandoffConfigV1';
let handoffReady=false;
let handoffExcluded=new Map(HANDOFF_PHONES.map(p=>[p,new Set()]));
const autoMode=()=>$('batchPhone').value==='handoff';
function handoffCatalog(){
 if(!imported?.entries)throw Error('전국 인구 CSV를 먼저 불러오세요.');
 return imported.entries;
}
function lookupHandoffRegion(raw,rows){
 const t=String(raw||'').trim().replace(/\s*\/\s*/g,'/').replace(/\s+/g,' ');
 const tokens=t.split(/[\/| ]+/).filter(Boolean);
 let prov='',name=t;
 if(tokens.length===2){prov=normalizeProvince(tokens[0]);name=tokens[1];if(!prov)throw Error('알 수 없는 시도: '+tokens[0]);}
 else if(tokens.length!==1)throw Error('지역 형식 확인: '+t);
 // Standalone metropolitan names resolve only to their respective metropolitan unit.
 if(!prov&&isMetro(normalizeProvince(name)))prov=normalizeProvince(name);
 const matches=rows.filter(r=>(!prov||r.province===prov)&&(r.formalName===name||stripSuffix(r.formalName)===name));
 if(matches.length!==1)throw Error('지역 미일치 또는 동명이인: '+t+' (시도/지역 형식 사용)');
 return cityKey(matches[0].province,matches[0].formalName);
}
function parseHandoffDashboard(data,rows,criterion,includeReview=false){
 if(data?.schema!=='nrm-dashboard-v1'||!Array.isArray(data.rows)||!Number.isFinite(Date.parse(data.generated_at)))throw Error('지원하지 않는 노출 분석 JSON입니다.');
 if(!['all','샷시','그린리모델링','샷시교체'].includes(criterion))throw Error('검색어 기준 오류');
 const result=new Map(HANDOFF_PHONES.map(p=>[p,new Set()]));
 const seen=new Set(),unmatched=[];
 const keywords=criterion==='all'?['샷시','그린리모델링','샷시교체']:[criterion];
 for(const r of data.rows){
  if(!HANDOFF_PHONES.includes(r.phone))continue;
  let key;try{key=lookupHandoffRegion(r.region,rows);}catch(e){unmatched.push(String(r.region));continue;}
  const id=r.phone+'|'+key;if(seen.has(id))throw Error('분석 파일에 중복 지역·번호가 있습니다: '+r.region);
  seen.add(id);
  if(keywords.every(k=>{const x=r.keywords?.[k];return (x?.state==='미노출 후보'||(includeReview&&x?.state==='재확인'))&&x.count===0&&Number.isFinite(Date.parse(x.time));}))result.get(r.phone).add(key);
 }
 if(unmatched.length)throw Error('전국 CSV와 일치하지 않는 분석 지역: '+[...new Set(unmatched)].join(', '));
 return result;
}
function parseReviewedList(value,rows){
 const result=new Set();
 for(const line of String(value||'').split(/\r?\n/)){
  let t=line.trim();if(!t)continue;
  const prefix=t.match(/^([가-힣]+)[\s:\t]+(.+)$/);
  let prov=prefix?normalizeProvince(prefix[1]):'';
  if(prov&&prefix&&!isMetro(prov)){
   for(const name of prefix[2].split(/[,，·]+/).map(s=>s.trim()).filter(Boolean))result.add(lookupHandoffRegion(prov+'/'+name,rows));
  }else if(prefix&&prefix[1]==='광역시'){
   for(const name of prefix[2].split(/[,，·]+/).map(s=>s.trim()).filter(Boolean))result.add(lookupHandoffRegion(name,rows));
  }else{
   for(const name of t.split(/[,，·]+/).map(s=>s.trim()).filter(Boolean))result.add(lookupHandoffRegion(name,rows));
  }
 }
 return result;
}
function handoffUnion(){return new Set([...handoffSelections.values()].flatMap(s=>[...s]));}
function renderHandoff(){
 const panel=$('handoffPanel');panel.hidden=!autoMode();if(!autoMode())return;
 const root=$('handoffChecks');root.replaceChildren();
 const rows=imported?.entries||[];
 for(const phone of HANDOFF_PHONES){
  const set=handoffSelections.get(phone),section=document.createElement('details');section.open=true;
  const title=document.createElement('summary');title.textContent=phone+' · '+set.size+'곳 선택';section.append(title);
  const candidates=handoffCandidates.get(phone)||new Set();
  const toggle=document.createElement('button');toggle.type='button';toggle.disabled=busy;toggle.textContent=set.size?'이 번호 전체 해제':'이 번호 모두 체크';
  toggle.onclick=()=>{if(busy)return;if(set.size){for(const k of candidates)handoffExcluded.get(phone).add(k);set.clear();}else for(const k of candidates){set.add(k);handoffExcluded.get(phone).delete(k);}render();persistHandoff();};section.append(toggle);
  for(const row of rows.filter(r=>candidates.has(cityKey(r.province,r.formalName)))){
   const key=cityKey(row.province,row.formalName),label=document.createElement('label'),cb=document.createElement('input');cb.type='checkbox';cb.checked=set.has(key);cb.disabled=busy;label.style.cssText='display:inline-flex;gap:4px;margin:4px 9px 4px 0';
   cb.onchange=()=>{if(busy)return;if(cb.checked){set.add(key);handoffExcluded.get(phone).delete(key);}else{set.delete(key);handoffExcluded.get(phone).add(key);}render();persistHandoff();};
   const needsReview=handoffDashboard&&isHandoffReview(phone,key);
   label.append(cb,document.createTextNode(row.province+' '+stripSuffix(row.formalName)+(needsReview?' [재확인]':'')));section.append(label);
  }
  root.append(section);
 }
 const total=HANDOFF_PHONES.reduce((n,p)=>n+handoffSelections.get(p).size,0);
 $('handoffSummary').textContent=(handoffSource||'아직 대상 목록 없음')+'\n'+HANDOFF_PHONES.map(p=>p+' '+handoffSelections.get(p).size+'곳').join(' / ')+'\n총 '+total+'개 지역·번호 조합 · 하루 '+$('handoffDaily').value+'건/캠페인 · 전체 '+$('handoffTotal').value+'건/캠페인';
}
function compactDashboard(d){
 if(!d)return null;
 return {schema:d.schema,generated_at:d.generated_at,rows:d.rows.map(r=>({phone:r.phone,region:r.region,keywords:Object.fromEntries(['샷시','그린리모델링','샷시교체'].map(k=>{const x=r.keywords?.[k];return [k,x?{state:x.state,count:x.count,time:x.time}:null];}))}))};
}
function persistHandoff(){
 if(!handoffReady)return Promise.resolve();
 const pack=m=>Object.fromEntries(HANDOFF_PHONES.map(p=>[p,[...(m.get(p)||[])]]));
 const data={version:1,phone:$('batchPhone').value,criterion:$('handoffCriterion').value,includeReview:$('handoffIncludeReview').checked,daily:$('handoffDaily').value,total:$('handoffTotal').value,source:handoffSource,dashboard:handoffDashboard,candidates:pack(handoffCandidates),selected:pack(handoffSelections),excluded:pack(handoffExcluded)};
 return chrome.storage.local.set({[HANDOFF_KEY]:data}).catch(e=>status('미노출 설정 저장 실패: '+e.message,true));
}
function isHandoffReview(phone,key){
 const row=handoffDashboard?.rows.find(r=>{if(r.phone!==phone)return false;try{return lookupHandoffRegion(r.region,imported?.entries||[])===key;}catch{return false;}});
 const c=$('handoffCriterion').value,ks=c==='all'?['샷시','그린리모델링','샷시교체']:[c];
 return ks.some(k=>row?.keywords?.[k]?.state==='재확인');
}
function applyHandoff(map,source,keepExclusions=false){
 if(!keepExclusions)handoffExcluded=new Map(HANDOFF_PHONES.map(p=>[p,new Set()]));
 handoffCandidates=new Map([...map].map(([p,s])=>[p,new Set(s)]));
 handoffSelections=new Map([...map].map(([p,s])=>[p,new Set([...s].filter(k=>!handoffExcluded.get(p).has(k)))]));
 handoffSource=source;$('batchPhone').value='handoff';$('batchMode').value='mixed';render();persistHandoff();
}
function updateHandoffCriteria(){
 if(busy||!handoffDashboard){persistHandoff();return;}
 try{
  const m=parseHandoffDashboard(handoffDashboard,handoffCatalog(),$('handoffCriterion').value,$('handoffIncludeReview').checked);
  applyHandoff(m,'분석 파일 '+handoffDashboard.generated_at+' · '+$('handoffCriterion').selectedOptions[0].textContent+($('handoffIncludeReview').checked?' · 재확인(0개) 포함':' · 재확인 제외'),true);
 }catch(e){status(e.message,true);}
}
function restoreHandoff(data){
 if(!data||data.version!==1)return;
 if(['','1668-3101','1668-2886','1668-3291','handoff'].includes(data.phone))$('batchPhone').value=data.phone;
 if(['all','샷시','그린리모델링','샷시교체'].includes(data.criterion))$('handoffCriterion').value=data.criterion;
 $('handoffIncludeReview').checked=data.includeReview===true;
 restoreNumeric('handoffDaily',data.daily,1,100000);restoreNumeric('handoffTotal',data.total,1,100000);
 const keys=new Set((imported?.entries||[]).map(r=>cityKey(r.province,r.formalName)));
 const unpack=x=>new Map(HANDOFF_PHONES.map(p=>[p,new Set((Array.isArray(x?.[p])?x[p]:[]).filter(k=>keys.has(k)))]));
 handoffSource=String(data.source||'');handoffDashboard=data.dashboard||null;
 handoffCandidates=unpack(data.candidates);handoffSelections=unpack(data.selected);handoffExcluded=unpack(data.excluded);
 for(const p of HANDOFF_PHONES)handoffSelections.set(p,new Set([...handoffSelections.get(p)].filter(k=>handoffCandidates.get(p).has(k))));
 if(handoffDashboard&&imported?.entries){
  try{
   handoffCandidates=parseHandoffDashboard(handoffDashboard,handoffCatalog(),$('handoffCriterion').value,$('handoffIncludeReview').checked);
   for(const p of HANDOFF_PHONES)handoffSelections.set(p,new Set([...handoffSelections.get(p)].filter(k=>handoffCandidates.get(p).has(k))));
  }catch(e){handoffDashboard=null;handoffCandidates=new Map(HANDOFF_PHONES.map(p=>[p,new Set()]));handoffSelections=new Map(HANDOFF_PHONES.map(p=>[p,new Set()]));handoffSource='저장 분석 자료 확인 실패 · 파일 다시 불러오기 필요';}
 }
}
async function inspectJobImages(jobs){
 const phones=[...new Set(jobs.map(j=>j.phone||''))],assets=[];
 for(const phone of phones)if(phone)assets.push(await window.timoBatchBridge.inspectPhone(phone));
 return {phones,summary:assets.map(x=>x.phone+' · 헤더 '+x.headers.length+'장 / 오버레이 '+x.overlays.length+'장\n헤더: '+x.headers.join(', ')+'\n오버레이: '+x.overlays.join(', ')).join('\n\n')};
}

// Exact national snapshot independently summed from all 3,621 rows of the user's 2026-10-31 CSV.
// Used only to restore a matching historical filename when its original source text was not saved.
const OCT2026_FILENAME='행정안전부_지역별(행정동) 성별 주민등록 인구증감_20261031.csv';
const OCT2026_DATA="서울:서울특별시=9274392\n전남:강진군=31623,고흥군=59008,곡성군=27736,광양시=156179,구례군=24684,나주시=116645,담양군=43694,목포시=198544,무안군=95458,보성군=38258,순천시=273090,신안군=42337,여수시=259317,영광군=53381,영암군=49908,완도군=43949,장성군=43850,장흥군=33843,진도군=27751,함평군=29910,해남군=61746,화순군=59743\n광주:광주광역시=1382316\n부산:부산광역시=3226446\n대구:대구광역시=2345185\n인천:인천광역시=3070203\n대전:대전광역시=1443171\n울산:울산광역시=1085888\n세종:세종특별자치시=390618\n경기:가평군=61893,고양시=1055960,과천시=81187,광명시=303602,광주시=401778,구리시=188123,군포시=248760,김포시=483646,남양주시=727195,동두천시=86031,부천시=753528,성남시=898243,수원시=1186417,시흥시=515859,안산시=608330,안성시=199484,안양시=562168,양주시=299122,양평군=127100,여주시=113147,연천군=43242,오산시=256088,용인시=1089320,의왕시=167505,의정부시=462238,이천시=227315,파주시=537635,평택시=626294,포천시=140231,하남시=327157,화성시=1002137\n충북:괴산군=36959,단양군=26458,보은군=31594,영동군=43043,옥천군=50812,음성군=96297,제천시=127751,증평군=36780,진천군=85608,청주시=861711,충주시=205369\n충남:계룡시=45964,공주시=99311,금산군=48680,논산시=105552,당진시=172355,보령시=90841,부여군=57338,서산시=170519,서천군=46453,아산시=367605,예산군=77888,천안시=666998,청양군=29968,태안군=58774,홍성군=102032\n경북:경산시=262570,경주시=242191,고령군=29321,구미시=402774,김천시=132149,문경시=64591,봉화군=27986,상주시=88664,성주군=40178,안동시=151224,영덕군=32473,영양군=15955,영주시=95991,영천시=93168,예천군=53178,울릉군=8694,울진군=46402,의성군=47782,청도군=39960,청송군=24679,칠곡군=103225,포항시=486739\n경남:거제시=228483,거창군=58606,고성군=46647,김해시=533276,남해군=40978,밀양시=98077,사천시=107897,산청군=32621,양산시=360868,의령군=24506,진주시=333565,창녕군=53982,창원시=984406,통영시=115737,하동군=39517,함안군=56433,함양군=34993,합천군=38612\n제주:서귀포시=178151,제주시=483966\n강원:강릉시=205442,고성군=27230,동해시=85385,삼척시=60031,속초시=78755,양구군=20335,양양군=27328,영월군=35505,원주시=365909,인제군=30672,정선군=35143,철원군=39574,춘천시=284762,태백시=36605,평창군=39822,홍천군=65714,화천군=23098,횡성군=45380\n전북:고창군=49988,군산시=255579,김제시=81350,남원시=73294,무주군=23522,부안군=46913,순창군=27685,완주군=100766,익산시=266358,임실군=25369,장수군=21182,전주시=617648,정읍시=100379,진안군=25076";
function repairOldPopulationCache(cache){
 if(!cache||cache.parserVersion===POP_PARSER_VERSION||!Array.isArray(cache.entries))return null;
 if(String(cache.filename||'').normalize('NFC')!==OCT2026_FILENAME)return null;
 const entries=OCT2026_DATA.split('\n').flatMap(line=>{const [province,values]=line.split(':');return values.split(',').map(item=>{const [formalName,n]=item.split('=');return {province,formalName,population:Number(n)};});});
 return {...cache,entries,parserVersion:POP_PARSER_VERSION,nationalCacheRepair:'20261031-source-verified',reparsedAt:new Date().toISOString()};
}
const mixedMode=()=>$('batchMode')?.value==='mixed';
const mixedEligibleRows=()=>{
 if(!imported?.entries)return [];
 const min=integer('batchMinPop',1,99999999);
 return allRows().filter(row=>row.population>=min)
   .sort((a,b)=>Object.keys(PROVINCES).indexOf(a.province)-Object.keys(PROVINCES).indexOf(b.province)||b.population-a.population||a.formalName.localeCompare(b.formalName,'ko'));
};
const mixedOfficeChoice=prov=>mixedMappings[prov]?.office||DEFAULT_OFFICE[prov]||'';
const mixedURLChoice=prov=>mixedMappings[prov]?.url||'';
const validPlaceURL=url=>{
 try{
  const u=new URL(String(url||'').trim());
  return u.protocol==='https:'&&['place.naver.com','m.place.naver.com'].includes(u.hostname)
    &&/^\/place\/\d{5,}(?:\/|$)/.test(u.pathname);
 }catch{return false;}
};
async function saveMixedConfig(){
 await chrome.storage.local.set({[MIXKEY]:{
  mode:$('batchMode').value,province:$('batchMixedProvince').value,
  selected:[...mixedSelected],mappings:mixedMappings
 }});
}
const persistMixed=()=>saveMixedConfig().catch(e=>status('혼합 배포 설정 저장 실패: '+e.message,true));
function resolveMixedOffice(prov){
 const office=mixedOfficeChoice(prov);
 if(OFFICE_URLS[office])return {office,placeUrl:OFFICE_URLS[office]};
 if(office==='__custom__'){
  const placeUrl=mixedURLChoice(prov).trim();
  if(!validPlaceURL(placeUrl))throw Error(PROVINCES[prov]+'의 직접 입력 플레이스 URL을 확인하세요. https://m.place.naver.com/place/숫자/home 형식이어야 합니다.');
  return {office:'직접 입력',placeUrl};
 }
 throw Error(PROVINCES[prov]+'의 네이버 플레이스 지사를 지정하세요. 본사·기존 지사 또는 직접 URL을 선택할 수 있습니다.');
}
function renderMixed(){
 const auto=autoMode(),chosen=auto?handoffUnion():mixedSelected;
 const eligible=auto?(imported?.entries||[]):mixedEligibleRows();
 for(const id of ['batchMixedSelectAll','batchMixedClearVisible','batchMixedClearAll'])$(id).disabled=busy||auto;
 // Keep past selections in storage even if this population threshold or CSV
 // temporarily hides a municipality. Only display eligible matches.
 const prov=$('batchMixedProvince').value,visible=eligible.filter(x=>x.province===prov);
 const list=$('batchMixedCityList');list.replaceChildren();
 for(const row of visible){
  const key=cityKey(row.province,row.formalName);
  const label=document.createElement('label');
  label.style.cssText='display:flex;gap:7px;align-items:center;padding:7px 9px;background:#f4f7fc;border:1px solid #d6e0ef;border-radius:7px;font-size:12px';
  const check=document.createElement('input');check.type='checkbox';check.checked=chosen.has(key);check.disabled=busy||auto;
  check.addEventListener('change',()=>{
   if(check.checked)mixedSelected.add(key);else mixedSelected.delete(key);
   renderMixed();persistMixed();
  });
  label.append(check,document.createTextNode(stripSuffix(row.formalName)+' · '+row.population.toLocaleString('ko-KR')+'명'));
  list.append(label);
 }
 const picked=eligible.filter(row=>chosen.has(cityKey(row.province,row.formalName)));
 $('batchMixedSelectionSummary').textContent=imported?.entries
   ?'혼합 선택 '+picked.length+'곳 / 현재 '+PROVINCES[prov]+' 인구 기준 충족 '+visible.length+'곳\n'+(picked.map(r=>r.province+' '+stripSuffix(r.formalName)).join(' · ')||'선택된 지역 없음')
   :'전국 혼합 배포는 먼저 전국 주민등록인구 CSV를 불러와야 합니다. 현재 경북 기본 10곳만 내장돼 있습니다.';
 const provinces=[...new Set(picked.map(r=>r.province))];
 const mappings=$('batchMixedMappings');mappings.replaceChildren();
 for(const province of provinces){
  const row=document.createElement('div');row.style.cssText='padding:10px;border:1px solid #d6e0ef;border-radius:9px';
  const label=document.createElement('label');label.textContent=PROVINCES[province]+' · 네이버 플레이스 매칭';
  const choice=document.createElement('select');choice.style.cssText='width:100%;padding:8px';
  const options=[['','지사 선택 필요'],...Object.keys(OFFICE_URLS).map(name=>[name,name]),['__custom__','플레이스 URL 직접 입력']];
  choice.replaceChildren(...options.map(([value,name])=>new Option(name,value)));
  choice.value=mixedOfficeChoice(province);
  const address=document.createElement('input');address.type='url';
  address.placeholder='https://m.place.naver.com/place/123456789/home';
  address.value=mixedURLChoice(province);address.style.cssText='width:100%;margin-top:7px';
  address.style.display=choice.value==='__custom__'?'':'none';
  const hint=document.createElement('div');hint.className='small';hint.style.marginTop='6px';
  const refreshHint=()=>{
   const office=choice.value;
   hint.textContent=OFFICE_URLS[office]?'연결 주소: '+OFFICE_URLS[office]:
     office==='__custom__'?'직접 입력할 네이버 플레이스 주소를 지정하세요.':'이 지역은 자동 매칭되지 않습니다. 반드시 지사를 선택하세요.';
   hint.style.color=!office?'#9b3c22':'#547299';
  };
  refreshHint();
  choice.addEventListener('change',()=>{
   mixedMappings[province]={office:choice.value,url:address.value.trim()};
   address.style.display=choice.value==='__custom__'?'':'none';
   refreshHint();persistMixed();
  });
  address.addEventListener('change',()=>{
   mixedMappings[province]={office:choice.value,url:address.value.trim()};
   persistMixed();
  });
  row.append(label,choice,address,hint);mappings.append(row);
 }
 $('batchStart').disabled=busy||!picked.length;
 updatePreviewCity(picked);
}


function parseCSV(text){
 const out=[],row=[];let field='',quoted=false;
 // Supports comma-separated CSV with quoted fields, embedded commas and newlines.
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){
   if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;
  }else if(c===','&&!quoted){row.push(field.trim());field='';}
  else if((c==='\n'||c==='\r')&&!quoted){
   if(c==='\r'&&text[i+1]==='\n')i++;
   row.push(field.trim());field='';if(row.some(Boolean))out.push(row.splice(0));else row.length=0;
  }else field+=c;
 }
 row.push(field.trim());if(row.some(Boolean))out.push(row);
 return out;
}
function parsePopulation(text){
 const records=parseCSV(text.replace(/^\uFEFF/,''));
 const hi=records.findIndex(r=>r.some(c=>/행정기관|행정구역|시도명|시군구명/.test(c))&&r.some(c=>/인구/.test(c)));
 if(hi<0)throw Error('행정기관/시도명과 인구 열이 있는 CSV를 선택해 주세요.');
 const headers=records[hi].map(v=>String(v||'').replace(/\s+/g,''));
 const at=names=>names.map(n=>headers.findIndex(h=>h.includes(n))).find(i=>i>=0)??-1;
 const pc=at(['시도명']),cc=at(['시군구명']),dc=at(['읍면동명']),codeCol=at(['행정기관코드','행정구역코드']);
 const ac=headers.findIndex(h=>/행정기관|행정구역/.test(h)&&!h.includes('코드'));
 let nc=at(['전체당월인구수','총인구수','인구수']);
 if(nc<0)nc=headers.findIndex(h=>h.endsWith('총인구'));
 if(nc<0)throw Error('인구수 열을 찾을 수 없습니다.');
 const dateCol=at(['기준연월']);const periods=new Set();
 const cities=new Map();
 const clean=x=>String(x??'').trim().replace(/\s+/g,' ');
 const isTotal=x=>!x||/^(?:합계|소계|전체|계|총계)$/.test(x);
 const districtNode=()=>({total:null,leaves:new Map()});
 const setTotal=(node,n)=>{node.total=node.total===null?n:Math.max(node.total,n);};
 const setLeaf=(node,k,n)=>node.leaves.set(k,Math.max(node.leaves.get(k)??0,n));
 const sumNode=node=>node.total!==null?node.total:[...node.leaves.values()].reduce((a,b)=>a+b,0);
 for(const row of records.slice(hi+1)){
  const raw=String(row[nc]??'').replace(/[,\s명]/g,'');
  if(!/^\d+$/.test(raw))continue;
  const pop=Number(raw);if(!Number.isSafeInteger(pop))continue;
  const label=ac>=0?clean(row[ac]).replace(/\s*\(\d+\)\s*$/,'').replace(/^\d+\s*[- ]\s*/,''):'';
  const tokens=label.split(/\s+/).filter(Boolean);
  const source=clean(pc>=0?row[pc]:tokens[0]).replace(/\s/g,'');
  let prov=normalizeProvince(source);if(!prov)continue;
  let city=cc>=0?clean(row[cc]):(tokens[1]||'');
  let dong=dc>=0?clean(row[dc]):'';
  let district='';
  const combined=/^(?:전남광주|광주전남)(?:통합)?특별시$/.test(source);
  if(combined&&/^(?:광산|북|서|남|동)구$/.test(city))prov='광주';
  if(isMetro(prov)){
   if(cc<0&&dc<0&&city&&!/구$|군$/.test(city)){dong=tokens.slice(1).join(' ');city='';}
   if(city===PROVINCES[prov]||isTotal(city))city='';
   district=city;
   if(dc<0&&!dong)dong=tokens.slice(district?2:1).join(' ');
   city=PROVINCES[prov];
  }else{
   if(isTotal(city))continue;
   const match=city.match(/^([가-힣]{1,15}(?:시|군))(?:\s+([가-힣]+구))?$/)||city.match(/^([가-힣]{1,15}?시)([가-힣]+구)$/);
   if(!match)continue;
   city=match[1];district=match[2]||'';
   if(cc<0&&tokens[2]&&/^[가-힣]+구$/.test(tokens[2]))district=tokens[2];
   if(dc<0)dong=tokens.slice(district?3:2).join(' ');
  }
  if(dateCol>=0&&clean(row[dateCol]))periods.add(clean(row[dateCol]));
  const key=cityKey(prov,city);
  if(!cities.has(key))cities.set(key,{province:prov,formalName:city,total:null,direct:districtNode(),districts:new Map()});
  const entry=cities.get(key);
  if(isTotal(dong)&&!district){setTotal(entry,pop);continue;}
  let node=entry.direct;
  if(district){if(!entry.districts.has(district))entry.districts.set(district,districtNode());node=entry.districts.get(district);}
  if(isTotal(dong)){setTotal(node,pop);continue;}
  // All named administrative leaves are valid, including 출장소. Dedup within district.
  const code=codeCol>=0?clean(row[codeCol]):'';
  setLeaf(node,code||dong,pop);
 }
 if(periods.size>1)throw Error('기준연월이 여러 개입니다. 한 달의 전국 CSV를 선택해 주세요.');
 const entries=[...cities.values()].map(e=>({province:e.province,formalName:e.formalName,population:e.total!==null?e.total:sumNode(e.direct)+[...e.districts.values()].reduce((s,d)=>s+sumNode(d),0)}));
 if(!entries.length)throw Error('유효한 시·군 인구가 없습니다. 전국 시군구 자료를 사용하세요.');
 return entries;
}
function allRows(){return imported?.entries||GYEONGBUK_202610;}
function provinceRows(){
 const prov=$('batchProvince').value,min=integer('batchMinPop',1,99999999);
 return allRows().filter(x=>x.province===prov&&x.population>=min).sort((a,b)=>b.population-a.population||a.formalName.localeCompare(b.formalName,'ko'));
}
// Edit the *original* title generator's in-memory state, never a cloned form.
// The generator runs in a same-origin iframe next to the deployment iframe.
let titleSettingsListenerAttached=false,localTitleEdit=false;
const generatorWindow=()=>{
 try{return window.parent.document.getElementById('generator')?.contentWindow||null;}
 catch{return null;}
};
const getTitleAPI=()=>{
 const g=generatorWindow();
 if(!g?.timoRegionSettingsAPI||!g?.timoBatchPreviewRegionTitles)
   throw Error('제목 생성기가 준비되지 않았습니다. 제목 생성 탭을 한 번 열고 지역명 제목을 선택한 뒤 다시 시도해 주세요.');
 // Batch editing always uses the generator's region-title mode.
 if(!g.timoIsRegionMode?.())g.timoRegionSettingsAPI.enterRegionMode();
 if(!g.timoIsRegionMode?.())throw Error('제목 생성기의 지역명 모드를 사용할 수 없습니다.');
 return {g,api:g.timoRegionSettingsAPI};
};
const titleNotice=(message,bad=false)=>{
 const e=$('batchTitleEditorStatus');e.textContent=message;e.style.color=bad?'#9b3c22':'#547299';
};
const descriptionTexts=()=>[...$('batchDescriptionList').querySelectorAll('input[data-description]')].map(e=>e.value);
function drawWordList(listId,field,words){
 const list=$(listId);list.replaceChildren();
 words.forEach((word,i)=>{
  const wrap=document.createElement('span');
  const name=document.createElement('span');name.textContent=(i+1)+'. '+word;
  wrap.append(name);
  for(const [label,delta] of [['◀',-1],['▶',1],['×',0]]){
   const btn=document.createElement('button');btn.type='button';btn.textContent=label;
   btn.setAttribute('aria-label',(i+1)+'번 '+word+(delta===0?' 삭제':delta===-1?' 왼쪽 이동':' 오른쪽 이동'));
   btn.disabled=busy||(delta!==0&&(i+delta<0||i+delta>=words.length));
   btn.onclick=()=>{
    const next=words.slice();
    if(delta===0)next.splice(i,1);
    else [next[i],next[i+delta]]=[next[i+delta],next[i]];
    editTitle({[field]:next});
   };
   wrap.append(btn);
  }
  list.append(wrap);
 });
}
function drawDescriptionList(entries){
 const root=$('batchDescriptionList');root.replaceChildren();
 entries.forEach((entry,i)=>{
  const row=document.createElement('div');row.className='batch-description-item';
  const input=document.createElement('input');input.type='text';input.maxLength=100;
  input.value=entry;input.dataset.description=String(i);
  input.setAttribute('aria-label','설명 문구 '+(i+1));
  input.disabled=busy;
  input.addEventListener('change',()=>editTitle({descriptions:descriptionTexts()}));
  const del=document.createElement('button');del.type='button';del.textContent='삭제';del.disabled=busy;
  del.onclick=()=>editTitle({descriptions:descriptionTexts().filter((_,index)=>index!==i)});
  row.append(input,del);root.append(row);
 });
}
function syncTitleEditor(){
 if(localTitleEdit)return;
 try{
  const {g,api}=getTitleAPI(),cfg=api.get();
  drawWordList('batchRandomList','randomWords',cfg.randomWords);
  drawWordList('batchFixedList','tailWords',cfg.tailWords);
  drawDescriptionList(cfg.descriptions);
  $('batchRepeatRegion').checked=cfg.repeat;
  $('batchNaturalTitles').checked=cfg.natural;
  titleNotice('기존 제목 생성기와 연결됨 · 랜덤 '+cfg.randomWords.length+'개 · 고정 '+cfg.tailWords.length+'개 · 설명 '+cfg.descriptions.length+'개');
  if(!titleSettingsListenerAttached){
   g.addEventListener('timo:title-settings-changed',syncTitleEditor);
   titleSettingsListenerAttached=true;
  }
 }catch(e){titleNotice(e.message,true);}
}
function editTitle(changes){
 if(busy)return titleNotice('일괄배포 실행 중에는 제목 설정을 수정할 수 없습니다.',true);
 localTitleEdit=true;
 try{
  const {api}=getTitleAPI();api.update(changes);
  $('batchTitlePreviewResult').textContent='제목 설정이 변경됐습니다. [실제 제목 미리보기]에서 변경 내용을 확인하세요.';
 }catch(e){titleNotice('제목 설정 변경 실패: '+e.message,true);}
 finally{localTitleEdit=false;syncTitleEditor();}
}
function addTitleWord(field,inputId){
 const input=$(inputId),word=input.value.trim().replace(/\s+/g,' ');
 if(!word)return;
 try{
  const {api}=getTitleAPI(),cfg=api.get();
  editTitle({[field]:[...cfg[field],word]});input.value='';
 }catch(e){titleNotice(e.message,true);}
}
function updatePreviewCity(rows){
 const select=$('batchPreviewCity'),previous=select.value;
 const display=rows.filter(x=>(mixedMode()?mixedSelected:selected).has(cityKey(x.province,x.formalName)));
 const choices=mixedMode()?display:(display.length?display:rows);
 select.replaceChildren(...choices.map(r=>new Option(mixedMode()?r.province+' '+stripSuffix(r.formalName):stripSuffix(r.formalName),cityKey(r.province,r.formalName))));
 if(choices.some(r=>cityKey(r.province,r.formalName)===previous))select.value=previous;
}
function previewCityName(){
 const key=$('batchPreviewCity').value;
 const row=allRows().find(x=>cityKey(x.province,x.formalName)===key);
 return row?stripSuffix(row.formalName):'';
}
function previewRealTitles(){
 try{
  const {g}=getTitleAPI(),city=previewCityName();
  if(!city)throw Error('배포할 시·군을 먼저 선택하세요.');
  const n=integer('batchTitleCount',1,100);
  const texts=g.timoBatchPreviewRegionTitles({shortName:city,count:n});
  $('batchTitlePreviewResult').textContent='['+city+'] 실제 제목 '+n+'개 생성 가능 · 미리보기 '+texts.length+'개\n'+
    texts.map((title,i)=>(i+1)+'. '+title).join('\n');
  titleNotice('현재 제목 생성기 설정으로 실제 제목을 생성했습니다. 이 설정이 캠페인별 XLSX에 적용됩니다.');
 }catch(e){$('batchTitlePreviewResult').textContent='제목 생성 확인 실패: '+e.message;titleNotice(e.message,true);}
}
function render(){
 if(autoMode())$('batchMode').value='mixed';
 renderHandoff();
 const mixed=mixedMode();
 const reimportNotice=imported&&imported.parserVersion!==POP_PARSER_VERSION
   ?'\n※ 이전 집계 자료입니다. 일반구·출장소를 포함해 모든 지역을 복구하려면 전국 CSV를 다시 불러오세요. 기존 선택·이력은 유지됩니다.'
   :imported?.nationalCacheRepair?'\n※ 2026-10-31 전국 인구 원본 집계값으로 자동 복구했습니다.':'';
 $('batchLegacyGeo').style.display=mixed?'none':'';
 $('batchMixedPanel').style.display=mixed?'':'none';
 $('batchCityList').style.display=mixed?'none':'flex';
 if(mixed){
  if(!imported)popStatus('전국 혼합배포를 사용하려면 전국 인구 CSV를 먼저 불러오세요.');
  else popStatus('전국 CSV '+imported.filename+' · '+imported.entries.length+'개 지역에서 혼합 선택 가능'+reimportNotice);
  renderMixed();return;
 }
 const province=$('batchProvince').value,rows=provinceRows();
 const options=$('batchOffice');
 options.replaceChildren(new Option('지사 선택 필요',''),...Object.keys(OFFICE_URLS).map(k=>new Option(k,k)));
 options.value=singleOffices[province]??DEFAULT_OFFICE[province]??'';
 // Province-level selections are saved independently. An explicit empty
 // selection stays empty; lower population cutoffs can reveal older choices.
 if(Object.prototype.hasOwnProperty.call(singleSelections,province))
   selected=new Set(singleSelections[province]);
 else{
   selected=new Set(rows.map(r=>cityKey(r.province,r.formalName)));
   singleSelections[province]=[...selected];
   persistBatchPrefs();
 }
 const list=$('batchCityList');list.replaceChildren();
 for(const city of rows){
  const check=document.createElement('input');check.type='checkbox';check.checked=selected.has(cityKey(city.province,city.formalName));
  const label=document.createElement('label');label.style.cssText='display:flex;gap:6px;align-items:center;padding:6px 8px;background:#f4f7fc;border:1px solid #d6e0ef;border-radius:7px;font-size:12px';
  check.addEventListener('change',()=>{
   const key=cityKey(city.province,city.formalName);
   if(check.checked)selected.add(key);else selected.delete(key);
   singleSelections[province]=[...selected];
   updatePreviewCity(rows);persistBatchPrefs();
  });
  label.append(check,document.createTextNode(stripSuffix(city.formalName)+' '+city.population.toLocaleString('ko-KR')+'명'));list.append(label);
 }
 if(imported)popStatus('CSV 인구 자료 '+imported.filename+' · '+imported.entries.length+'개 지역 · '+province+' 기준 충족 '+rows.length+'곳'+reimportNotice);
 else popStatus(province==='경북'?'경북 2026년 10월 기본 목록 · 인구 8만 이상 '+rows.length+'곳':
   '이 시·도의 인구 자료가 없습니다. 행정안전부 시·군 CSV를 불러오세요.');
 $('batchStart').disabled=busy||!rows.length;
 updatePreviewCity(rows);
}
async function history(){return (await chrome.storage.local.get(KEY))[KEY]||{};}
const saveHistory=async value=>chrome.storage.local.set({[KEY]:value});
function bodyOptions(){
 return {bodyEnabled:$('batchRegionBodyEnabled').checked,bodyMinCount:integer('batchBodyMinCount',7,30),shatsiMinCount:integer('batchShatsiMinCount',0,80),shasiMinCount:integer('batchShasiMinCount',0,80),tagPrefixEnabled:$('batchTagPrefixEnabled').checked};
}
async function saveBodyOptions(){
 try{await chrome.storage.local.set({[BODYKEY]:bodyOptions()});}catch(e){status('지역 원고 설정 저장 실패: '+e.message,true);}
}
async function previewBottomTags(){
 const result=$('batchTagPreviewResult');
 try{
  const city=previewCityName();
  if(!city)throw Error('미리보기 지역을 먼저 선택하세요.');
  const enabled=$('batchTagPrefixEnabled').checked;
  const output=await window.timoBatchBridge.previewBottomTags({shortName:city,tagPrefixEnabled:enabled,knownCities:allRows().map(row=>stripSuffix(row.formalName))});
  result.textContent='['+city+'] '+(enabled?'하단 태그와 생성 키워드 모두 지역명 포함':'기존 키워드 유지')+'\n'+
   '생성 시 포함될 키워드 ('+output.generationKeywords.length+'개):\n'+output.generationKeywords.join(' · ')+'\n\n'+
   '블로그 하단 태그 ('+output.transformed.length+'개):\n'+output.transformed.map(tag=>'#'+tag).join(' · ');
 }catch(e){result.textContent='하단 태그 미리보기 오류: '+e.message;}
}
async function previewReferenceText(){
 const result=$('batchReferencePreviewResult');
 try{
   const city=previewCityName();
   if(!city)throw Error('배포할 시·군을 먼저 선택하세요.');
   const opts=bodyOptions();
   if(!opts.bodyEnabled)throw Error('지역별 원고 자동 생성을 먼저 체크해 주세요.');
   const prepared=await window.timoBatchBridge.previewReferences({shortName:city,...opts});
   const summaries=prepared.details.map(row=>row.sourceName+' → '+row.filename+'\n  지역명 '+row.originalCount+' → '+row.count+'회 · 샷시 '+row.shatsiOriginal+' → '+row.shatsiCount+'회 · 샤시 '+row.shasiOriginal+' → '+row.shasiCount+'회');
   result.textContent='['+city+'] 참고원고 '+prepared.count+'개 · 지역명 '+opts.bodyMinCount+'회 / 샷시 '+opts.shatsiMinCount+'회 / 샤시 '+opts.shasiMinCount+'회 최소 기준 검증 통과\n'+summaries.join('\n')+'\n\n변환 예시 (첫 번째 원고):\n'+prepared.details[0].preview;
 }catch(e){result.textContent='지역별 원고 미리보기 오류: '+e.message;}
}
function getJobs(){
 if(autoMode()){
  const rows=handoffCatalog(),knownCities=rows.map(r=>stripSuffix(r.formalName)),options=bodyOptions();
  const dailyLimit=integer('handoffDaily',1,100000),postLimit=integer('handoffTotal',1,100000),titleCount=integer('batchTitleCount',1,100);
  if(dailyLimit>postLimit)throw Error('하루 제한은 전체 제한 이하여야 합니다.');
  const jobs=[];
  for(const phone of HANDOFF_PHONES)for(const key of handoffSelections.get(phone)){
   const row=rows.find(r=>cityKey(r.province,r.formalName)===key);if(!row)throw Error('대상 지역이 현재 인구 CSV에 없습니다: '+key);
   const target=resolveMixedOffice(row.province);
   jobs.push({...options,knownCities,phone,provinceShort:row.province,provinceFull:PROVINCES[row.province],formalName:row.formalName,shortName:stripSuffix(row.formalName),population:row.population,titleCount,dailyLimit,postLimit,office:target.office,placeUrl:target.placeUrl});
  }
  if(!jobs.length)throw Error('미노출 목록에서 배포 대상을 선택하세요.');return jobs;
 }
 const mixed=mixedMode(),province=$('batchProvince').value,office=$('batchOffice').value;
 if(mixed&&!imported?.entries)throw Error('전국 혼합배포를 위해 전국 시·군 인구 CSV를 먼저 불러오세요.');
 if(!mixed&&!OFFICE_URLS[office])throw Error('플레이스 지사를 먼저 선택하세요. 임의 지사를 자동 추정하지 않습니다.');
 const titleCount=integer('batchTitleCount',1,100),dailyLimit=integer('batchDailyLimit',1,100000),postLimit=integer('batchTotalLimit',1,100000);
 const rows=(mixed?mixedEligibleRows().filter(r=>mixedSelected.has(cityKey(r.province,r.formalName))):
   provinceRows().filter(r=>selected.has(cityKey(r.province,r.formalName))));
 if(!rows.length)throw Error('배포할 지역을 하나 이상 선택하세요.');
 const options=bodyOptions(),knownCities=allRows().map(item=>stripSuffix(item.formalName)),phone=batchPhone();
 // Resolve and validate every Place URL before the first TiMO campaign is created.
 return rows.map(row=>{
  const target=mixed?resolveMixedOffice(row.province):{office,placeUrl:OFFICE_URLS[office]};
  return {...options,knownCities,phone,provinceShort:row.province,provinceFull:PROVINCES[row.province],formalName:row.formalName,
   shortName:stripSuffix(row.formalName),population:row.population,titleCount,dailyLimit,postLimit,
   office:target.office,placeUrl:target.placeUrl};
 });
}
function resolveMetroOffice(prov){
 const office=METRO_OFFICES[prov],placeUrl=OFFICE_URLS[office];
 if(!office||!validPlaceURL(placeUrl))throw Error(PROVINCES[prov]+'의 자동 플레이스 주소를 확인하세요.');
 return {office,placeUrl};
}
function metroQuantity(){
 const titleCount=integer('metroTitleCount',1,100),dailyLimit=integer('metroDailyLimit',1,100000),postLimit=integer('metroTotalLimit',1,100000);
 if(dailyLimit>postLimit)throw Error('하루 발행 수는 전체 발행 수 이하여야 합니다.');
 return {titleCount,dailyLimit,postLimit};
}
function getMetroJobs(){
 if(!metroReady)throw Error('기존 배포 설정을 불러오는 중입니다.');
 const phones=HANDOFF_PHONES.filter(p=>metroPhones.has(p)),kinds=METRO_KINDS.filter(k=>metroKinds.has(k)),regions=METRO_REGIONS.filter(p=>metroSelected.has(p));
 if(!phones.length||!kinds.length||!regions.length)throw Error('발행 종류, 이미지 번호, 지역을 각각 하나 이상 선택하세요.');
 if(kinds.includes('')&&kinds.length>1)throw Error('티모 기본과 명시적인 발행 종류를 동시에 선택할 수 없습니다.');
 const quantities=metroQuantity(),options=bodyOptions(),knownCities=[...new Set([...allRows().map(r=>stripSuffix(r.formalName)),...METRO_REGIONS])];
 return phones.flatMap(phone=>kinds.flatMap(accountKind=>regions.map(prov=>{
  const target=resolveMetroOffice(prov),formalName=PROVINCES[prov];
  return {...options,...quantities,metro:true,accountKind,knownCities,phone,provinceShort:prov,provinceFull:formalName,formalName,shortName:prov,
    population:allRows().find(r=>r.province===prov&&r.formalName===formalName)?.population??null,...target};
 })));
}
function persistMetro(){
 return chrome.storage.local.set({[METRO_KEY]:{kinds:[...metroKinds],phones:[...metroPhones],selected:[...metroSelected],titleCount:$('metroTitleCount').value,dailyLimit:$('metroDailyLimit').value,totalLimit:$('metroTotalLimit').value}})
  .catch(e=>metroStatus('광역시 설정 저장 실패: '+e.message,true));
}
function metroChoice(root,values,set,display,group,name){
 root.replaceChildren();
 for(const value of values){
  const label=document.createElement('label'),box=document.createElement('input');
  box.type='checkbox';box.value=value;box.name=name;box.checked=set.has(value);box.disabled=busy||!metroReady;
  box.addEventListener('change',()=>{
   if(busy)return;
   if(box.checked){
    if(group==='kind'){if(value==='')set.clear();else set.delete('');}
    set.add(value);
   }else set.delete(value);
   renderMetro();persistMetro();
  });
  label.append(box,display(value));root.append(label);
 }
}
function renderMetroSummary(){
 const active=METRO_REGIONS.filter(p=>metroSelected.has(p)),phones=HANDOFF_PHONES.filter(p=>metroPhones.has(p)),kinds=METRO_KINDS.filter(k=>metroKinds.has(k));
 const count=active.length*phones.length*kinds.length;
 $('metroCount').textContent=active.length+'곳 선택';
 let valid=false;
 try{
  const q=metroQuantity();
  $('metroSettingsSummary').textContent=!metroReady?'설정 불러오는 중…':kinds.length+'종류 × '+phones.length+'번호 × '+active.length+'지역 = '+count+'개 캠페인 후보\n하루 합계 '+(count*q.dailyLimit).toLocaleString('ko-KR')+'건 · 전체 합계 '+(count*q.postLimit).toLocaleString('ko-KR')+'건 (이전 이력 제외 전)';
  valid=count>0;
 }catch(e){$('metroSettingsSummary').textContent=e.message;}
 for(const id of ['metroStart','metroRetry','metroHistory'])$(id).disabled=busy||!metroReady||!valid;
}
function renderMetro(){
 const lock=busy||!metroReady;
 for(const id of ['metroAll','metroClear','metroIncludeCompleted','metroTitleCount','metroDailyLimit','metroTotalLimit'])$(id).disabled=lock;
 $('metroStop').disabled=!busy||!metroRun;
 metroChoice($('metroKinds'),METRO_KINDS,metroKinds,k=>document.createTextNode(kindLabel(k)),'kind','metroAccountKind');
 metroChoice($('metroPhones'),HANDOFF_PHONES,metroPhones,p=>document.createTextNode(p),'phone','metroPhone');
 metroChoice($('metroCities'),METRO_REGIONS,metroSelected,prov=>{
  const label=document.createElement('span'),office=document.createElement('small');office.textContent=METRO_OFFICES[prov];label.append(document.createTextNode(prov),office);return label;
 },'region','metroRegion');
 renderMetroSummary();
}
function restoreMetro(data){
 const saved=data[METRO_KEY]||{},common=data.timoAutomationSettingsV1||{};
 const kinds=Array.isArray(saved.kinds)?saved.kinds:[saved.accountKind??common.newAccountKind??''];
 const phones=Array.isArray(saved.phones)?saved.phones:[saved.phone??$('batchPhone').value];
 metroKinds=new Set(kinds.filter(k=>METRO_KINDS.includes(k)));
 if(metroKinds.size>1)metroKinds.delete('');
 metroPhones=new Set(phones.filter(p=>HANDOFF_PHONES.includes(p)));
 metroSelected=new Set(Array.isArray(saved.selected)?saved.selected.filter(p=>METRO_REGIONS.includes(p)):[]);
 for(const [id,old,key,min,max] of [['metroTitleCount','batchTitleCount','titleCount',1,100],['metroDailyLimit','batchDailyLimit','dailyLimit',1,100000],['metroTotalLimit','batchTotalLimit','totalLimit',1,100000]])
  restoreNumeric(id,String(saved[key]??$(old).value),min,max);
 metroReady=true;renderMetro();metroStatus('발행 종류·번호·지역·수량을 선택 후 한 번에 시작하세요.');
}
function formatPreview(jobs){return jobs.map((j,i)=>`${i+1}. ${j.provinceFull} ${j.formalName===j.provinceFull?'':j.formalName} → ${j.shortName}${j.phone?' | 이미지 번호 '+j.phone:''} ${j.metro?'| 계정 '+kindLabel(j.accountKind)+' ':''}| 제목 ${j.titleCount} | 하루 ${j.dailyLimit} / 전체 ${j.postLimit} | ${j.office} · ${j.placeUrl} | 하단 태그·생성 키워드 ${j.tagPrefixEnabled?'전부 지역명 포함':'기존'} | 지역 원고 ${j.bodyEnabled?'지역 '+j.bodyMinCount+' / 샷시 '+j.shatsiMinCount+' / 샤시 '+j.shasiMinCount+'회':'원본'}`).join('\n');}
function formatMetroPreview(jobs){
 const groups=new Map();
 for(const j of jobs){
  const key=j.phone+' · '+kindLabel(j.accountKind);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(j.shortName);
 }
 const first=jobs[0];
 return [...groups].map(([key,regions])=>key+' → '+regions.join(', ')).join('\n')+
  '\n\n캠페인별 제목 '+first.titleCount+'개 / 하루 '+first.dailyLimit+'건 / 전체 '+first.postLimit+'건'+
  '\n플레이스 자동 연결: '+[...new Set(jobs.map(j=>j.shortName+'→'+j.office))].join(', ');
}
async function saveWorkbook(info){
 if(!folder)return;
 if((await folder.queryPermission({mode:'readwrite'}))!=='granted')throw Error('제목 저장 폴더 쓰기 권한을 다시 허용하세요.');
 const file=await folder.getFileHandle(info.filename,{create:true}),w=await file.createWritable();
 try{await w.write(info.generated.blob);await w.close();}catch(e){await w.abort().catch(()=>{});throw e;}
}
function retryClass(rec){
 if(rec?.status!=='review')return 'excluded';
 if(rec.managedMetro)return 'manual';
 // v0.7.64 stopped after the confirmed 39-file selection, before other assets.
 if(rec.phase==='created'&&/^\d{3,12}$/.test(String(rec.campaignId||''))&&rec.campaignName&&
    String(rec.error||'').startsWith('E_RESOURCE_IMAGE_UNVERIFIED · ID '+rec.campaignId+' · 리소스 이미지 39장 등록 확인 실패 (화면 표시 미확인). 자료 추가 전송 및 [진행]은 중단했습니다.'))return 'resume';
 if(rec.campaignId||rec.campaignName||['save_attempted','created','images_verified','start_attempted'].includes(rec.phase))return 'manual';
 if(rec.phase==='before_save'&&rec.retrySafe===true)return 'safe';
 if(!rec.phase&&/^E_INTEGRATED_STAGE · 새 배포 자동입력이 저장 직전 단계까지 완료되지 않았습니다\./.test(String(rec.error||'')))return 'safe';
 return 'manual';
}
// All batch entry points share one lock across extension tabs when supported.
async function run(retryOnly=false,metro=false){
 if(busy)return;
 if(navigator.locks?.request){
  try{
   return await navigator.locks.request('timo-region-batch-v1',{ifAvailable:true},async lock=>{
    if(!lock){(metro?metroStatus:status)('다른 티모 탭에서 일괄배포를 실행 중입니다. 종료 후 다시 실행하세요.',true);return;}
    return runQueue(retryOnly,metro);
   });
  }catch(e){(metro?metroStatus:status)('일괄배포 실행 실패: '+e.message,true);return;}
 }
 return runQueue(retryOnly,metro);
}
async function runQueue(retryOnly=false,metro=false){
 if(busy)return;
 if(metro&&!metroReady)return metroStatus('기존 배포 설정이 준비되지 않았습니다.',true);
 const handoffRun=!metro&&autoMode();
 try{
  const {g}=getTitleAPI(),count=metro?metroQuantity().titleCount:integer('batchTitleCount',1,100);
  const previews=metro?[...new Set(getMetroJobs().map(j=>j.shortName))]:[previewCityName()].filter(Boolean);
  for(const preview of previews)g.timoBatchPreviewRegionTitles({shortName:preview,count});
 }catch(e){(metro?metroStatus:titleNotice)('배포 전 설정 확인: '+e.message,true);return;}
 busy=true;metroRun=metro;stopRequested=false;
 const accountKind=$('newAccountKind').value;
 renderMetro();
 $('newAccountKind').disabled=true;
 $('batchStart').disabled=true;
 $('batchRetryFailed').disabled=true;
 $('batchIncludeCompleted').disabled=true;
 $('batchPhone').disabled=true;
 $('phoneImageSets').inert=true;
 $('handoffPanel').inert=true;
 $('batchMode').disabled=true;
 $('batchMixedProvince').disabled=true;
 let sessionStarted=false,finished=0,failed=0;const failureList=[];
 try{
  const jobs=metro?getMetroJobs():getJobs();
  const old=await history();
  const completed=jobs.filter(j=>jobRecord(old,j)?.status==='prepared');
  const includeCompleted=!retryOnly&&$(metro?'metroIncludeCompleted':'batchIncludeCompleted').checked;
  const uncertain=jobs.filter(j=>['running','review'].includes(jobRecord(old,j)?.status));
  // Existing start records do not verify actual publication or header content.
  const safeRetry=jobs.filter(j=>retryClass(jobRecord(old,j))==='safe');
  const resumeRetry=jobs.filter(j=>retryClass(jobRecord(old,j))==='resume');
  const manualRetry=jobs.filter(j=>['review','running'].includes(jobRecord(old,j)?.status)&&!['safe','resume'].includes(retryClass(jobRecord(old,j))));
  if(metro&&retryOnly&&metroKinds.size>1&&[...safeRetry,...resumeRetry].some(j=>jobHistoryInfo(old,j).unknown))
   throw Error('이전 버전 실패 이력은 발행 종류가 확인되지 않습니다. 해당 실패는 발행 종류 한 가지만 선택 후 재시도하세요.');
  const pending=retryOnly?[...resumeRetry,...safeRetry]:(includeCompleted?jobs:jobs.filter(j=>!completed.includes(j))).filter(j=>!uncertain.includes(j));
  const republished=includeCompleted?completed.length:0,skipped=jobs.length-pending.length;
  if(!pending.length)throw Error(retryOnly?'자동 재시도 가능한 실패가 없습니다. 기존 캠페인 확인 대상 '+manualRetry.length+'건은 신규 생성하지 않습니다.'+(!metro&&manualRetry.some(j=>jobRecord(old,j)?.managedMetro)?' 광역시 간편배포에서 해당 조합을 선택해 재시도하세요.':''):'신규 처리 가능한 대상이 없습니다. 실패 건은 [실패 지역 다시 배포]를 이용하세요.');
  const imageCheck=await inspectJobImages(pending);
  const imageSummary=(imageCheck.summary?'\n\n'+imageCheck.summary:'')+(handoffRun&&$('handoffIncludeReview').checked?'\n\n재확인(노출 수 0개) 지역 포함: 실제 노출 게시글이 존재할 수 있습니다.':'');
  const counts='전체 '+jobs.length+'건 · 이전 시작 확인 '+completed.length+'건 · 재배포 '+republished+'건 · 제외 '+skipped+'건 · 이번 처리 '+pending.length+'건'+(handoffRun||metro?'\n'+HANDOFF_PHONES.map(p=>p+' '+pending.filter(j=>j.phone===p).length+'건').join(' / ')+'\n하루 발행 '+pending.reduce((n,j)=>n+j.dailyLimit,0)+'건 / 전체 발행 '+pending.reduce((n,j)=>n+j.postLimit,0)+'건':'');
  const retryMessage='\n\n저장 전 실패 '+safeRetry.length+'건 · 기존 이미지 확인 중단 이어서 진행 '+resumeRetry.length+'건 · 캠페인 확인 필요 '+manualRetry.length+'건\n'+(manualRetry.length?manualRetry.map(j=>(j.phone?j.phone+' · ':'')+j.formalName+' · '+(jobRecord(old,j)?.campaignId?'ID '+jobRecord(old,j).campaignId:'ID 미확인')).join('\n')+'\n위 확인 대상은 신규 생성하지 않습니다.':'')+(retryOnly?'\n성공·미실행 지역은 제외합니다. 기존 이미지 확인 중단은 기존 ID로 나머지 자료만 등록하며, 저장 전 실패는 새로 등록합니다.':'\n실패·진행 중 이력은 이번 일반 실행에서 제외합니다.');
  if(!confirm((retryOnly?'실패 지역 재시도':metro?'광역시 간편배포':handoffRun?'미노출 지역·번호별':mixedMode()?'전국 혼합':'시·도별')+' 지역 자동 신규 등록·실행\n\n'+counts+'\n등록요청 아이디 종류: '+(metro?[...new Set(pending.map(j=>kindLabel(j.accountKind)))].join(', '):accountKind||'티모 기본 선택 유지')+' (신규 캠페인만)\n\n'+(metro?formatMetroPreview(pending):formatPreview(pending))+imageSummary+retryMessage+
    '\n\n[저장] → [등록] → 이미지·원고·제목 업로드 → [진행]을 자동 처리합니다.'+
    '\n저장 전 실패는 새 캠페인을 생성하며 이미지 확인 중단은 기존 캠페인에서 이어서 실행합니다. 실제 자동 게시가 시작될 수 있습니다. 계속할까요?'))return;
  if(republished>0&&!confirm('중복 배포 최종 확인\n\n이전 시작 확인된 '+republished+'개 지역에 새 캠페인을 다시 등록합니다.\n기존 캠페인·게시물은 그대로 남습니다. 계속 진행하시겠습니까?'))return;
  status('일괄배포 시작 · '+counts+'\n브라우저 탭: 정상 작업 탭 1개 재사용 · 오류 확인 탭 최대 2개 유지');
  await window.timoBatchBridge.begin({phones:imageCheck.phones,accountKind,metro,accountKinds:metro?[...metroKinds]:undefined});sessionStarted=true;
  for(const j of pending){
   if(stopRequested){status('사용자가 중단을 요청했습니다. 완료 '+finished+'곳');break;}
   const current=await history(),info=jobHistoryInfo(current,j);
   const previous=info.record||{};
   const resume=retryOnly&&retryClass(previous)==='resume'?previous:null;
   // Retries update their original history; explicit new campaigns use the combination key.
   const id=retryOnly?info.key:jobHistoryKey(j);
   if(retryOnly&&!resume&&retryClass(previous)!=='safe')continue;
   const previousRuns=Array.isArray(previous.previousRuns)?previous.previousRuns.slice(-49):[];
   if(['prepared','running','review'].includes(previous.status))previousRuns.push({
     status:previous.status,campaignId:previous.campaignId||null,
     campaignName:previous.campaignName||'',placeUrl:previous.placeUrl||'',
     office:previous.office||'',titleCount:previous.titleCount||null,
     autoStarted:previous.autoStarted===true,startedAt:previous.startedAt||'',
     completedAt:previous.completedAt||'',failedAt:previous.failedAt||'',
     error:String(previous.error||''),phase:previous.phase||'',retrySafe:previous.retrySafe===true,accountKind:previous.accountKind??null
   });
   current[id]={status:'running',phase:resume?'resuming_images':'before_save',retrySafe:false,...(resume?{campaignId:resume.campaignId,campaignName:resume.campaignName}:{}),startedAt:new Date().toISOString(),office:j.office,accountKind:resume?(previous.accountKind??null):(j.metro?j.accountKind:accountKind),...(j.phone?{phone:j.phone}:{}),previousRuns:previousRuns.slice(-50)};
   await saveHistory(current);
   status((j.phone?j.phone+' · ':'')+(j.metro?kindLabel(j.accountKind)+' · ':'')+j.formalName+' 등록 진행 중 · '+(finished+failed+1)+'/'+pending.length+' · 제목 → 캠페인 → 파일 등록');
   try{
    const done=await window.timoBatchBridge.one(j,saveWorkbook,async progress=>{const state=await history();state[id]={...state[id],...progress};await saveHistory(state);},resume);
    const next=await history();next[id]={...next[id],status:'prepared',campaignId:done.campaignId,campaignName:done.campaignName,
      placeUrl:j.placeUrl,completedAt:new Date().toISOString(),titleCount:done.generated.titleCount,
      autoStarted:done.startVerified===true,error:null,phase:'started',retrySafe:false};await saveHistory(next);
    finished++;
    status(j.formalName+' 신규 등록·시작 확인 (캠페인 ID '+done.campaignId+') · '+finished+'/'+pending.length+' · 다음 도시로 이동');
   }catch(e){
    const next=await history();next[id]={...next[id],...(e.timoFailure||{}),status:'review',error:e.message,failedAt:new Date().toISOString()};await saveHistory(next);
    failed++;failureList.push((j.phone?j.phone+' · ':'')+(j.metro?kindLabel(j.accountKind)+' · ':'')+j.shortName+' · '+e.message);
    const tail=failureList.slice(-3).map(x=>x.slice(x.lastIndexOf(' · E_')+3));
    if(failed>=3&&tail.length===3&&tail.every(x=>x===tail[0])&&e.timoFailure?.retrySafe===true){stopRequested=true;status('동일 저장 전 오류 3회 반복 · 추가 실패 방지를 위해 중단했습니다.\n'+e.message,true);break;}
    status(j.shortName+' 실패 · '+e.message+'\n다음 도시로 계속 진행합니다. ('+(finished+failed)+'/'+pending.length+')',true);
    if(/^E_RESOURCE_IMAGE_(?:UNVERIFIED|SHORTAGE)/.test(String(e?.message||e))){stopRequested=true;status('이미지 등록 확인 실패 · 추가 미완료 캠페인 생성을 방지하기 위해 일괄배포를 중단했습니다.\n'+e.message,true);break;}
    if(String(e?.message||e).includes('E_BATCH_TAB_LIMIT')){
      stopRequested=true;
      status('브라우저 탭 정리 실패 · 안전을 위해 추가 지역 작업을 중단했습니다. 남아 있는 티모 탭을 확인하세요.',true);
      break;
    }
    // The next run will retry this city as a new campaign; never silently reuse the failed one.
    await new Promise(resolve=>setTimeout(resolve,600));
   }
  }
  if(!stopRequested)status('일괄배포 처리 종료 · 시작 확인 '+finished+'곳 / 실패 '+failed+'곳 / 이력 제외 '+skipped+'곳 / 재배포 대상 '+republished+'곳'+
    (failureList.length?'\n실패 지역 (재시도 가능 여부는 이전 실행 진단 확인):\n'+failureList.join('\n'):'')+
    '\n브라우저 탭은 정상 처리 시 재사용 후 자동 종료하며, 오류 확인용 탭은 최대 2개 유지합니다.'+
    '\n등록·시작 확인 기록은 실제 게시 완료나 헤더 이미지 내용 검증이 아닙니다.',failed>0);
 }catch(e){status('일괄 작업 중단 · '+e.message,true);}
 finally{
  if(sessionStarted)await window.timoBatchBridge.end().catch(e=>status('설정 원복 실패: '+e.message,true));
  if(!metro)await persistHandoff();
  busy=false;metroRun=false;
  $('newAccountKind').disabled=false;
  $('batchIncludeCompleted').disabled=false;
  $('batchRetryFailed').disabled=false;
  $('batchPhone').disabled=false;
  $('phoneImageSets').inert=false;
  $('handoffPanel').inert=false;
  $('batchMode').disabled=false;
  $('batchMixedProvince').disabled=false;
  render();renderMetro();
 }
}
// Retry tab-strip busy state for the user-initiated TiMO list shortcut only.
async function openTimoCampaignList(){
 for(let attempt=1;attempt<=8;attempt++){
  try{return await chrome.tabs.create({url:'https://xn--v52b175b.site/posts/places',active:true});}
  catch(e){
   if(!/Tabs cannot be edited right now|user may be dragging a tab/i.test(String(e?.message||e))||attempt===8)throw e;
   await new Promise(resolve=>setTimeout(resolve,Math.min(350*attempt,2100)));
  }
 }
}

function init(){
 $('batchTagPreview').addEventListener('click',previewBottomTags);
 $('batchReferencePreview').addEventListener('click',previewReferenceText);
 for(const id of ['batchRegionBodyEnabled','batchBodyMinCount','batchShatsiMinCount','batchShasiMinCount','batchTagPrefixEnabled'])$(id).addEventListener('change',saveBodyOptions);
 const bodyReady=chrome.storage.local.get(BODYKEY).then(r=>{
   const cfg=r[BODYKEY];if(!cfg)return;
   $('batchRegionBodyEnabled').checked=cfg.bodyEnabled!==false;
   $('batchTagPrefixEnabled').checked=cfg.tagPrefixEnabled!==false;
   const n=Number(cfg.bodyMinCount);
   $('batchBodyMinCount').value=Number.isInteger(n)&&n>=7&&n<=30?String(n):'7';
   for(const [key,inputId] of [['shatsiMinCount','batchShatsiMinCount'],['shasiMinCount','batchShasiMinCount']]){
     const v=Number(cfg[key]);
     $(inputId).value=Number.isInteger(v)&&v>=0&&v<=80?String(v):'0';
   }
 });
 bodyReady.catch(()=>{});
 $('batchAddRandom').addEventListener('click',()=>addTitleWord('randomWords','batchRandomInput'));
 $('batchAddFixed').addEventListener('click',()=>addTitleWord('tailWords','batchFixedInput'));
 for(const [inputId,field] of [['batchRandomInput','randomWords'],['batchFixedInput','tailWords']])
  $(inputId).addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();addTitleWord(field,inputId);}});
 $('batchRepeatRegion').addEventListener('change',()=>editTitle({repeat:$('batchRepeatRegion').checked}));
 $('batchNaturalTitles').addEventListener('change',()=>editTitle({natural:$('batchNaturalTitles').checked}));
 $('batchAddDescription').addEventListener('click',()=>{
  const input=$('batchDescriptionInput'),word=input.value.trim().replace(/\s+/g,' ');
  if(!word)return;
  try{const {api}=getTitleAPI();editTitle({descriptions:[...api.get().descriptions,word]});input.value='';}
  catch(e){titleNotice(e.message,true);}
 });
 $('batchDescriptionInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('batchAddDescription').click();}});
 $('batchSyncTitles').addEventListener('click',syncTitleEditor);
 $('batchPreviewTitles').addEventListener('click',previewRealTitles);
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin)return;
  if(event.data?.type==='TIMO_BATCH_OPENED')syncTitleEditor();
  if(event.data?.type==='TIMO_METRO_OPENED')renderMetro();
 });
 // The generator's async enhancement scripts can load after this iframe.
 // Re-check on user action rather than silently using stale copied settings.
 setTimeout(syncTitleEditor,800);
 $('batchOffice').replaceChildren(new Option('지사 선택 필요',''),...Object.keys(OFFICE_URLS).map(k=>new Option(k,k)));
 $('batchMixedProvince').replaceChildren(...Object.entries(PROVINCES).map(([key,value])=>new Option(value,key)));
 $('batchMode').addEventListener('change',()=>{if(busy)return;render();persistMixed();persistBatchPrefs();});
 $('batchMixedProvince').addEventListener('change',()=>{render();persistMixed();});
 $('batchMixedSelectAll').addEventListener('click',()=>{
   if(busy)return;
   for(const row of mixedEligibleRows().filter(x=>x.province===$('batchMixedProvince').value))
     mixedSelected.add(cityKey(row.province,row.formalName));
   render();persistMixed();
 });
 $('batchMixedClearVisible').addEventListener('click',()=>{
   if(busy)return;
   for(const row of mixedEligibleRows().filter(x=>x.province===$('batchMixedProvince').value))
     mixedSelected.delete(cityKey(row.province,row.formalName));
   render();persistMixed();
 });
 $('batchMixedClearAll').addEventListener('click',()=>{
   if(busy)return;
   if(!confirm('전국 혼합배포에서 선택한 지역을 모두 해제할까요?'))return;
   mixedSelected.clear();render();persistMixed();
 });
 $('batchProvince').addEventListener('change',()=>{render();persistBatchPrefs();});
 $('batchOffice').addEventListener('change',()=>{
  singleOffices[$('batchProvince').value]=$('batchOffice').value;
  persistBatchPrefs();
 });
 $('batchMinPop').addEventListener('change',()=>{render();persistBatchPrefs();});
 for(const id of ['batchTitleCount','batchDailyLimit','batchTotalLimit'])
   $(id).addEventListener('change',persistBatchPrefs);
 $('batchPopulationFile').addEventListener('change',async event=>{
  const f=event.target.files?.[0];if(!f)return;
  try{
   const buffer=await f.arrayBuffer();
   let decoded=new TextDecoder('utf-8').decode(buffer);
   if(!/시도명|행정기관|행정구역/.test(decoded))decoded=new TextDecoder('euc-kr').decode(buffer);
   const entries=parsePopulation(decoded);imported={filename:f.name,entries,importedAt:new Date().toISOString(),parserVersion:POP_PARSER_VERSION,sourceText:decoded};
   // Preserve both the population-filtered picks and all prior history.
   await chrome.storage.local.set({[POPKEY]:imported});render();
  }catch(error){popStatus('CSV 오류: '+error.message);}
 });
 $('batchTitleFolder').addEventListener('click',async()=>{
  try{const h=await showDirectoryPicker({id:'timo-batch-title-output',mode:'readwrite'});
   if((await h.requestPermission({mode:'readwrite'}))!=='granted')throw Error('폴더 쓰기 권한이 허용되지 않았습니다.');
   folder=h;$('batchTitleFolder').textContent='제목 폴더: '+h.name;
  }catch(e){if(e.name!=='AbortError')status('폴더 연결 실패: '+e.message,true);}
 });
 $('batchPreview').addEventListener('click',async()=>{
  try{
   const jobs=getJobs(),old=await history();
   const imageCheck=await inspectJobImages(jobs);
   const imageInfo=imageCheck.summary?'\n'+imageCheck.summary:'\n기존 공통 이미지 설정 사용';
   const completed=jobs.filter(j=>jobRecord(old,j)?.status==='prepared').length;
   const republish=$('batchIncludeCompleted').checked;
   const uncertainCount=jobs.filter(j=>['running','review'].includes(jobRecord(old,j)?.status)).length;
   status('전체 선택 '+jobs.length+'곳 · 이전 시작 확인 '+completed+'곳 · 이번 처리 '+((republish?jobs.length:jobs.length-completed)-uncertainCount)+'곳 · 기존 기록 제외 '+((republish?0:completed)+uncertainCount)+'곳 · 재배포 '+(republish?completed:0)+'곳\n'+
     '등록요청 아이디 종류: '+($('newAccountKind').value||'티모 기본 선택 유지')+' (신규 캠페인만)\n'+jobs.map(j=>j.shortName).join(', ')+'\n'+formatPreview(jobs)+imageInfo+
     '\n주의: 시작 확인 이력만으로 실제 게시 완료나 헤더 이미지 변경 여부를 확인할 수 없습니다.');
  }catch(e){status(e.message,true);}
 });
 async function showJobHistory(metro=false){
  if(busy)return;
  const report=metro?metroStatus:status;
  try{
   const jobs=metro?getMetroJobs():getJobs(),saved=await history();
   const errors=jobs.filter(j=>{
     const rec=jobRecord(saved,j)||{};
     return ['running','review'].includes(rec.status)||(Array.isArray(rec.previousRuns)&&rec.previousRuns.length>0);
   });
   if(!errors.length)return report('선택한 도시에서 이전 실패·중단 이력이 발견되지 않았습니다.');
   const details=errors.map(j=>{
     const item=jobRecord(saved,j)||{};
     const previous=(Array.isArray(item.previousRuns)?item.previousRuns:[]).map((entry,i)=>
       '이전 '+(i+1)+'회 · '+(entry.failedAt||entry.startedAt||'시간 미상')+'\n'+String(entry.error||'중단')).join('\n');
     const current=['running','review'].includes(item.status)
       ?'현재 오류 · '+String(item.error||'진행 도중 중단됨')
       :'현재 상태 · '+(item.status||'미상');
     return (j.phone?j.phone+' · ':'')+j.provinceShort+' '+j.formalName+' · '+(retryClass(item)==='safe'?'저장 전 재시도 가능':retryClass(item)==='resume'?'기존 캠페인 이어서 진행 가능':item.status==='prepared'?'시작 확인':'기존 캠페인 확인 필요')+(item.campaignId?' · ID '+item.campaignId:'')+(item.campaignName?' · '+item.campaignName:'')+(j.metro?' · '+kindLabel(j.accountKind):'')+'\n'+[previous,current].filter(Boolean).join('\n');
   });
   report('이전 실행 진단 ('+errors.length+'곳)\n\n'+details.join('\n\n')+
     '\n\n저장 전 실패와 v0.7.64의 이미지 수량 미확인 중단은 [실패 지역 다시 배포]로 재시도합니다. 나머지 저장 이후 또는 불확실한 기록은 기존 캠페인을 확인해야 합니다.',true);
  }catch(e){report('이전 실패 기록 확인 실패: '+e.message,true);}
 }
 $('batchHistoryDetails').addEventListener('click',()=>showJobHistory());
 $('metroHistory').addEventListener('click',()=>showJobHistory(true));
 $('batchOpenTimo').addEventListener('click',()=>{
  openTimoCampaignList()
    .catch(e=>status('티모 캠페인 목록 열기 실패: '+e.message,true));
 });
 $('batchHistoryReset').addEventListener('click',async()=>{
  if(busy)return;
  try{
   const jobs=getJobs(),saved=await history(),affected=jobs.filter(j=>saved[jobHistoryKey(j)]);
   if(!affected.length)return status('선택한 도시의 기존 이력이 없습니다.');
   if(!confirm('중복 등록 주의!\n\n다음 '+affected.length+'개 도시의 일괄배포 이력을 초기화합니다:\n'+affected.map(j=>j.formalName).join(', ')+
     '\n\n티모에서 기존 캠페인 및 자료 등록 여부를 직접 확인했습니까? 동일 도시가 다시 생성될 수 있습니다.'))return;
   for(const j of affected)delete saved[jobHistoryKey(j)];
   await saveHistory(saved);status('선택 도시 '+affected.length+'곳의 기록을 초기화했습니다. 중복 생성에 주의하세요.');
  }catch(e){status(e.message,true);}
 });
 $('batchPhone').addEventListener('change',()=>{if(busy)return;render();persistHandoff();status(autoMode()?'미노출 목록 JSON 또는 직접 검수한 지역 목록을 불러오세요.':batchPhone()?'번호별 배포: '+batchPhone()+' · 미리보기 확인':'기존 일반 배포 모드');});
 $('handoffFile').addEventListener('change',async e=>{
  if(busy)return;const f=e.target.files?.[0];if(!f)return;
  try{const d=JSON.parse(await f.text());const m=parseHandoffDashboard(d,handoffCatalog(),$('handoffCriterion').value,$('handoffIncludeReview').checked);handoffDashboard=compactDashboard(d);applyHandoff(m,'분석 파일 '+d.generated_at+' · '+$('handoffCriterion').selectedOptions[0].textContent+($('handoffIncludeReview').checked?' · 재확인(0개) 포함':' · 재확인 제외'));}
  catch(err){handoffDashboard=null;applyHandoff(new Map(HANDOFF_PHONES.map(p=>[p,new Set()])),'불러오기 실패 · 대상 없음');status('미노출 파일 오류: '+err.message,true);}finally{e.target.value='';}
 });
 $('handoffCriterion').addEventListener('change',updateHandoffCriteria);
 $('handoffIncludeReview').addEventListener('change',updateHandoffCriteria);
 $('handoffPasteApply').addEventListener('click',()=>{
  if(busy)return;try{
   const rows=handoffCatalog(),m=new Map(HANDOFF_PHONES.map(p=>[p,parseReviewedList($('handoffPaste-'+p).value,rows)]));
   if(![...m.values()].some(s=>s.size))throw Error('검수한 지역 목록을 입력하세요.');
   if(!confirm('붙여넣은 목록은 자동 검색 결과가 아닙니다. 번호·지역·미노출 여부를 직접 확인한 대상만 선택했습니까?'))return;
   handoffDashboard=null;applyHandoff(m,'직접 검수한 지역 목록');
  }catch(e){status('지역 목록 오류: '+e.message,true);}
 });
 for(const id of ['handoffDaily','handoffTotal'])$(id).addEventListener('change',()=>{renderHandoff();persistHandoff();});
 $('phoneCheckAll').addEventListener('click',async()=>{
  if(busy)return;const report=[];
  for(const phone of HANDOFF_PHONES)try{const a=await window.timoBatchBridge.inspectPhone(phone);report.push(phone+' · 헤더 '+a.headers.length+'장 / 오버레이 '+a.overlays.length+'장 · 사용 가능');}catch(e){report.push(phone+' · '+e.message);}
  $('phoneImageStatus').textContent=report.join('\n');
 });
 $('batchStart').addEventListener('click',()=>run(false));
 $('batchRetryFailed').addEventListener('click',()=>run(true));
 $('batchStop').addEventListener('click',()=>{stopRequested=true;status('현재 도시 작업이 끝난 뒤 일괄 처리를 중단합니다.');});
 $('metroStart').addEventListener('click',()=>run(false,true));
 $('metroRetry').addEventListener('click',()=>run(true,true));
 $('metroStop').addEventListener('click',()=>{if(metroRun){stopRequested=true;metroStatus('현재 도시 작업이 끝난 뒤 일괄 처리를 중단합니다.');}});
 for(const id of ['metroTitleCount','metroDailyLimit','metroTotalLimit']){ $(id).addEventListener('input',renderMetroSummary);$(id).addEventListener('change',()=>{renderMetroSummary();persistMetro();}); }
 $('metroAll').addEventListener('click',()=>{if(!busy){metroSelected=new Set(METRO_REGIONS);renderMetro();persistMetro();}});
 $('metroClear').addEventListener('click',()=>{if(!busy){metroSelected.clear();renderMetro();persistMetro();}});
 renderMetro();
 chrome.storage.local.get([POPKEY,MIXKEY,SETKEY,HANDOFF_KEY,METRO_KEY,'timoAutomationSettingsV1']).then(async data=>{
  const pref=data[SETKEY];
  if(pref&&typeof pref==='object'){
   restoreNumeric('batchMinPop',pref.minPopulation,1,99999999);
   restoreNumeric('batchTitleCount',pref.titleCount,1,100);
   restoreNumeric('batchDailyLimit',pref.dailyLimit,1,100000);
   restoreNumeric('batchTotalLimit',pref.totalLimit,1,100000);
   if(PROVINCES[pref.singleProvince])$('batchProvince').value=pref.singleProvince;
   if(pref.singleSelections&&typeof pref.singleSelections==='object'&&!Array.isArray(pref.singleSelections))
    singleSelections=Object.fromEntries(Object.entries(pref.singleSelections)
      .filter(([province,list])=>PROVINCES[province]&&Array.isArray(list))
      .map(([province,list])=>[province,list.filter(v=>typeof v==='string'&&v.startsWith(province+'|'))]));
   if(pref.singleOffices&&typeof pref.singleOffices==='object'&&!Array.isArray(pref.singleOffices))
    singleOffices=Object.fromEntries(Object.entries(pref.singleOffices)
      .filter(([province,office])=>PROVINCES[province]&&OFFICE_URLS[office]));
  }
  const saved=data[POPKEY];
  if(saved&&Array.isArray(saved.entries)&&saved.entries.every(x=>x.province&&x.formalName&&Number.isSafeInteger(x.population))){
   imported=saved;
   if(imported.parserVersion!==POP_PARSER_VERSION){
    let repaired=null;
    if(typeof imported.sourceText==='string'&&imported.sourceText){
     try{repaired={...imported,entries:parsePopulation(imported.sourceText),parserVersion:POP_PARSER_VERSION,reparsedAt:new Date().toISOString()};}catch(e){console.warn('인구 CSV 재집계 실패:',e.message);}
    }
    if(!repaired)repaired=repairOldPopulationCache(imported);
    if(repaired){imported=repaired;await chrome.storage.local.set({[POPKEY]:imported});}
   }
  }
  const mix=data[MIXKEY];
  if(mix&&typeof mix==='object'){
   if(mix.mode==='mixed')$('batchMode').value='mixed';
   if(PROVINCES[mix.province])$('batchMixedProvince').value=mix.province;
   if(Array.isArray(mix.selected))mixedSelected=new Set(mix.selected.filter(x=>typeof x==='string'));
   if(mix.mappings&&typeof mix.mappings==='object'&&!Array.isArray(mix.mappings)){
    mixedMappings=Object.fromEntries(Object.entries(mix.mappings).filter(([key,value])=>PROVINCES[key]&&value&&typeof value==='object'));
   }
  }
  restoreHandoff(data[HANDOFF_KEY]);handoffReady=true;
  render();
  await bodyReady;
  restoreMetro(data);
 }).catch(e=>{status('지역·인구·배포 설정을 불러오지 못했습니다: '+e.message,true);metroStatus('기존 설정 불러오기 실패: '+e.message,true);render();renderMetro();});
}
init();
})();
