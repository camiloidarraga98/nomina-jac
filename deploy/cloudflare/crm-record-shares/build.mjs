import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [out,previous,live]=process.argv.slice(2);
const revisions={'jac-contact-profile-entry.mjs':'v3','jac-crm-sharing-entry.mjs':'v4','jac-crm-sharing-controls.mjs':'v5'};
const from=revisions[previous],upgrade=from!=='v3';
if(!live||!from)throw Error('Revisa la versión activa de las fichas.');
const here=fileURLToPath(new URL('.',import.meta.url)),get=n=>readFile(resolve(live,n),'utf8'),put=(n,data)=>writeFile(resolve(out,n),data);
await mkdir(out,{recursive:true});
function replace(s,from,to){if(s.split(from).length!==2)throw Error('Revisa el activo '+from);return s.replace(from,to);}
await put('jac-benefits-entry.mjs',replace(replace(await get('jac-benefits-entry.mjs'),'/assets/jac-vista-crm-panel-'+from+'.js','/assets/jac-vista-crm-panel-v6.js'),'/assets/jac-ficha-empresario-'+from+'.css','/assets/jac-ficha-empresario-v6.css'));
const services={'./payroll-auth-store':'authenticatedSession','./payroll-auth-crypto':'sessionToken','./crm-access':'crmGuard','./crm-core':'canCrm','./payroll-permissions':'sectionSql','./payroll-mail':'mailKey'};
const names=Object.values(services).join(','),server=await get('index.js');
for(const name of Object.values(services))if(!new RegExp('^(?:(?:async )?function |var |const )'+name+'\\b','m').test(server))throw Error('Revisa el servicio '+name);
const bridge='jac-crm-profile-services.mjs';
if(!upgrade){
await put(bridge,'export let '+names+';export function install(api){({'+names+'}=api)}');
await put('index.js',server+'\nimport {install as installCRMProfile} from "./'+bridge+'";installCRMProfile({'+names+'});\n');
}
await build({entryPoints:['lib/crm-profile-shares.ts'],outfile:resolve(out,'jac-crm-profile-shares.mjs'),bundle:true,minify:true,charset:'utf8',platform:'neutral',format:'esm',target:'es2022',external:['node:*','cloudflare:workers'],plugins:[{name:'current-services',setup(b){b.onResolve({filter:/^\.\//},a=>{if(a.importer.endsWith('/lib/crm-profile-shares.ts')&&Object.hasOwn(services,a.path))return{path:'./'+bridge,external:true};});}}]});
if(!upgrade)await build({entryPoints:['lib/crm-contact-reconciliation.ts'],outfile:resolve(out,'jac-contact-events.mjs'),bundle:true,minify:true,format:'esm',target:'es2022'});
const framework='/assets/framework-CXnKph_e.js',dialog='/assets/dialog-ujfA88Qt.js';
const manifest=await get('__vite_rsc_assets_manifest.js');
if(![framework,dialog].every(path=>manifest.includes('"'+path+'"')))throw Error('Revisa el módulo de React.');
const client=await build({entryPoints:['app/crm-contact-events.tsx'],write:false,bundle:true,minify:true,format:'esm',charset:'utf8',jsx:'automatic',external:[framework,dialog],plugins:[{name:'shared-react',setup(b){
 b.onResolve({filter:/^@\/components\/ui\/dialog$/},()=>({path:'dialog',namespace:'shared-dialog'}));
 b.onLoad({filter:/.*/,namespace:'shared-dialog'},()=>({contents:'export {t as Dialog,n as DialogContent,i as DialogTitle} from "'+dialog+'";'}));
 b.onResolve({filter:/^react(\/jsx-runtime)?$/},a=>({path:a.path,namespace:'react'}));
 b.onLoad({filter:/.*/,namespace:'react'},a=>({contents:a.path==='react'?'import {i as get} from "'+framework+'";export const {useMemo,useState,useId,useEffect,useRef,createContext,useContext,createElement,forwardRef}=get();':'import {r as get} from "'+framework+'";export const {jsx,jsxs,Fragment}=get();'}));
}}]});
const css=await transform(await readFile('app/crm-contact-profile.css','utf8'),{loader:'css',minify:true});
await build({stdin:{contents:(await readFile(resolve(here,'entry.mjs'),'utf8')).replaceAll('__PREVIOUS__',previous),resolveDir:here},bundle:true,minify:true,format:'esm',target:'es2022',define:{PREVIOUS_HAS_SHARES:String(upgrade)},outfile:resolve(out,'jac-crm-contact-publication.mjs'),external:['./'+previous,'./jac-crm-profile-shares.mjs'],plugins:[{name:'assets',setup(b){
 b.onResolve({filter:/^jac-record-assets$/},()=>({path:'assets',namespace:'record'}));
 b.onLoad({filter:/.*/,namespace:'record'},()=>({contents:'export const contactView='+JSON.stringify(client.outputFiles[0].text)+', styles='+JSON.stringify(css.code)+';'}));
}}]});
