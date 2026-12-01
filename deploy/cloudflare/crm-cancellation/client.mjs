// Extend the existing CRM module using its own selected show, busy state and refresh.
export function integrateCancellation(source) {
 function once(pattern) {
  const matches=[...source.matchAll(pattern)];
  if(matches.length!==1)throw Error('Revisa el cliente del CRM: '+pattern);
  return matches[0];
 }
 const contact=once(/accountOpen:!!([\w$]+),api:([\w$]+),onChanged:\(\)=>void ([\w$]+)\(\),openShow:/g);
 const deletion=once(/([\w$]+)\.show\.sourceState!==\x60deleted\x60&&\(0,([\w$]+)\.jsx\)\(\x60div\x60,\{className:\x60crm-delete-event\x60,children:\(0,[\w$]+\.jsxs\)\([\w$]+,\{variant:\x60ghost\x60,className:\x60crm-delete-button\x60,disabled:([\w$]+),/g);
 const [,detail,jsx,busy]=deletion;
 if(contact[1]!==detail)throw Error('Revisa la selección del evento.');
 const setBusy=once(/async function [\w$]+\([\w$]+\)\{([\w$]+)\(!0\),[\w$]+\(\x60\x60\),[\w$]+\(\x60\x60\);try\{let [\w$]+=await [\w$]+\(\x60prepareDeleteShow\x60/g)[1];
 const cancel='(0,'+jsx+'.jsx)(JacCancelEvent,{show:'+detail+'.show,api:'+contact[2]+',refresh:'+contact[3]+',busy:'+busy+',setBusy:'+setBusy+'},'+detail+'.show.id)';
 const tabs=once(/\(0,[\w$]+\.jsx\)\(\x60div\x60,\{className:\x60crm-tabs\x60,role:\x60tablist\x60,"aria-label":\x60Secciones del show\x60/g);
 source=source.replace(tabs[0],()=>cancel+','+tabs[0]);
 const price=once(/!\[\x60deleted\x60,\x60deleting\x60\]\.includes\(([\w$]+)\.show\.sourceState\)\s*&&\(0,[\w$]+\.jsxs\)\(\x60details\x60,\{className:\x60crm-price-details\x60/g);
 source=source.replace(price[0],()=>detail+'.show.status!=="cancelled"&&'+price[0]);
 const badge=once(/([\w$]+)\.status===\x60ignored\x60&&\(0,([\w$]+)\.jsx\)\(\x60span\x60,\{className:\x60badge\x60,children:\x60Ignorado\x60\}\)/g);
 source=source.replace(badge[0],()=>badge[0]+','+badge[1]+'.status==="cancelled"&&(0,'+badge[2]+'.jsx)("span",{className:"badge",children:"Cancelado"})');
 const row=once(/children:\(([\w$]+)\.balance\?\?0\)<0\?\x60Saldo a favor\x60:\x60Pendiente\x60/g);
 const account=once(/children:\(([\w$]+)\.show\.balance\?\?0\)<0\?\x60Saldo a favor del empresario\x60/g);
 for(const [match,path] of [[row,row[1]],[account,account[1]+'.show']]){
  source=source.replace(match[0],()=>match[0].replace('children:','children:'+path+'.status==="cancelled"?"Saldo histórico":'));
 }
 const openDetail=once(/async function ([\w$]+)\(([\w$]+),[\w$]+=\x60account\x60\)\{[\w$]+\([\w$]+\),[\w$]+\.current=\2\.id/g)[1];
 const query=once(/let ([\w$]+)=new URLSearchParams\(location\.search\)\.get\(\x60abono\x60\);/g);
 source=source.replace(query[0],()=>query[0]+'const jacEvent=new URLSearchParams(location.search).get("evento");if(!'+query[1]+'&&jacEvent&&/^[a-f0-9-]{36}$/i.test(jacEvent))void '+openDetail+'({id:jacEvent});');
 source=source.replace(/([\w$]+)\.searchParams\.delete\(\x60abono\x60\)(?=,history\.replaceState)/g,(whole,url)=>whole+','+url+'.searchParams.delete("evento")');

 // Keep the existing payment form, upload handling and idempotency key. The
 // picker can now retain a show fetched outside the upcoming calendar window.
 const selection=once(/\[([\w$]+),([\w$]+)\]=\(0,([\w$]+)\.useState\)\(([\w$]+)\?\.id\?\?\x60\x60\),\[[\w$]+\]=\(0,[\w$]+\.useState\)\(\(\)=>crypto\.randomUUID\(\)\)/g);
 source=source.replace(selection[0],()=>selection[0].replace(/\?\.id\?\?\x60\x60/,'??null'));
 const lookup=once(/([\w$]+)=([\w$]+)\?\?([\w$]+)\.find\(([\w$]+)=>\4\.id===([\w$]+)\),([\w$]+)=[\w$]+\|\|!![\w$]+/g);
 if(lookup[5]!==selection[1]||lookup[2]!==selection[4])throw Error('Revisa la selección del abono.');
 source=source.replace(lookup[0],()=>lookup[1]+'='+selection[1]+lookup[0].slice(lookup[0].lastIndexOf(',')));
 const oldPicker=once(/!([\w$]+)&&\(0,([\w$]+)\.jsxs\)\(\x60label\x60,\{className:\x60field\x60,children:\[\x60Show\x60,.{0,1200}?Shows de hoy en adelante del rango seleccionado\. Deben tener precio de venta guardado\.\x60\}\)\]\}\)/g);
 source=source.replace(oldPicker[0],()=>'!'+oldPicker[1]+'&&(0,'+oldPicker[2]+'.jsx)(JacPaymentPicker,{upcoming:'+lookup[3]+',selected:'+selection[1]+',onChange:'+selection[2]+',disabled:'+lookup[6]+'})');
 return 'import {CancelEvent as JacCancelEvent,CrmPaymentShowPicker as JacPaymentPicker} from "/assets/jac-eventos-empresario-v7.js";\n'+source.replaceAll('/assets/jac-eventos-empresario-v6.js','/assets/jac-eventos-empresario-v7.js');
}
