// Apply only verified payroll regions to a release already carrying other JAC modules.
import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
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
for (const name of ['payroll', 'payroll-policy', 'payroll-schema', 'payroll-export']) {
  server = uniqueReplace(server, region(old, name), region(updated, name))
}
const closure = 'employees: structuredClone(p.calculationBase?.employees || current.data.employees)'
const slimClosure = closure.replace('structuredClone', 'payrollSlipEmployees')
if (!old.includes(closure) || !updated.includes(slimClosure)) throw Error('Revisa el cierre de nómina.')
server = uniqueReplace(server, closure, slimClosure)
await put('index.js', domain + "'./jac-benefits-module.mjs';\n" + server)
let ssrCode = await get(liveDirectory, ssr)
for (const name of ['calculate', 'closeIssues']) {
  const body = (code) => {
    const head = 'function ' + name + '(state, p) {'
    if (code.split(head).length !== 2) throw Error('Función no identificada: ' + name)
    return head + code.split(head)[1].split('\n}')[0] + '\n}'
  }
  ssrCode = uniqueReplace(ssrCode, body(old), body(updated))
}
await put(ssr, domain + "'../../jac-benefits-module.mjs';\n" + ssrCode)
const assetManifest = await get(liveDirectory, '__vite_rsc_assets_manifest.js')
const payrollAssets = [...new Set(assetManifest.match(/\/assets\/payroll-[\w-]{8}\.js/g))]
if (payrollAssets.length !== 1) throw Error('No se identificó el activo de cálculo web.')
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
    "export {payrollBenefitsHttp} from './lib/payroll-benefits-page';export {benefitsIssue} from './lib/payroll-benefits';export {vacationItem,vacationIssue,payrollContributionBase,payrollSlipEmployees} from './lib/payroll-vacation';"
  )
)
const core = await bundle("export {calculate,closeIssues} from './lib/payroll';"),
  nav = await get(here, 'navigation.js'),
  calendar = await get(process.cwd(),'public/assets/jac-vacaciones-corte-v1.js')
const entry = await get(here, 'entry.mjs')
await put(
  'jac-benefits-entry.mjs',
  entry
    .replaceAll('__PREVIOUS_ENTRY__', previousEntry)
    .replaceAll('__ORIGINAL_ASSET__', clientAsset)
    .replace('__CALC_ALIAS__', aliases[0])
    .replace('__CLOSE_ALIAS__', aliases[1])
)
await put(
  'jac-benefits-client.mjs',
  'export const core=' + JSON.stringify(core) + ';\nexport const navigation=' + JSON.stringify(nav) + ';\nexport const calendar=' + JSON.stringify(calendar) + ';\n'
)
console.log('Preservados los demás módulos. Calculadora web:', clientAsset, 'SSR:', ssr)
