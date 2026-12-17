'use strict';
// Stage the new campaign. The owning integrated runner performs save/confirm/start;
// the one-shot diagnostic entry point still stops before [저장].
(async()=>{
 const safe=(message)=>({ok:false,code:'E_TIMO_STAGE',message});
 function executeWizard(config){
   const errors=[];
   let stage='INIT';
   const norm=x=>String(x||'').replace(/\s+/g,' ').trim();
   const visible=x=>!!x&&!!x.getClientRects().length&&!x.disabled;
   const tick=ms=>new Promise(resolve=>setTimeout(resolve,ms));
   const buttons=label=>[...document.querySelectorAll('button')].filter(b=>norm(b.textContent)===label&&visible(b));
   const oneButton=label=>{
     const all=buttons(label);
     if(all.length!==1)throw Error('E_BUTTON_'+label+' · '+label+' 버튼 '+all.length+'개 발견. 대상 식별 불가');
     return all[0];
   };
   const nativeSet=(element,value)=>{
     const proto=element.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
     const desc=Object.getOwnPropertyDescriptor(proto,'value');
     if(!desc?.set)throw Error('E_INPUT_SET · 입력칸 값을 설정할 수 없습니다');
     desc.set.call(element,String(value));
     element.dispatchEvent(new Event('input',{bubbles:true}));
     element.dispatchEvent(new Event('change',{bubbles:true}));
   };
   const until=async(test,timeout,code)=>{
     const end=Date.now()+timeout;
     while(Date.now()<end){
       const v=test();if(v)return v;
       await tick(250);
     }
     throw Error(code+' · 제한 시간 '+Math.round(timeout/1000)+'초 초과; 화면을 확인하세요');
   };
   const radio=async(name,label)=>{
     const group=[...document.querySelectorAll('input[type=radio][name="'+name+'"]')];
     const matches=group.filter(el=>visible(el.closest('label')||el)
       &&norm(el.closest('label')?.textContent).includes(label)&&!el.disabled);
     if(matches.length!==1)throw Error('E_RADIO_'+name+' · '+label+' 항목이 '+matches.length+'개 발견돼 안전상 중단합니다.');
     if(!matches[0].checked)(matches[0].closest('label')||matches[0]).click();
     await until(()=>matches[0].checked,4500,'E_RADIO_NOT_APPLIED_'+name);
     await tick(280);
   };
   // Use the explicit heading and four exact account titles, never a radio index.
   const accountLabels=['생성1년','첫글1년','1년미만','실명'];
   const accountKind=config.accountKind??'';
   const compact=t=>norm(t).replace(/\s+/g,'');
   const accountTitle=t=>compact(t).replace(/^\*/, '');
   const accountHeading=()=>[...document.querySelectorAll('label,span,div,p,strong,h1,h2,h3,h4,legend')]
     .filter(el=>visible(el)&&accountTitle(el.textContent)==='등록요청아이디종류'&&
       ![...el.children].some(child=>accountTitle(child.textContent)==='등록요청아이디종류'));
   const accountTitles=(scope,title)=>[...scope.querySelectorAll('label,span,div,p,strong,b,h4,h5,button')]
     .filter(el=>visible(el)&&compact(el.textContent)===title&&
       ![...el.children].some(child=>compact(child.textContent)===title));
   const locateAccountGroup=()=>{
     const headings=accountHeading();
     if(headings.length!==1)return null;
     for(let scope=headings[0].parentElement,depth=0;scope&&depth<10;scope=scope.parentElement,depth++){
       if(scope===document.body||scope===document.documentElement)break;
       const groups=accountLabels.map(title=>accountTitles(scope,title));
       if(groups.some(g=>g.length!==1))continue;
       const allTitles=groups.map(g=>g[0]);
       const controls=allTitles.map(titleNode=>{
         for(let node=titleNode;node&&node!==scope;node=node.parentElement){
           if(allTitles.some(other=>other!==titleNode&&node.contains(other)))break;
           const native=[...(node.matches('input[type="radio"]')?[node]:[]),...node.querySelectorAll('input[type="radio"]')];
           if(node.matches('label')&&node.control?.matches('input[type="radio"]'))native.push(node.control);
           const distinct=[...new Set(native)].filter(el=>scope.contains(el));
           if(distinct.length===1)return {titleNode,control:distinct[0],clickTarget:node.matches('label')?node:distinct[0]};
           if(distinct.length>1)return null;
           const roles=[...(node.matches('[role="radio"]')?[node]:[]),...node.querySelectorAll('[role="radio"]')];
           if(roles.length===1)return {titleNode,control:roles[0],clickTarget:roles[0]};
           if(roles.length>1)return null;
         }
         return null;
       });
       if(controls.every(Boolean)&&new Set(controls.map(o=>o.control)).size===4)
         return controls;
     }
     return null;
   };
   const isAccountChecked=el=>el.matches('input[type="radio"]')?el.checked===true:el.getAttribute('aria-checked')==='true';
   let accountApplied=false;
   const applyAccountKind=async(final=false)=>{
     if(!accountKind)return;
     if(!accountLabels.includes(accountKind))throw Error('E_ACCOUNT_KIND_CONFIG · 지원하지 않는 아이디 종류: '+accountKind);
     if(!accountHeading().length){
       if(final&&!accountApplied)await until(()=>accountHeading().length>0,5000,'E_ACCOUNT_KIND_FIELD');
       else return;
     }
     const previousStage=stage;
     stage='등록요청 아이디 종류 선택';
     const options=await until(locateAccountGroup,5000,'E_ACCOUNT_KIND_FIELD');
     const index=accountLabels.indexOf(accountKind),chosen=options[index];
     if(!chosen||chosen.control.disabled||chosen.control.getAttribute('aria-disabled')==='true'||chosen.control.closest('[aria-disabled="true"]'))
       throw Error('E_ACCOUNT_KIND_UNAVAILABLE · '+accountKind+' 선택 불가. 다른 종류로 변경하지 않았습니다.');
     if(!isAccountChecked(chosen.control))chosen.clickTarget.click();
     const verified=()=>{const live=locateAccountGroup();return !!live&&live.every((x,i)=>isAccountChecked(x.control)===(i===index));};
     await until(verified,5000,'E_ACCOUNT_KIND_NOT_APPLIED');
     await tick(300);
     if(!verified())throw Error('E_ACCOUNT_KIND_NOT_APPLIED · '+accountKind+' 선택 상태가 유지되지 않았습니다.');
     accountApplied=true;
     stage=previousStage;
   };
   // Identify the banned-word field by its visible heading, never positional indexes.
   const findBannedInput=()=>{
     const headings=[...document.querySelectorAll('label,span,div,p,strong,h3,h4')].filter(el=>
       norm(el.textContent)==='포함되면 안되는 금지어' &&
       ![...el.children].some(child=>norm(child.textContent)==='포함되면 안되는 금지어'));
     for(const heading of headings){
       let node=heading;
       for(let depth=0;node&&depth<8;depth++,node=node.parentElement){
         const inputs=[...node.querySelectorAll('input:not([type=file]):not([type=hidden]):not([type=search]),textarea')]
           .filter(el=>visible(el)&&el.placeholder!=='https://example.com');
         if(inputs.length===1)return inputs[0];
       }
     }
     return null;
   };
   const blankTextCandidates=()=>[...document.querySelectorAll('input[type="text"],textarea')].filter(el=>
     visible(el)&&el.id!=='dailyLimit'&&el.id!=='postLimit'&&el.id!=='keyword'&&
     !el.name&&el.placeholder!=='https://example.com'&&el.placeholder!=='예) 맛집, 분위기'&&
     el.placeholder!=='검색어'&&el.placeholder!=='https://m.place.naver.com/...');
   const findTitleRequiredTextField=()=>{
     const uploads=[...document.querySelectorAll('input[type="file"]')].filter(el=>
       norm(el.closest('label')?.textContent).includes('제목 내 필수 기재될 텍스트'));
     for(const upload of uploads){
       for(let node=upload.parentElement,depth=0;node&&depth<8;depth++,node=node.parentElement){
         const candidates=blankTextCandidates().filter(el=>node.contains(el));
         if(candidates.length===1)return candidates[0];
       }
     }
     return null;
   };
   const findBlogBottomTagField=()=>{
     // Preferred path: use the visible TiMO label when the rendered DOM exposes it.
     const rx=/^(?:블로그\s*)?하단\s*(?:태그|테그)$/;
     const headings=[...document.querySelectorAll('label,span,div,p,strong,h3,h4')].filter(el=>{
       if(!visible(el)||!rx.test(norm(el.textContent)))return false;
       return ![...el.children].some(child=>rx.test(norm(child.textContent)));
     });
     const matches=[];
     for(const heading of headings){
       let node=heading;
       for(let depth=0;node&&depth<7;depth++,node=node.parentElement){
         const inputs=blankTextCandidates().filter(el=>node.contains(el));
         if(inputs.length===1){matches.push({input:inputs[0],scope:node,mode:'label'});break;}
       }
     }
     const unique=[...new Map(matches.map(x=>[x.input,x])).values()];
     if(unique.length===1)return unique[0];

     // Fallback for the current TiMO form: its form map exposes three unlabeled
     // text controls after the radio options. Exclude the known banned-word
     // field and the title-required-text field; the remaining unique field is
     // the blog bottom-tag control.
     const banned=findBannedInput();
     const titleRequired=findTitleRequiredTextField();
     const candidates=blankTextCandidates().filter(el=>el!==banned&&el!==titleRequired);
     if(candidates.length!==1)return null;
     const input=candidates[0];
     let scope=input.parentElement;
     for(let depth=0;scope&&depth<5;depth++,scope=scope.parentElement){
       const local=blankTextCandidates().filter(el=>scope.contains(el));
       if(local.length===1)break;
     }
     return {input,scope:scope||input.parentElement,mode:'structural'};
   };
   const openAdditionalOptionsForTags=async()=>{
     let found=findBlogBottomTagField();
     if(found)return found;
     const triggers=[...document.querySelectorAll('button,[role="button"],summary')].filter(el=>
       visible(el)&&/추가\s*옵션/.test(norm(el.textContent)));
     if(triggers.length===1){
       triggers[0].click();
       await tick(350);
       found=findBlogBottomTagField();
     }
     return found;
   };
   const applyBlogBottomTags=async(words)=>{
     const list=[...new Set((words||[]).map(x=>String(x||'').trim()).filter(Boolean))];
     if(!list.length)return 0;
     const found=await openAdditionalOptionsForTags();
     if(!found)
       throw Error('E_BOTTOM_TAG_FIELD · 블로그 하단 태그 입력칸을 식별하지 못했습니다. 최신 FORM MAP이 필요합니다.');
     let {input}=found;

     const findTagArea=target=>{
       let fallback=null;
       for(let node=target?.parentElement,depth=0;node&&depth<10;depth++,node=node.parentElement){
         const text=norm(node.innerText||node.textContent||'');
         if(!text.includes('블로그 하단'))continue;
         if(!fallback)fallback=node;
         const clears=[...node.querySelectorAll('button,[role="button"]')].filter(btn=>visible(btn)&&norm(btn.textContent)==='비우기');
         if(clears.length===1)return node;
       }
       return fallback;
     };
     const cleanChip=text=>norm(text).replace(/[×✕✖❌xX]\s*$/,'').trim();
     const chipTextsInArea=area=>{
       if(!area)return [];
       const out=[];
       for(const el of area.querySelectorAll('button,span,li,div')){
         if(!visible(el))continue;
         const raw=norm(el.innerText||el.textContent||'');
         if(!raw||raw.length>80)continue;
         const hasClose=/[×✕✖❌]\s*$/.test(raw)||
           [...el.querySelectorAll('button,[role="button"],span')].some(child=>/^[×✕✖❌xX]$/.test(norm(child.textContent)));
         if(!hasClose)continue;
         const cleaned=cleanChip(raw);
         if(cleaned&&cleaned!=='비우기')out.push(cleaned);
       }
       return [...new Set(out)];
     };
     const exactChipExists=(word,area=findTagArea(input))=>chipTextsInArea(area).includes(word);
     const allExpectedChips=()=>{
       const area=findTagArea(input);
       const chips=chipTextsInArea(area);
       return list.every(word=>chips.includes(word));
     };

     // Always clear the actual bottom-tag section before inserting current keywords.
     // TiMO renders this "비우기" control as different element types depending
     // on build, so find the nearest visible exact-text control by geometry.
     const nearestBottomTagClear=target=>{
       const tr=target.getBoundingClientRect();
       const tx=(tr.left+tr.right)/2,ty=(tr.top+tr.bottom)/2;
       const nodes=[...document.querySelectorAll('button,[role="button"],a,span,div,label')].filter(el=>{
         if(!visible(el)||norm(el.textContent)!=='비우기')return false;
         if([...el.children].some(child=>norm(child.textContent)==='비우기'))return false;
         // Never select the title-required-text Excel clear control.
         for(let p=el.parentElement,depth=0;p&&depth<6;depth++,p=p.parentElement){
           const txt=norm(p.innerText||p.textContent||'');
           if(txt.includes('제목 내 필수 기재될 텍스트'))return false;
           if(p.querySelector?.('input[type="file"][accept*=".xls"]'))return false;
         }
         const r=el.getBoundingClientRect();
         const cx=(r.left+r.right)/2,cy=(r.top+r.bottom)/2;
         const dy=cy-ty;
         // Bottom-tag clear is in the section header just above the tag input.
         if(dy>80||dy<-220)return false;
         el.__timoClearDistance=Math.hypot(cx-tx,dy*2);
         return true;
       });
       nodes.sort((a,b)=>(a.__timoClearDistance||Infinity)-(b.__timoClearDistance||Infinity));
       return nodes[0]||null;
     };

     let area=findTagArea(input);

     const findTagComponent=target=>{
       for(let node=target?.parentElement,depth=0;node&&depth<7;depth++,node=node.parentElement){
         const textInputs=[...node.querySelectorAll('input[type="text"],textarea')].filter(el=>visible(el));
         if(textInputs.length!==1||textInputs[0]!==target)continue;
         const closeButtons=[...node.querySelectorAll('button,[role="button"]')].filter(btn=>{
           if(!visible(btn))return false;
           const label=norm(btn.textContent);
           if(label&& !/^[×✕✖❌xX]$/.test(label))return false;
           const r=btn.getBoundingClientRect();
           return r.width<=48&&r.height<=48;
         });
         if(closeButtons.length)return node;
       }
       return null;
     };
     const tagCloseButtons=target=>{
       const component=findTagComponent(target);
       if(!component)return [];
       return [...component.querySelectorAll('button,[role="button"]')].filter(btn=>{
         if(!visible(btn))return false;
         const label=norm(btn.textContent);
         if(label&& !/^[×✕✖❌xX]$/.test(label))return false;
         const r=btn.getBoundingClientRect();
         return r.width<=48&&r.height<=48;
       });
     };
     const clearBottomTags=async()=>{
       // Preferred: structural clear using the exact tag component found from
       // the already-identified bottom-tag input. Current TiMO exposes each tag
       // as an unlabeled close button in this component.
       for(let guard=0;guard<80;guard++){
         const live=findBlogBottomTagField();
         if(live?.input)input=live.input;
         const closes=tagCloseButtons(input);
         if(!closes.length)break;
         closes[0].click();
         await tick(110);
       }
       const live=findBlogBottomTagField();
       if(live?.input)input=live.input;
       area=findTagArea(input)||area;
       if(String(input?.value||'').trim())nativeSet(input,'');
       await tick(180);
       const leftovers=tagCloseButtons(input);
       if(leftovers.length)
         throw Error('E_BOTTOM_TAG_CLEAR · 하단 해시태그 X 버튼 '+leftovers.length+'개가 아직 남아 있습니다.');
     };
     await clearBottomTags();

     const sendKey=(target,key,code,keyCode)=>{
       target.focus();
       target.dispatchEvent(new KeyboardEvent('keydown',{key,code,keyCode,which:keyCode,bubbles:true,cancelable:true}));
       target.dispatchEvent(new KeyboardEvent('keypress',{key,code,keyCode,which:keyCode,bubbles:true,cancelable:true}));
       target.dispatchEvent(new KeyboardEvent('keyup',{key,code,keyCode,which:keyCode,bubbles:true,cancelable:true}));
     };
     const currentChipCount=()=>{
       const live=findBlogBottomTagField();
       if(live?.input)input=live.input;
       return tagCloseButtons(input).length;
     };

     // Commit one hashtag at a time. TiMO's controlled tag input does not
     // reliably tokenize a whole comma-separated string after the list is cleared.
     for(let index=0;index<list.length;index++){
       const word=list[index];
       const live=findBlogBottomTagField();
       if(live?.input)input=live.input;
       const before=currentChipCount();

       nativeSet(input,word);
       await tick(80);
       sendKey(input,'Enter','Enter',13);
       await tick(260);

       let after=currentChipCount();
       if(after<=before){
         const live2=findBlogBottomTagField();
         if(live2?.input)input=live2.input;
         nativeSet(input,word);
         await tick(60);
         sendKey(input,',','Comma',188);
         await tick(260);
         after=currentChipCount();
       }

       if(after<=before){
         const live3=findBlogBottomTagField();
         if(live3?.input)input=live3.input;
         nativeSet(input,word+',');
         input.dispatchEvent(new Event('change',{bubbles:true}));
         input.blur();
         await tick(300);
         after=currentChipCount();
       }

       if(after<=before)
         throw Error('E_BOTTOM_TAG_ITEM · '+(index+1)+'/'+list.length+'번째 하단 태그 확정 실패: '+word);
     }

     const finalChipCount=currentChipCount();
     if(finalChipCount!==list.length)
       throw Error('E_BOTTOM_TAG_COUNT · 하단 태그 '+finalChipCount+'개가 등록되었습니다. 예상 '+list.length+'개와 다릅니다.');
     return list.length;   };
   const leafByExactText=(value)=>{
     const found=[...document.querySelectorAll('label,span,div,p,button,strong')].filter(el=>{
       if(!visible(el)||norm(el.textContent)!==value)return false;
       return ![...el.children].some(child=>norm(child.textContent)===value);
     });
     if(found.length!==1)throw Error('E_LABEL_AMBIGUOUS · "'+value+'" 표시를 '+found.length+'개 발견했습니다.');
     return found[0];
   };
   // TiMO campaign choices in the first modal were not exposed as radio
   // fields in the earlier structural capture. Do not infer selection merely
   // from a click: inspect its actual selected state and fail if unknown.
   const selectNewCampaign=async()=>{
     // Older TiMO forms have an explicit "신규 캠페인" option.
     // Keep this previously verified selection route unchanged.
     const exactNewChoices=[...document.querySelectorAll('label,span,div,p,button,strong')].filter(el=>{
       if(!visible(el)||norm(el.textContent)!=='신규 캠페인')return false;
       return ![...el.children].some(child=>norm(child.textContent)==='신규 캠페인');
     });
     if(exactNewChoices.length>1)
       throw Error('E_NEW_CAMPAIGN_AMBIGUOUS · 신규 캠페인 선택 항목이 여러 개 있습니다.');
     if(exactNewChoices.length===1){
       const leaf=exactNewChoices[0];
       const control=leaf.closest('label,button,[role="radio"]')||leaf.parentElement;
       if(!control)throw Error('E_NEW_CAMPAIGN_CONTROL · 신규 캠페인 선택 요소를 찾지 못했습니다.');
       const isChosen=()=>{
         // Inspect ONLY the new-campaign control, not a shared old/new parent.
         for(const node of [leaf,control]){
           if(node.matches?.('[role="radio"][aria-checked="true"],[aria-selected="true"],[data-state="checked"],.ant-radio-checked'))
             return true;
           if(node.querySelector?.('input[type="radio"]:checked,[role="radio"][aria-checked="true"],.ant-radio-checked,[data-state="checked"]'))
             return true;
         }
         return false;
       };
       if(!isChosen())control.click();
       await tick(400);
       if(!isChosen())
         throw Error('E_NEW_CAMPAIGN_UNVERIFIED · 신규 캠페인 선택 여부를 화면 구조로 확인하지 못했습니다. 기존 캠페인을 재사용하지 않도록 진행을 멈췄습니다.');
       return;
     }

     // 2026-10-27 form-map variant: lookup results contain "플레이스명 [신규]"
     // with an editable campaign name, rather than a separate new-campaign radio.
     // Act only on a UNIQUE [신규] entry, never choose an existing campaign.
     const newLabel=/\[\s*신규\s*\]$/;
     const newEntries=[...document.querySelectorAll('div,label,button,[role="option"],[role="radio"]')].filter(el=>{
       if(!visible(el)||!newLabel.test(norm(el.textContent)))return false;
       return ![...el.children].some(child=>newLabel.test(norm(child.textContent)));
     });
     if(newEntries.length!==1)
       throw Error('E_NEW_CAMPAIGN_OPTION · [신규] 플레이스 선택 항목이 '+newEntries.length+'개입니다. 다른 캠페인에 자료를 입력하지 않도록 중단합니다.');
     newEntries[0].click();
     await tick(450);
     const input=findCampaignNameField();
     if(!input?.isConnected||!visible(input)||input.readOnly)
       throw Error('E_NEW_CAMPAIGN_NAME_FIELD · [신규] 선택 후 캠페인명 입력칸을 확인하지 못했습니다. 다음 단계로 넘어가지 않았습니다.');
   };
   const findCampaignNameField=()=>{
     const targetLabel=[...document.querySelectorAll('label,span,div,p')].filter(el=>
       visible(el)&&norm(el.textContent)==='캠페인 명'&&
       ![...el.children].some(child=>norm(child.textContent)==='캠페인 명'));
     for(const label of targetLabel){
       for(let node=label,depth=0;node&&depth<4;depth++,node=node.parentElement){
         const choices=[...node.querySelectorAll('input[type="text"]')].filter(el=>
           visible(el)&&el.placeholder!=='https://m.place.naver.com/...'&&el.id!=='keyword');
         if(choices.length===1)return choices[0];
       }
     }
     // Fallback to exact previously observed structure: when the first modal
     // is open, only one other editable text field (the campaign name) exists.
     const candidates=[...document.querySelectorAll('input[type="text"]')].filter(el=>
       visible(el)&&el.placeholder!=='https://m.place.naver.com/...'&&
       el.placeholder!=='검색어'&&el.id!=='keyword');
     if(candidates.length===1)return candidates[0];
     throw Error('E_CAMPAIGN_NAME_FIELD · 캠페인명 입력칸을 유일하게 확인할 수 없습니다 ('+candidates.length+'개).');
   };
   const outcome=(code,message,details={})=>({ok:code==='STAGED',code,message,stage,details});
   const run=async()=>{
     if(location.hostname!=='xn--v52b175b.site'&&location.hostname!=='www.xn--v52b175b.site')
       throw Error('E_HOST · 티모 사이트가 아닙니다');
     if(location.pathname!=='/posts/places')
       throw Error('E_PATH · 티모 플레이스 배포 목록(/posts/places)에서 시작해야 합니다');
     stage='신규 등록 열기';
     await until(()=>buttons('등록').length===1,12000,'E_REGISTER_BUTTON');
     oneButton('등록').click();
     const urlInput=await until(()=>[...document.querySelectorAll('input')].find(x=>x.placeholder==='https://m.place.naver.com/...'&&visible(x)),8000,'E_PLACE_INPUT');
     stage='플레이스 주소 조회';
     const placeInput=()=>[...document.querySelectorAll('input')].filter(x=>x.placeholder==='https://m.place.naver.com/...'&&x.getClientRects().length);
     const lookupReady=()=>buttons('플레이스 주소 추가등록').length===1&&[...document.querySelectorAll('input')].some(x=>x.placeholder==='https://m.place.naver.com/...'&&x.disabled&&x.value===config.placeUrl);
     const addressError=t=>/(잘못된\s*(?:플레이스\s*)?(?:주소|URL)|(?:주소|URL)(?:가|이)?\s*(?:잘못|유효하지)|유효하지\s*않은\s*(?:플레이스\s*)?(?:주소|URL)|플레이스\s*(?:주소|URL)(?:를|을)?\s*확인)/i.test(t);
     const dismissLookupError=()=>{
       const panels=[...document.querySelectorAll('[role="alertdialog"],[role="dialog"],[aria-modal="true"],.swal2-popup,.ant-modal,.modal-dialog')].filter(el=>el.getClientRects().length&&addressError(norm(el.textContent)));
       const leaf=panels.filter(el=>!panels.some(other=>other!==el&&el.contains(other)));
       if(leaf.length===0)return false;
       if(leaf.length!==1)throw Error('E_PLACE_DIALOG · 주소 오류 확인창이 여러 개 표시되었습니다.');
       const panel=leaf[0],controls=[...panel.querySelectorAll('button,[role="button"]')].filter(el=>visible(el)&&norm(el.textContent)==='확인'&&el.getAttribute('aria-disabled')!=='true');
       if(controls.length!==1)return false;
       controls[0].click();return true;
     };
     let lookupOK=false,lookupReason='조회 결과 미반영';
     document.documentElement.setAttribute('data-timo-place-lookup','active');
     try{
       for(let attempt=1;attempt<=10&&!lookupOK;attempt++){
         if(lookupReady()){lookupOK=true;break;}
         const live=await until(()=>placeInput().length===1&&visible(placeInput()[0])&&buttons('조회').length===1?placeInput()[0]:null,5000,'E_PLACE_RETRY_READY');
         if(live.value!==config.placeUrl)nativeSet(live,config.placeUrl);
         await tick(250);
         const fields=placeInput();
         if(fields.length!==1||fields[0].value!==config.placeUrl)throw Error('E_PLACE_VALUE · URL 입력값이 일치하지 않습니다');
         document.documentElement.removeAttribute('data-timo-place-lookup-error');
         oneButton('조회').click();
         const deadline=Date.now()+16000;
         for(;Date.now()<deadline;){
           if(dismissLookupError()||document.documentElement.hasAttribute('data-timo-place-lookup-error')){
             lookupReason='티모 주소 오류 응답';break;
           }
           if(lookupReady()){lookupOK=true;break;}
           await tick(250);
         }
         if(!lookupOK&&attempt<10)await tick(Math.min(1000*attempt,3000));
       }
     }finally{
       document.documentElement.removeAttribute('data-timo-place-lookup');
       document.documentElement.removeAttribute('data-timo-place-lookup-error');
     }
     if(!lookupOK)throw Error('E_PLACE_LOOKUP · 동일 주소 최대 10회 조회 실패 · '+lookupReason+' · '+config.placeUrl);
     stage='신규 캠페인 선택';
     await selectNewCampaign();
     stage='캠페인명 자동입력';
     const campaignName=String(config.campaignName||'').trim();
     if(!/^[가-힣a-zA-Z0-9_\-]+$/.test(campaignName)||campaignName.length>85)
       throw Error('E_CAMPAIGN_NAME_CONFIG · 캠페인명 형식을 확인하세요.');
     // TiMO is a controlled UI: input/change events can replace the input
     // node synchronously. Never judge the detached old element's value.
     // Reacquire the live named field, and require stability after blur.
     let observed='',match=false;
     for(let attempt=1;attempt<=2&&!match;attempt++){
       let live=findCampaignNameField();
       if(!live.isConnected)throw Error('E_CAMPAIGN_NAME_MISSING · 현재 캠페인명 입력칸이 화면에서 사라졌습니다.');
       if(live.value!==campaignName){
         live.focus();
         nativeSet(live,campaignName);
       }
       live.blur();
       // Wait for React-controlled re-render, without clicking Next yet.
       await tick(450);
       let refreshed=findCampaignNameField();
       observed=String(refreshed.value||'');
       if(observed===campaignName){
         await tick(450);
         refreshed=findCampaignNameField();
         observed=String(refreshed.value||'');
         match=observed===campaignName&&refreshed.isConnected;
       }
     }
     if(!match){
       const expected=JSON.stringify(campaignName);
       const actual=JSON.stringify(observed);
       throw Error('E_CAMPAIGN_NAME_VALUE · 티모 캠페인명이 일치하지 않습니다. 기대값 '+expected+
         ' ('+[...campaignName].length+'자), 화면값 '+actual+' ('+[...observed].length+'자). 다음 단계로 넘어가지 않았습니다.');
     }
     await applyAccountKind();
     stage='등록 2단계 열기';
     oneButton('다음').click();
     await until(()=>[...document.querySelectorAll('input[name=genType]')].some(x=>!x.disabled),11000,'E_STEP2');
     stage='등록 2단계 설정';
     if(config.type)await radio('type',config.type);
     if(config.genType)await radio('genType',config.genType);
     if(config.keywords?.length){
       const targets=[...document.querySelectorAll('input')].filter(x=>x.placeholder==='예) 맛집, 분위기'&&visible(x));
       if(targets.length!==1)throw Error('E_KEYWORD_FIELD · 생성 키워드 입력칸을 유일하게 찾을 수 없습니다 ('+targets.length+'개)');
       const keywordInput=targets[0];
       // The selected keyword groups + current region are the authoritative
       // set for this new campaign. TiMO may preload chips from the prior run,
       // so reset only this generation-keyword field before applying the set.
       let clearButton=null,scope=keywordInput.parentElement;
       for(let depth=0;scope&&depth<7;depth++,scope=scope.parentElement){
         const found=[...scope.querySelectorAll('button')].filter(b=>visible(b)&&norm(b.textContent)==='비우기');
         if(found.length===1){clearButton=found[0];break;}
       }
       if(!clearButton)throw Error('E_KEYWORD_CLEAR · 생성시 포함할 키워드의 비우기 버튼을 찾지 못했습니다. 기존 키워드에 덧붙이지 않도록 중단합니다.');
       clearButton.click();await tick(350);
       // One plain comma-separated text input; never submit the form.
       nativeSet(keywordInput,config.keywords.join(', '));
       // TIMO converts comma-separated items into chips but can leave the
       // final item as free text. Commit it explicitly before the Next step.
       await tick(350);
       if(keywordInput.value.trim()){
         keywordInput.focus();
         keywordInput.dispatchEvent(new KeyboardEvent('keydown',{
           key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true
         }));
         keywordInput.dispatchEvent(new KeyboardEvent('keyup',{
           key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true
         }));
         await until(()=>!keywordInput.value.trim(),4500,'E_KEYWORD_UNCOMMITTED');
       }
       // A cleared input is a useful progress signal; the actual chip list
       // remains subject to visual verification on the staging page.
     }
     await applyAccountKind();
     stage='등록 3단계 열기';
     oneButton('다음').click();
     await until(()=>document.getElementById('dailyLimit')&&[...document.querySelectorAll('input[name=autoRun]')].length>=2,8000,'E_STEP3');
     stage='등록 3단계 설정';
     // No automatic start or publish.
     await radio('autoRun','수동 시작');
     // In integrated/region-batch automatic deployments, explicitly choose
     // automatic publishing; the site's remembered default can be review-only.
     // Fail before [저장] if the requested choice cannot be verified.
     if(config.autoPublish)await radio('autoPublish',config.autoPublish);
     const quota=Number(config.titleCount??config.uniqueComplexCount);
     const dayQuota=String(config.dailyLimit??'').trim();
     const totalQuota=String(config.postLimit??'').trim();
     if(!Number.isSafeInteger(quota)||quota<=0||quota>100000 ||
       !/^\d+$/.test(dayQuota)||+dayQuota<1||+dayQuota>100000 ||
       !/^\d+$/.test(totalQuota)||+totalQuota<1||+totalQuota>100000)
       throw Error('E_QUOTA_CONFIG · 하루/전체 제한은 각각 1~100000 정수로 입력해야 합니다.');
     const daily=document.getElementById('dailyLimit');
     const total=document.getElementById('postLimit');
     if(!visible(daily)||!visible(total))
       throw Error('E_QUOTA_FIELD · 하루 제한 또는 전체 제한 입력칸을 찾을 수 없습니다.');
     nativeSet(daily,dayQuota);
     nativeSet(total,totalQuota);
     await tick(300);
     if(daily.value!==dayQuota||total.value!==totalQuota)
       throw Error('E_QUOTA_NOT_APPLIED · 지정한 하루 제한 '+dayQuota+' / 전체 제한 '+totalQuota+' 값을 적용하지 못했습니다.');
     stage='추가 옵션 · 블로그 하단 태그 자동입력';
     const blogBottomTags=Array.isArray(config.bottomTags)?config.bottomTags:config.keywords;
     const bottomTagCount=await applyBlogBottomTags(blogBottomTags);
     const otherUrls=[...new Set((Array.isArray(config.otherUrls)?config.otherUrls:(config.otherUrl?[config.otherUrl]:[]))
       .map(x=>String(x||'').trim()).filter(Boolean))];
     if(otherUrls.length){
       stage='기타 URL 입력';
       const findUrlInput=()=>{
         const inputs=[...document.querySelectorAll('input')].filter(x=>x.placeholder==='https://example.com'&&visible(x));
         return inputs.length===1?inputs[0]:null;
       };
       const findUrlSection=()=>{
         const input=findUrlInput();
         if(input){
           for(let node=input.parentElement,depth=0;node&&depth<8;depth++,node=node.parentElement){
             if(norm(node.innerText||node.textContent||'').includes('기타 URL'))return node;
           }
         }
         return null;
       };
       const deleteExistingUrls=async()=>{
         // Best effort only. URL handling must never stop the integrated flow.
         for(let guard=0;guard<20;guard++){
           const scope=findUrlSection();
           if(!scope)break;
           const dels=[...scope.querySelectorAll('button,[role="button"]')]
             .filter(btn=>visible(btn)&&norm(btn.textContent)==='삭제');
           if(!dels.length)break;
           dels[0].click();
           await tick(160);
         }
       };
       const localAddButton=input=>{
         const ir=input.getBoundingClientRect();
         const candidates=[...document.querySelectorAll('button,[role="button"],span')].filter(el=>{
           if(!visible(el)||el.contains(input)||input.contains?.(el))return false;
           const label=norm(el.textContent);
           if(['저장','이전','삭제','비우기','다음','등록','조회'].includes(label))return false;
           const r=el.getBoundingClientRect();
           const hasIcon=!!el.querySelector?.('svg');
           const looksCheck=/^[✓✔]$/.test(label);
           const nearRight=r.left>=ir.right-90&&r.right<=ir.right+100&&
             Math.abs(((r.top+r.bottom)/2)-((ir.top+ir.bottom)/2))<45;
           return (hasIcon||looksCheck)&&nearRight;
         });
         const unique=[...new Set(candidates.map(el=>el.closest('button,[role="button"]')||el))].filter(visible);
         return unique.length===1?unique[0]:null;
       };
       const pressEnter=input=>{
         input.focus();
         input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
         input.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));
       };

       await deleteExistingUrls();

       for(let index=0;index<otherUrls.length;index++){
         stage='기타 URL '+(index+1)+'/'+otherUrls.length+' 입력';
         let entry=findUrlInput();
         if(!entry)break; // 5개 한도 등으로 입력칸이 사라지면 그대로 다음 단계로 진행.

         const url=otherUrls[index];
         entry.focus();
         nativeSet(entry,url);
         await tick(180);

         const add=localAddButton(entry);
         if(add){
           add.click();
           await tick(420);
           continue;
         }

         // Fallbacks are also best-effort. No URL result verification.
         pressEnter(entry);
         await tick(350);
         entry=findUrlInput();
         if(entry&&String(entry.value||'').trim()){
           entry.dispatchEvent(new Event('change',{bubbles:true}));
           entry.blur();
           await tick(250);
         }
       }

       // Deliberately do not verify URL count or values.
       // Continue directly to the next campaign-setting step.
     }
     // "대출", "이자" are fixed excluded words, not title keywords.
     // Never claim completion if this sensitive setting cannot be found.
     stage='금지어 자동입력';
     const banned=findBannedInput();
     if(!banned)throw Error('E_BANNED_FIELD · 금지어 입력칸을 찾지 못했습니다. 금지어 대출·이자가 비어 있는 상태입니다.');
     // TIMO's tag input commits the text before each comma. Ending the
     // sequence with a comma ensures neither last keyword remains pending.
     nativeSet(banned,'대출, 이자,');
     await tick(500);
     const committed=()=>{
       let parent=banned.parentElement;
       for(let depth=0;parent&&depth<5;depth++,parent=parent.parentElement){
         const text=norm(parent.textContent);
         if(text.includes('대출')&&text.includes('이자')&&!banned.value.trim())return true;
       }
       return false;
     };
     await until(committed,4000,'E_BANNED_UNCOMMITTED');
     await applyAccountKind(true);
     stage='저장 직전 대기';
     if(buttons('저장').length!==1)throw Error('E_SAVE_READY · 저장 버튼을 확인할 수 없습니다');
     // This routine has no .click() on [저장] or [진행].
     return outcome('STAGED',config.autoContinue?'등록 설정 입력 완료 · 통합 자동 실행이 저장과 다음 단계로 이어집니다.':'새 배포 설정 3단계까지 이동했습니다. 화면을 검토하고 티모 [저장] 버튼을 직접 누르세요.',
       {placeUrl:config.placeUrl,campaignName:config.campaignName,newCampaignVerified:true,keywords:config.keywords.length,bottomTags:bottomTagCount,otherUrls:otherUrls.length,genType:config.genType||'기존선택 유지',type:config.type||'기존선택 유지',accountKind:accountApplied?accountKind:'',autoRun:'수동 시작',autoPublish:config.autoPublish||'사이트 선택 유지(미확인)',excluded:['대출','이자'],titleCount:quota,uniqueComplexCount:config.uniqueComplexCount??null,dailyLimit:Number(dayQuota),postLimit:Number(totalQuota),saved:false});
   };
   return run().catch(e=>outcome('E_STAGE_FAILED',e.message,{saved:false}));
 }
 let result,autoContinuation=false;
 try{
   const stored=await chrome.storage.local.get('timoNewCampaignPendingV1');
   const config=stored.timoNewCampaignPendingV1;
   autoContinuation=config?.autoContinue===true;
   if(!config||typeof config!=='object'||!config.placeUrl)
     throw Error('E_CONFIG · 신규 배포 실행 설정이 없습니다. 생성기에서 다시 시작하세요.');
   result=await executeWizard(config);
 }catch(e){result=safe(e.message);}
 // In integrated/batch mode a successful STAGED result is an internal checkpoint,
 // not a manual action. Suppress the misleading stop banner. Errors remain visible.
 if(result.ok&&result.code==='STAGED'&&autoContinuation){
   document.getElementById('timo-wizard-status-058')?.remove();
   return result;
 }
 // Reflect diagnostic and error results in the actual TiMO browser tab.
 try{
   document.getElementById('timo-wizard-status-058')?.remove();
   const banner=document.createElement('div');
   banner.id='timo-wizard-status-058';
   banner.setAttribute('role','status');
   banner.style.cssText=[
     'position:fixed','bottom:18px','right:18px','max-width:420px',
     'z-index:2147483647','padding:14px 16px','border-radius:10px',
     'box-shadow:0 7px 22px #182d4566','font:13px/1.65 system-ui,sans-serif',
     'white-space:pre-wrap','overflow-wrap:anywhere','color:#152b49',
     'background:'+(result.ok?'#e8f5ee':'#fff0e9'),
     'border:1px solid '+(result.ok?'#69a487':'#d69473')
   ].join(';');
   const header=document.createElement('strong');
   header.textContent=result.ok?'신규 배포 설정 확인 단계':'자동등록 입력 중단';
   const close=document.createElement('button');
   close.type='button';close.textContent='닫기 ×';
   close.style.cssText='float:right;border:1px solid #ccd6e3;border-radius:5px;padding:3px 7px;background:#fff;cursor:pointer';
   close.addEventListener('click',()=>banner.remove());
   const content=document.createElement('div');
   const shortMessage=String(result.message||'응답 없음').slice(0,480);
   content.textContent='단계: '+(result.stage||'설정 확인')+'\n'+(result.code||'E_UNKNOWN')+'\n'+shortMessage+
     '\n\n[저장]과 [진행]은 자동으로 실행하지 않았습니다.';
   banner.append(close,header,content);
   document.body.append(banner);
 }catch{}
 return result;
})();
