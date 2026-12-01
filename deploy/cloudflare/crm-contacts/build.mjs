// Build against the active release so its other Workers, bindings and immutable assets stay available.
import {build, transform} from 'esbuild';
import {readFile, writeFile, mkdir, readdir} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cleanCopy} from './copy.mjs';

const [out, previous, live] = process.argv.slice(2);
if (!out || !live || previous !== 'jac-contact-scope-entry.mjs') throw Error('Indica los módulos vigentes de la versión de eventos activos.');
const here = fileURLToPath(new URL('.',import.meta.url));
const get = name => readFile(resolve(live,name),'utf8');
async function put(name,text) {
  const path = resolve(out,name);
  await mkdir(dirname(path),{recursive:true});
  await writeFile(path,text);
}
function replaceOnce(source,from,to) {
  if (source.split(from).length !== 2) throw Error('Revisa el módulo vigente antes de actualizarlo: '+from);
  return source.replace(from,()=>to);
}
const mf = await get('__vite_rsc_assets_manifest.js'), server = await get('index.js');
const modules = ['crm-panel','payroll-app','media-panel','music-panel','notices-panel','notification-settings'];
const originals = {}, imports = {};
for (const module of modules) {
  const hashes = new Set([...server.matchAll(new RegExp('assets/('+module+'-[\\w-]+\\.js)','g'))].map(m=>'/assets/'+m[1]));
  if (hashes.size !== 1) throw Error('Comprueba el módulo '+module);
  const [hash] = hashes;
  const url = '/assets/jac-vista-'+module+'-v3.js';
  imports[hash] = url;
  originals[url] = module === 'crm-panel' ? '/assets/jac-empresarios-crm-v2.js' :
    module === 'payroll-app' ? '/assets/jac-nomina-app-comision-v1.js' : hash;
}
const shell = await get('jac-benefits-entry.mjs');
const marker = '[originalUI]:currentUI,"/assets/crm-panel-D5C3iVcg.js":"/assets/jac-empresarios-crm-v2.js"';
const withMap = replaceOnce(shell,marker,JSON.stringify(imports).slice(1,-1));
await put('jac-benefits-entry.mjs',replaceOnce(withMap,'<script type="importmap">','<link rel="stylesheet" href="/assets/jac-ficha-empresario-v3.css"><script type="importmap">'));
const chunks = await readdir(resolve(live,'ssr/assets'));
for (const module of modules) {
  const matches = chunks.filter(f=>new RegExp('^'+module+'-[\\w-]+\\.js$').test(f));
  if (matches.length !== 1) throw Error('Revisa el módulo SSR '+module);
  const path = 'ssr/assets/'+matches[0];
  const original = await get(path), cleaned = cleanCopy(original);
  if (cleaned === original) throw Error('No se encontró la copia de interfaz en '+path);
  // Compact only transformed SSR modules. This also leaves room in the version upload.
  const compact = await transform(cleaned,{format:'esm',target:'esnext',minifyWhitespace:true,treeShaking:false,legalComments:'inline',charset:'utf8'});
  await put(path,compact.code);
}
const landing = cleanCopy(server);
if (landing !== server) await put('index.js',landing);
const framework = '/assets/framework-CXnKph_e.js';
if (!mf.includes('"'+framework+'"')) throw Error('Revisa el runtime de React.');
const bundle = await build({entryPoints:['app/crm-contact-events.tsx'],bundle:true,write:false,minify:true,charset:'utf8',
  format:'esm',target:'es2022',jsx:'automatic',external:[framework],plugins:[{name:'published-react',setup(b){
    b.onResolve({filter:/^react(\/jsx-runtime)?$/},args=>({path:args.path,namespace:'jac-react'}));
    b.onLoad({filter:/.*/,namespace:'jac-react'},args=>({contents:args.path==='react'
      ? 'import {i as react} from "'+framework+'";export const {useState,useEffect,useId,useMemo}=react();'
      : 'import {r as runtime} from "'+framework+'";export const {jsx,jsxs,Fragment}=runtime();'}));
  }}]});
const css = await transform(await readFile('app/crm-contact-profile.css','utf8'),{loader:'css',minify:true});
const payload = 'export const originals='+JSON.stringify(originals)+', styles='+JSON.stringify(css.code)+', contactView='+JSON.stringify(bundle.outputFiles[0].text)+';';
const entry = await readFile(resolve(here,'entry.mjs'),'utf8');
await build({stdin:{contents:entry.replaceAll('__PREVIOUS__',previous),resolveDir:here},bundle:true,minify:true,format:'esm',target:'es2022',
  outfile:resolve(out,'jac-contact-profile-entry.mjs'),external:['./'+previous],plugins:[{name:'assets',setup(b){
    b.onResolve({filter:/^jac-contact-assets$/},()=>({path:'assets',namespace:'jac-compiled'}));
    b.onLoad({filter:/.*/,namespace:'jac-compiled'},()=>({contents:payload}));
  }}]});
