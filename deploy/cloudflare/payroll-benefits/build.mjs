// Apply only verified payroll regions to a release already carrying other JAC modules.
import { build } from 'esbuild'
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const [oldDirectory, newDirectory, liveDirectory, outDirectory, previousEntry] = process.argv.slice(2)
if (!previousEntry || !/^[\w.-]+\.m?js$/.test(previousEntry))
  throw Error('Indica los builds anterior y nuevo, el Worker vigente, la salida y el módulo principal.')
const here = fileURLToPath(new URL('.', import.meta.url))
const get = (dir, path) => readFile(resolve(dir, path), 'utf8')
const put = (name, body) => writeFile(resolve(outDirectory, name), body)
await mkdir(resolve(outDirectory, 'ssr/assets'), { recursive: true })
const old = await get(oldDirectory, 'index.js'),
  updated = await get(newDirectory, 'index.js')
const manifest = JSON.parse(await get(liveDirectory, '../manifest.json'))
const ssr = Object.keys(manifest.files).find((path) => /^ssr\/assets\/payroll-[\w-]{8}\.js$/.test(path))
if (!ssr) throw Error('No se identificó el cálculo de nómina SSR activo.')
function region(code, name) {
  const begin = '//#region lib/' + name + '.ts\n',
    parts = code.split(begin)
  if (parts.length !== 2) throw Error('Región no identificada: ' + name)
  return begin + parts[1].split('//#endregion')[0] + '//#endregion'
}
function uniqueReplace(code, before, after) {
  if (!before || code.split(before).length !== 2)
    throw Error('El código vigente difiere de la base verificada: ' + before.slice(0, 50))
  return code.replace(before, () => after)
}
const domain =
  'import {vacationItem,vacationIssue,payrollContributionBase,payrollSlipEmployees,benefitsIssue} from '
