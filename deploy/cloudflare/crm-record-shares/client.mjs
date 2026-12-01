// Integrate with the CRM build already serving the tenant. All anchors must match once.
export function integrateCards(source){
 const once=pattern=>{const found=[...source.matchAll(pattern)];if(found.length!==1)throw Error('Revisa el componente de CRM: '+pattern);return found[0];};
 function update(match,value){source=source.replace(match[0],()=>value);}
 const active=once(/([\w$]+)===\x60contacts\x60&&[\w$]+&&\(0,([\w$]+)\.jsx\)\(([\w$]+),\{api:([\w$]+),onChanged:\(\)=>void [\w$]+\(\),openShow:[\w$]+=>void [\w$]+\([\w$]+\)\}\)/g);
 const [,section,runtime,contacts]=active,h='(0,'+runtime+'.jsx)';
 const title=once(/\(0,[\w$]+\.jsx\)\([\w$]+,\{children:([\w$]+)\?\.show\.title\|\|\x60Cuenta del show\x60\}\)/g),detail=title[1];
 const root=once(new RegExp('function '+contacts+'\\(\\{api:([\\w$]+),onChanged:([\\w$]+),openShow:([\\w$]+)\\}\\)','g'));
 const event=once(/JACContactEvents,\{api:([\w$]+),shows:([\w$]+)\.shows,reconciliationEvents:[\w$]+\.reconciliationEvents,openShow:show=>\{([\w$]+)\(null\);([\w$]+)\(show\)\}\},[\w$]+\.contact.id\)/g);
 const [,api,contact,setContact,open]=event;
 const close=once(/onOpenChange:[\w$]+=>\{if\(![\w$]+&&!([\w$]+)\)\{([\w$]+\(null\),[\w$]+\.current=\x60\x60,[\w$]+\.current=\x60\x60;let [\w$]+=new URL\(location.href\);[\w$]+\.searchParams.delete\(\x60abono\x60\),history.replaceState\(history.state,\x60\x60,[\w$]+\.pathname\+[\w$]+\.search\))\}\}/g);
 const tabs=once(/\(0,[\w$]+\.jsx\)\(\x60div\x60,\{className:\x60crm-tabs\x60,role:\x60tablist\x60,"aria-label":\x60Secciones del show\x60/g);
 const refresh=once(/if\(([^{};]{1,65}),([\w$]+)\.current\)\{let ([\w$]+)=await ([\w$]+)\(\x60\/api\/crm\?id=\x60\+[\w$]+\.current\);([^{};]+?)&&([\w$]+)\([\w$]+\)\}/g);
 update(refresh,'if('+refresh[1]+','+refresh[2]+'.current){const jacAccount='+refresh[2]+'.current;let '+refresh[3]+'=await '+refresh[4]+'(`/api/crm?id=`+jacAccount);'+refresh[5]+'&&'+refresh[2]+'.current===jacAccount&&'+refresh[6]+'('+refresh[3]+')}');
 update(active,active[0].replace('{api:','{accountOpen:!!'+detail+',api:'));
 update(root,root[0].replace('{api:','{accountOpen:jacAccountOpen,api:'));
 update(event,'JACContactEvents,{api:'+api+',shows:'+contact+'.shows,reconciliationEvents:'+contact+'.reconciliationEvents,openShow:'+open+'},'+contact+'.contact.id),'+h+'(JacContactReturn,{accountOpen:jacAccountOpen,id:'+contact+'.contact.id,api:'+api+',update:'+setContact+'})');
 update(once(/JacContactHead,\{back:/g),'JacContactHead,{id:'+contact+'.contact.id,name:'+contact+'.contact.name,back:');
 const share=h+'(JacShareRecord,{kind:"evento",id:'+detail+'.show.id,name:'+detail+'.show.title},'+detail+'.show.id)';
 update(title,'(0,'+runtime+'.jsxs)("div",{className:"crm-share-title crm-show-title",children:['+title[0]+','+detail+'&&'+share+']})');
 update(tabs,section+'===`contacts`&&'+h+'(`button`,{type:"button",className:"contact-back",disabled:'+close[1]+',onClick:()=>{'+close[2]+'},children:"← Volver al empresario"}),'+tabs[0]);
 update(once(/from "\/assets\/jac-eventos-empresario-v3\.js";/g),'from "/assets/jac-eventos-empresario-v6.js";');
 return 'import {ShareRecord as JacShareRecord,ContactReturn as JacContactReturn} from "/assets/jac-eventos-empresario-v6.js";\n'+source;
}
