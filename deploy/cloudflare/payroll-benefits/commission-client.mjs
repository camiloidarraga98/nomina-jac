// The deployed browser chunk also contains payroll synchronization and presence.
// Upgrade only the commission controls in that immutable chunk. Full builds use the TSX directly.
export function commissionClient(source, employeeId, defaultRate) {
  function match(pattern) {
    const matches = [...source.matchAll(new RegExp(pattern.source, 'g'))]
    if (matches.length !== 1) throw Error('No se identificó el control de comisión: ' + pattern.source)
    return matches[0]
  }
  function replace(before, after) {
    if (source.split(before).length !== 2) throw Error('El control de nómina difiere de la versión esperada.')
    source = source.replace(before, () => after)
  }
  const [, staff] = match(/([\w$]+)=[\w$]+\([\w$]+,\x60staff\x60\)/)
  const [, closed] = match(/([\w$]+)=[\w$]+\.status===\x60cerrada\x60,/)
  const [, data] = match(/([\w$]+)\.employees\.filter\([\w$]+=>[\w$]+\.active&&![\w$]+\.deleted\)\.length,\x60 personas activas\x60/)
  const [, button, busy, dirty, open] = match(/\.jsx\)\(([\w$]+),\{variant:\x60ghost\x60,size:\x60icon\x60,"aria-label":\x60Editar \x60\+[\w$]+\.name,disabled:([\w$]+)\|\|([\w$]+),onClick:\(\)=>([\w$]+)\(\{kind:\x60employee\x60,value:[\w$]+\}\)/)
  const panel = match(/\(0,[\w$]+\.jsx\)\(([\w$]+),\{value:[\w$]+\.camiloCommission\}\)/)
  const employee = match(/\?\.kind===\x60employee\x60&&\(0,[\w$]+\.jsx\)\(([\w$]+),\{value:/)
  const title = match(/children:(\(0,([\w$]+)\.jsx\))\(\x60h2\x60,\{children:\x60Comisión de Camilo · 5%\x60\}\)/)
  const field = match(/(\(0,[\w$]+\.jsx\))\(([\w$]+),\{label:\x60Tarifa habitual por show\x60,value:([\w$]+)\.showRate,onChange:[\w$]+=>([\w$]+)\(\x60showRate\x60,[\w$]+\)\}\)/)
  const startOfFields = match(/children:\[(\(0,[\w$]+\.jsx\)\([\w$]+,\{label:\x60Nombre completo\x60)/)
  const id = JSON.stringify(employeeId)
  const person = data + '.employees.find(e=>e.id===' + id + '&&!e.deleted)'
  const adjust = '(person=>person&&!' + closed + '&&' + staff + '&&!' + busy + '&&!' + dirty +
    '?()=>' + open + '({kind:"employee",value:person}):undefined)(' + person + ')'
  replace(panel[0], panel[0].replace('value:', 'onAdjust:' + adjust + ',value:'))
  replace('function ' + panel[1] + '({value:', 'function ' + panel[1] + '({onAdjust:jacAdjust,value:')
  replace(title[0], 'children:[' + title[1] + '("h2",{children:"Comisión de Camilo"},"title"),jacAdjust&&' +
    title[1] + '(' + button + ',{variant:"outline",onClick:jacAdjust,children:"Ajustar porcentaje"},"edit")]')
  replace(employee[0], employee[0].replace('{value:', '{globalProfile:true,value:'))
  replace('function ' + employee[1] + '({value:', 'function ' + employee[1] + '({globalProfile:jacGlobal,value:')
  const rateField = 'jacGlobal&&' + field[3] + '.id===' + id + '&&' + field[1] + '(' + field[2] +
    ',{label:"Porcentaje de comisión (%)",max:100,value:Math.round((' + field[3] + '.commissionRate??' +
    defaultRate + ')*10000)/100,onChange:v=>' + field[4] + '("commissionRate",v/100)})'
  replace(startOfFields[0], 'children:[' + rateField + ',' + startOfFields[1])
  replace('Camilo · comisión del 5%', 'Comisión Camilo')
  for (const pattern of [
    /,\(0,[\w$]+\.jsx\)\(\x60p\x60,\{children:\x60Honorarios brutos, kilómetros y gastos de shows no promocionales\.\x60\}\)/,
    /,[\w$]+\.balance<0&&\(0,[\w$]+\.jsx\)\(\x60p\x60,\{children:\x60Los costos superan las ventas\.[^\x60]*\x60\}\)/,
    /,\(0,[\w$]+\.jsx\)\(\x60p\x60,\{className:\x60panel-note\x60,children:\x60Base × 5%\.[^\x60]*\x60\}\)/
  ]) replace(match(pattern)[0], '')
  return source
}
