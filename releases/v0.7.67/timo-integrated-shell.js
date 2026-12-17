'use strict';
(()=>{
 const tabs={generator:document.getElementById('tabGenerator'),batch:document.getElementById('tabBatch'),metro:document.getElementById('tabMetro'),deploy:document.getElementById('tabDeploy')};
 const gen=document.getElementById('generator'),dep=document.getElementById('deployPanel');
 let active='generator';
 function set(which){
   active=Object.hasOwn(tabs,which)?which:'generator';
   const batch=active==='batch',metro=active==='metro';
   for(const [key,tab] of Object.entries(tabs))tab.setAttribute('aria-selected',String(key===active));
   gen.hidden=active!=='generator';dep.hidden=active==='generator';
   document.getElementById('titleSlots').hidden=gen.hidden;
   // All deployment views share the same iframe, saved settings and file handles.
   try{
     const body=dep.contentDocument?.body;
     if(body){
       body.classList.toggle('batch-view',batch);
       body.classList.toggle('metro-view',metro);
       if(batch){
         const panel=dep.contentDocument.getElementById('timoBatchPanel');
         panel?.classList.remove('tm-folded');
         const toggle=panel?.querySelector(':scope > h2 .tm-toggle');
         if(toggle){toggle.textContent='접기 −';toggle.setAttribute('aria-expanded','true');}
         dep.contentWindow?.postMessage({type:'TIMO_BATCH_OPENED'},location.origin);
       }
       if(metro)dep.contentWindow?.postMessage({type:'TIMO_METRO_OPENED'},location.origin);
     }
   }catch(e){console.warn('TIMO deployment tab:',e.message);}
   try{sessionStorage.setItem('timo-active-panel-v1',active);}catch{}
 }
 for(const [key,tab] of Object.entries(tabs))tab.addEventListener('click',()=>set(key));
 dep.addEventListener('load',()=>set(active));
 gen.addEventListener('load',()=>{
   if(active==='batch'||active==='metro')setTimeout(()=>set(active),1200);
 });
 let initial='generator';
 try{initial=new URLSearchParams(location.search).get('tab')||sessionStorage.getItem('timo-active-panel-v1')||'generator';}catch{}
 set(initial);
})();
