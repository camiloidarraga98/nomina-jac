// Replace only the contact dialog of the existing CRM, retaining its editors and file operations.
function once(source, pattern) {
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) throw Error('Cambió la estructura de la ficha publicada.');
  return matches[0];
}
export function includeContactProfile(source) {
  const header = once(source, /className:\x60payroll-dialog crm-detail\x60,children:\[\(0,([\w$]+)\.jsx\)\(([\w$]+),\{children:([\w$]+)\?\.version===0\?\x60Nuevo empresario\x60:([\w$]+)\?\.contact\.name\?\?[\w$]+\?\.name\?\?\x60Empresario\x60\}\),\(0,[\w$]+\.jsx\)\([\w$]+,\{children:\x60Datos privados para Camilo y jac\.\x60\}\)/g);
  const [,runtime,title,editing,detail] = header;
  const event = once(source, /\(0,[\w$]+\.jsx\)\(JACContactEvents,\{shows:([\w$]+)\.shows,reconciliationEvents:[\w$]+\.reconciliationEvents,openShow:show=>\{([\w$]+)\(null\);[\w$]+\(show\)\}\},[\w$]+\.contact\.id\)/g);
  const editor = once(source, /disabled:([\w$]+),onClick:\(\)=>([\w$]+)\(([\w$]+)\.contact\),children:\x60Editar ficha\x60/g);
  const docs = once(source, /\(0,[\w$]+\.jsx\)\(\x60h3\x60,\{children:\x60Contratos y documentos\x60\}\),(?=\(0,[\w$]+\.jsx\)\(\x60div\x60,\{className:\x60crm-receipts\x60)/g);
  const fileEnd = once(source, /,\{contact:([\w$]+)\.contact,api:([\w$]+),onBusy:[\w$]+,done:async\(\)=>\{[^{}]{1,130}\}\},[\w$]+\.contact\.version\)/g);
  const start = source.lastIndexOf('(0,' + runtime + '.jsxs)(\x60div\x60,{className:\x60crm-work-card\x60,children:[(0,' + runtime + '.jsx)(\x60dl\x60',event.index);
  if ([event[1],editor[3],fileEnd[1]].some(value=>value!==detail) ||
      !(header.index < start && start < event.index && event.index < docs.index && docs.index < fileEnd.index)) throw Error('Revisa la ficha y sus documentos.');
  const [,busy,edit] = editor, api = fileEnd[2], close = event[2];
  const h = '(0,' + runtime + '.jsx)', hs = '(0,' + runtime + '.jsxs)';
  const titleNode = h + '(' + title + ',{children:' + detail + '.contact.name})';
  const newHeader = 'className:"payroll-dialog "+(' + editing + '?"crm-detail":"contact-profile-dialog"),"aria-describedby":void 0,children:[' +
    editing + '?' + h + '(' + title + ',{children:' + editing + '.version===0?"Nuevo empresario":' + editing + '.name}):' +
    detail + '&&' + h + '(JacContactHead,{back:()=>' + close + '(null),busy:' + busy + ',children:' + titleNode + '})';
  const documents = source.slice(docs.index + docs[0].length, fileEnd.index + fileEnd[0].length);
  const extras = hs + '(JacContactExtras,{busy:' + busy + ',count:' + detail + '.files.length,edit:()=>' + edit + '(' + detail +
    '.contact),children:[' + documents + ']})';
  const updated = source.slice(0,header.index) + newHeader + source.slice(header.index + header[0].length,start) +
    event[0].replace('{shows:', '{api:' + api + ',shows:') + ',' + extras + source.slice(fileEnd.index + fileEnd[0].length);
  return updated.replace(once(updated,/import \{ContactEvents as JACContactEvents\} from "\/assets\/jac-eventos-empresario-v2\.js";/g)[0],
    'import {ContactEvents as JACContactEvents,ContactProfileHead as JacContactHead,ContactProfileExtras as JacContactExtras} from "/assets/jac-eventos-empresario-v3.js";')
    .replace('||\x60Empresa sin registrar\x60','').replace('||\x60Completa sus datos de contacto\x60','');
}
