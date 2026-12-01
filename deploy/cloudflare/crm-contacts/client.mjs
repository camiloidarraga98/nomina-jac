// Insert the same React component used by CrmContacts into the previously published gallery of contacts.
export function includeContactEvents(source) {
  const heading=/(\(0,[\w$]+\.jsx\))\(\x60h3\x60,\{children:\x60Contratos y documentos\x60\}\)(?=,\(0,[\w$]+\.jsx\)\(\x60div\x60,\{className:\x60crm-receipts\x60,children:([\w$]+)\.files\.map\()/g;
  const matches=[...source.matchAll(heading)];
  if(matches.length!==1)throw Error('No se identificó la ficha de empresario publicada.');
  const [anchor,jsx,detail]=matches[0];
  return 'import {ContactReconciliation as JACContactEvents} from "/assets/jac-eventos-empresario-v1.js";\n'+source
    .replace(anchor,()=>jsx+'(JACContactEvents,{events:'+detail+'.reconciliationEvents}),'+anchor)
    .replace('Selecciona esta ficha al crear un show o editar su precio para vincularlo.','Esta ficha aún no tiene una cuenta de show vinculada en el CRM.');
}
