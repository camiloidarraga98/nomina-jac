// Mount the same contact event list used in the source app, retaining the original show navigation.
export function includeContactEvents(source) {
  const start = /\(0,([\w$]+)\.jsxs\)\(`h3`,\{children:\[`Shows y cuentas · `,([\w$]+)\.shows\.length\]\}\)/g;
  const end = /\(0,[\w$]+\.jsx\)\(`h3`,\{children:`Contratos y documentos`\}\)(?=,\(0,[\w$]+\.jsx\)\(`div`,\{className:`crm-receipts`,children:([\w$]+)\.files\.map\()/g;
  const starts = [...source.matchAll(start)], ends = [...source.matchAll(end)];
  if (starts.length !== 1 || ends.length !== 1) throw Error('No se identificó la ficha de empresario publicada.');
  const [first] = starts, [last] = ends;
  const [, runtime, detail] = first;
  if (detail !== last[1] || last.index <= first.index) throw Error('Revisa los límites de la ficha.');
  const block = source.slice(first.index, last.index);
  const callbacks = [...block.matchAll(/onClick:\(\)=>\{([\w$]+)\(null\),([\w$]+)\(([\w$]+)\)\}/g)];
  if (callbacks.length !== 1) throw Error('No se identificó el acceso a la cuenta del show.');
  const [, close, open] = callbacks[0];
  const view = '(0,' + runtime + '.jsx)(JACContactEvents,{shows:' + detail + '.shows,reconciliationEvents:' + detail + '.reconciliationEvents,openShow:show=>{' + close + '(null);' + open + '(show)}},' + detail + '.contact.id),';
  return 'import {ContactEvents as JACContactEvents} from "/assets/jac-eventos-empresario-v2.js";\n' +
    source.slice(0, first.index) + view + source.slice(last.index);
}
