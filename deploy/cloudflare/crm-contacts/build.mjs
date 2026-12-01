// Update the CRM modules in the deployed JAC Worker while retaining its other features and assets.
import {build, transform} from 'esbuild';
import {readFile, writeFile, mkdir, readdir} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const [out, previous, live] = process.argv.slice(2);
const entryName = 'jac-contact-scope-entry.mjs';
if (!out || !live || !/^[\w.-]+\.m?js$/.test(previous) || previous === entryName) {
  throw Error('Indica el destino, el módulo principal anterior y el directorio de la versión vigente.');
}
await mkdir(out, {recursive:true});
const here = fileURLToPath(new URL('.', import.meta.url));
const get = name => readFile(resolve(live, name), 'utf8');
async function put(name, content) {
  const path = resolve(out, name);
  await mkdir(dirname(path), {recursive:true});
  await writeFile(path, content);
}
function replaceOnce(source, from, to) {
  if (source.split(from).length !== 2) throw Error('Revisa el módulo vigente antes de actualizar la ficha.');
  return source.replace(from, () => to);
}
let server = await get('index.js');
const original = server.match(/assets\/(crm-panel-[\w-]{8}\.js)/)?.[1];
if (!original) throw Error('Falta la referencia al panel del CRM.');
const hasHistory = server.includes('import {contactReconciliationEvents as jacReadContactEvents}');
const contactQuery = 'SELECT * FROM jac_crm_shows WHERE contact_id=? ORDER BY show_date DESC,id';
server = replaceOnce(server, contactQuery + ' LIMIT 1001', contactQuery);
const priorLimits = [...server.matchAll(/if\s*\(shows\.length\s*>\s*(?:1e3|1000)\)\s*throw new CrmFailure\("Esta ficha excede [^"]+",\s*413\);/g)];
if (priorLimits.length !== 1) throw Error('Revisa el límite anterior de la ficha de empresario.');
server = replaceOnce(server, priorLimits[0][0], '');
async function compactRegion(source, label, update = text => text) {
  const marker = '//#region ' + label + '\n';
  const start = source.indexOf(marker), end = source.indexOf('//#endregion', start);
  if (start < 0 || end < 0) throw Error('No se encontró ' + label);
  const region = source.slice(start + marker.length, end);
  const compact = await transform(update(region), {format:'esm',target:'esnext',minifyWhitespace:true,treeShaking:false,legalComments:'inline'});
  return replaceOnce(source, region, compact.code);
}
if (!hasHistory) {
  const updated = await compactRegion(server, 'lib/crm-workspace.ts', region => replaceOnce(region,
    'await authorize$3(u, g);\n\treturn {\n\t\tcontact,',
    'const reconciliationEvents=await jacReadContactEvents(db,id);\n\tawait authorize$3(u, g);\n\treturn {\n\t\treconciliationEvents,\n\t\tcontact,'));
  await put('index.js', 'import {contactReconciliationEvents as jacReadContactEvents} from "./jac-contact-events.mjs";\n' + updated);
} else await put('index.js', server);
const backend = await build({entryPoints:['lib/crm-contact-reconciliation.ts'],bundle:true,minify:true,format:'esm',target:'es2022',write:false});
await put('jac-contact-events.mjs',backend.outputFiles[0].text);

const shell = await get('jac-benefits-entry.mjs');
const oldPanel = '/assets/jac-empresarios-crm-v1.js', newPanel = '/assets/jac-empresarios-crm-v2.js';
const fallback = hasHistory ? oldPanel : '/assets/' + original + '?original';
await put('jac-benefits-entry.mjs', hasHistory
  ? replaceOnce(shell, JSON.stringify(oldPanel), JSON.stringify(newPanel))
  : replaceOnce(shell, '[originalUI]:currentUI', '[originalUI]:currentUI,"/assets/' + original + '":' + JSON.stringify(newPanel)));

// The control plane limits the complete multipart upload. Compact only this sheet's SSR module.
const panels = (await readdir(resolve(live,'ssr/assets'))).filter(name => /^crm-panel-[\w-]+\.js$/.test(name));
if (panels.length !== 1) throw Error('Revisa el panel del CRM en el Worker.');
const ssr = 'ssr/assets/' + panels[0];
await put(ssr, await compactRegion(await get(ssr), 'app/crm-workspace.tsx'));

const framework = '/assets/framework-CXnKph_e.js';
if (!(await get('__vite_rsc_assets_manifest.js')).includes('"' + framework + '"')) throw Error('Revisa el runtime de React vigente.');
const view = await build({entryPoints:['app/crm-contact-events.tsx'],bundle:true,minify:true,write:false,format:'esm',target:'es2022',jsx:'automatic',external:[framework],
  plugins:[{name:'published-react',setup(b){
    b.onResolve({filter:/^react(\/jsx-runtime)?$/},args=>({path:args.path,namespace:'jac-contact'}));
    b.onLoad({filter:/.*/,namespace:'jac-contact'},args=>({contents:args.path==='react'
      ? 'import {i as react} from "'+framework+'";export const {useState,useEffect,useId}=react();'
      : 'import {r as runtime} from "'+framework+'";export const {jsx,jsxs,Fragment}=runtime();'}));
  }}]});
const entry = await readFile(resolve(here,'entry.mjs'),'utf8');
await build({stdin:{contents:entry.replaceAll('__PREVIOUS__',previous).replaceAll('__CRM_ASSET__',original).replaceAll('__FALLBACK__',fallback),resolveDir:here},
  outfile:resolve(out,entryName),bundle:true,minify:true,format:'esm',target:'es2022',external:['./'+previous],
  plugins:[{name:'contact-client',setup(b){
    b.onResolve({filter:/^\.\/jac-contact-client\.mjs$/},()=>({path:resolve(here,'client.mjs')}));
    b.onResolve({filter:/^\.\/jac-contact-view\.mjs$/},()=>({path:'view',namespace:'jac-view'}));
    b.onLoad({filter:/.*/,namespace:'jac-view'},()=>({contents:'export const contactView='+JSON.stringify(view.outputFiles[0].text)}));
  }}]});
