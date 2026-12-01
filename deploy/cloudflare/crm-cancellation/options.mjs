// Retain the deployed panel's event, confirmation, and save/refresh callbacks.
export function placeEventOptions(source) {
  const one=pattern=>{
    const matches=[...source.matchAll(pattern)];
    if(matches.length!==1)throw Error('Revisa la cabecera de la ficha: '+pattern);
    return matches[0];
  };
  const share=one(/([\w$]+)&&(\(0,([\w$]+)\.jsx\)\(JacShareRecord,\{kind:"evento",id:\1\.show\.id,name:\1\.show\.title\},\1\.show\.id\))/g);
  const cancel=one(/\(0,([\w$]+)\.jsx\)\(JacCancelEvent,\{show:([\w$]+)\.show,api:[\w$]+,refresh:[\w$]+,busy:[\w$]+,setBusy:[\w$]+\},\2\.show\.id\)(?=,\(0,[\w$]+\.jsx\)\(\x60div\x60,\{className:\x60crm-tabs\x60)/g);
  const heading=one(/className:"crm-share-title crm-show-title",children:/g);
  const description=one(/\]\}\),(\(0,[\w$]+\.jsxs\)\([\w$]+,\{children:\[([\w$]+)\?\.show\.showDate,\x60[^\x60]*\x60\]\}\))/g);
  const oldImport=one(/import \{CancelEvent as JacCancelEvent,CrmPaymentShowPicker/g);
  const [,detail,shareButton,jsx]=share;
  if(detail!==cancel[2]||detail!==description[2]||jsx!==cancel[1])throw Error('La ficha cambió de evento.');
  const tools=detail+'&&(0,'+jsx+'.jsxs)("div",{className:"crm-event-tools",children:['+shareButton+','+cancel[0]+']},'+detail+'.show.id)';
  const status=detail+'.show.status==="cancelled"&&(0,'+jsx+'.jsx)("p",{className:"badge crm-cancelled-state",role:"status",children:"Evento cancelado"})';
  return source.replace(oldImport[0],'import {CancelEvent as JacCancelEvent} from "/assets/jac-opciones-evento-v8.js";\nimport {CrmPaymentShowPicker')
    .replace(heading[0],'className:"crm-share-title crm-show-title crm-event-heading",tabIndex:-1,children:')
    .replace(description[0],()=>','+description[1]+']})')
    .replace(cancel[0],()=>status).replace(share[0],()=>tools);
}