let server = await get(liveDirectory, 'index.js')
for (const name of ['payroll', 'payroll-policy', 'payroll-schema', 'payroll-export', 'payroll-pdf']) {
  server = uniqueReplace(server, region(old, name), region(updated, name))
}
const closure = 'employees: structuredClone(p.calculationBase?.employees || current.data.employees)'
const slimClosure = closure.replace('structuredClone', 'payrollSlipEmployees')
if (!old.includes(closure) || !updated.includes(slimClosure)) throw Error('Revisa el cierre de nómina.')
server = uniqueReplace(server, closure, slimClosure)
// Merge legacy clients against the same employee version that they actually edited.
const webMerge = 'const intentPermission = savePermissionIssue(base, mergePayroll(base, parsed.data, base), user);'
const mobileEdit = 'const next = applyMobileEdit(base, body.edit, body.action === "remove");'
server = uniqueReplace(server, webMerge, 'preserveCamiloCommissionRate(base, parsed.data);\n\t\t' + webMerge)
server = uniqueReplace(server, mobileEdit, mobileEdit + '\n\t\t\tpreserveCamiloCommissionRate(base, next);')
await put('index.js', domain + "'./jac-benefits-module.mjs';\n" + server)
let ssrCode = await get(liveDirectory, ssr)
function declaration(code, name) {
  const begin = '\nfunction ' + name + '(', parts = code.split(begin)
  if(parts.length !== 2) throw Error('Declaración no identificada: '+name)
  return begin + parts[1].split('\n}')[0] + '\n}'
}
for (const name of ['commissionForPeriod','calculate','closeIssues']) {
  ssrCode = uniqueReplace(ssrCode, declaration(old,name), declaration(updated,name))
}
await put(ssr, "import {camiloEmployeeId,defaultCamiloCommissionRate} from '../../jac-benefits-module.mjs';\n" + domain + "'../../jac-benefits-module.mjs';\n" + ssrCode)
async function appModule(dir) {
  const matches = (await readdir(resolve(dir,'ssr/assets'))).filter(f=>/^payroll-app-[\w-]{8}\.js$/.test(f))
  if(matches.length!==1)throw Error('Módulo del panel de nómina no identificado.')
  return 'ssr/assets/'+matches[0]
}
const [oldUI,newUI,liveAppPath]=await Promise.all([
  appModule(oldDirectory).then(f=>get(oldDirectory,f)),appModule(newDirectory).then(f=>get(newDirectory,f)),appModule(liveDirectory)
])
let liveUI=await get(liveDirectory,liveAppPath)
for(const name of ['EmployeeForm','CommissionPanel']){
  let next=declaration(newUI,name)
  if(name==='EmployeeForm')next=next.replace(/\bround(?:\$\d+)?\(\(e\.commissionRate/,'roundCommissionPercent((e.commissionRate')
  liveUI=uniqueReplace(liveUI,declaration(oldUI,name),next)
}
function snippet(code, pattern) {
  const matches=[...code.matchAll(new RegExp(pattern.source,'g'))]
  if(matches.length!==1)throw Error('La integración del panel difiere de la esperada: '+pattern.source)
  return matches[0][0]
}
const peopleLine=/const routePeople = [^\n]+;/
liveUI=uniqueReplace(liveUI,snippet(oldUI,peopleLine),snippet(newUI,/const camilo = [^\n]+;\n\s*const routePeople = [^\n]+;/))
liveUI=uniqueReplace(liveUI,'(CommissionPanel, { value: totals.camiloCommission })',snippet(newUI,/\(CommissionPanel, \{[\s\S]*?void 0\n\s*\}\)/))
const formCall=/kind === "employee" && [^\n]*\(EmployeeForm, \{\n\s+(?:globalProfile: true,\n\s+)?value: modal.value,/
liveUI=uniqueReplace(liveUI,snippet(oldUI,formCall),snippet(newUI,formCall))
liveUI=uniqueReplace(liveUI,'Camilo · comisión del 5%','Comisión Camilo')
await put(liveAppPath,"import {round as roundCommissionPercent} from '../../jac-benefits-module.mjs';\n"+liveUI)
const assetManifest = await get(liveDirectory, '__vite_rsc_assets_manifest.js')
const payrollAssets = [...new Set(assetManifest.match(/\/assets\/payroll-[\w-]{8}\.js/g))]
if (payrollAssets.length !== 1) throw Error('No se identificó el activo de cálculo web.')
const uiAssets=[...new Set(assetManifest.match(/\/assets\/payroll-app-[\w-]{8}\.js/g))]
if(uiAssets.length!==1)throw Error('Activo web del panel no identificado.')
const clientAsset = payrollAssets[0],
  aliases = ['calculate', 'closeIssues'].map((name) => {
    const matches = [...ssrCode.matchAll(new RegExp('\\b' + name + ' as (\\w+)', 'g'))]
    if (matches.length !== 1) throw Error('Exportación no identificada: ' + name)
    return matches[0][1]
  })
const options = {
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  minify: true,
  write: false
}
const bundle = async (source) =>
  (await build({ ...options, stdin: { contents: source, resolveDir: process.cwd() } })).outputFiles[0].text
await put(
  'jac-benefits-module.mjs',
  await bundle(
    "export {camiloEmployeeId,defaultCamiloCommissionRate,round} from './lib/payroll';export {payrollBenefitsHttp} from './lib/payroll-benefits-page';export {benefitsIssue} from './lib/payroll-benefits';export {vacationItem,vacationIssue,payrollContributionBase,payrollSlipEmployees} from './lib/payroll-vacation';"
  )
)
const core = await bundle("export {calculate,closeIssues} from './lib/payroll';"),
  nav = await get(here, 'navigation.js'),
  calendar = await get(process.cwd(),'public/assets/jac-vacaciones-corte-v1.js')
await put('jac-commission-client.mjs',await get(here,'commission-client.mjs'))
const entry = await get(here, 'entry.mjs')
await put(
  'jac-benefits-entry.mjs',
  entry
    .replaceAll('__PREVIOUS_ENTRY__', previousEntry)
    .replaceAll('__ORIGINAL_ASSET__', clientAsset)
    .replaceAll('__ORIGINAL_UI__',uiAssets[0])
    .replace('__CALC_ALIAS__', aliases[0])
    .replace('__CLOSE_ALIAS__', aliases[1])
)
await put(
  'jac-benefits-client.mjs',
  'export const core=' + JSON.stringify(core) + ';\nexport const navigation=' + JSON.stringify(nav) + ';\nexport const calendar=' + JSON.stringify(calendar) + ';\n'
)
console.log('Preservados los demás módulos. Calculadora web:', clientAsset, 'SSR:', ssr)
