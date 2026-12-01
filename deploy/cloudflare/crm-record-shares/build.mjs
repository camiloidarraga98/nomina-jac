import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {cancellationServer} from '../crm-cancellation/server.mjs';
import {fileURLToPath} from 'node:url';
const [out,previous,live]=process.argv.slice(2);
const revisions={'jac-contact-profile-entry.mjs':'v3','jac-crm-sharing-entry.mjs':'v4','jac-crm-sharing-controls.mjs':'v5','jac-crm-contact-publication.mjs':'v6','jac-crm-event-cancellation.mjs':'v7'};
const from=revisions[previous],upgrade=from!=='v3',cancellation=from==='v6',options=from==='v7',to=options?'v8':cancellation?'v7':'v6';
if(!live||!from)throw Error('Revisa la versión activa de las fichas.');
const here=fileURLToPath(new URL('.',import.meta.url)),get=n=>readFile(resolve(live,n),'utf8'),put=(n,data)=>writeFile(resolve(out,n),data);
await mkdir(out,{recursive:true});
function replace(s,from,to){if(s.split(from).length!==2)throw Error('Revisa el activo '+from);return s.replace(from,to);}
await put('jac-benefits-entry.mjs',replace(replace(await get('jac-benefits-entry.mjs'),'/assets/jac-vista-crm-panel-'+from+'.js','/assets/jac-vista-crm-panel-'+to+'.js'),'/assets/jac-ficha-empresario-'+from+'.css','/assets/jac-ficha-empresario-'+to+'.css'));
const services={'./payroll-auth-store':'authenticatedSession','./payroll-auth-crypto':'sessionToken','./crm-access':'crmGuard','./crm-core':'canCrm','./payroll-permissions':'sectionSql','./payroll-mail':'mailKey'};
const names=Object.values(services).join(','),server=await get('index.js');
for(const name of Object.values(services))if(!new RegExp('^(?:(?:async )?function |var |const )'+name+'\\b','m').test(server))throw Error('Revisa el servicio '+name);
const bridge='jac-crm-profile-services.mjs';
if(!upgrade){
await put(bridge,'export let '+names+';export function install(api){({'+names+'}=api)}');
await put('index.js',server+'\nimport {install as installCRMProfile} from "./'+bridge+'";installCRMProfile({'+names+'});\n');
}
if(!options)await build({entryPoints:['lib/crm-profile-shares.ts'],outfile:resolve(out,'jac-crm-profile-shares.mjs'),bundle:true,minify:true,charset:'utf8',platform:'neutral',format:'esm',target:'es2022',external:['node:*','cloudflare:workers'],plugins:[{name:'current-services',setup(b){b.onResolve({filter:/^\.\//},a=>{if(a.importer.endsWith('/lib/crm-profile-shares.ts')&&Object.hasOwn(services,a.path))return{path:'./'+bridge,external:true};});}}]});
if(cancellation){
 await put('index.js',await cancellationServer(server));
 await build({entryPoints:['lib/crm-cancellation.ts'],outfile:resolve(out,'jac-show-cancellation.mjs'),bundle:true,minify:true,format:'esm',target:'es2022'});
 await build({entryPoints:['lib/assistants/http.ts'],outfile:resolve(out,'assistant-v1.mjs'),bundle:true,minify:true,format:'esm',platform:'neutral',target:'es2022',
  external:['node:*','cloudflare:workers'],plugins:[{name:'shared-cancellation',setup(b){
   b.onResolve({filter:/^\.\.\/crm-cancellation$/},()=>({path:'./jac-show-cancellation.mjs',external:true}));
  }}]});
}
if(!upgrade||cancellation)await build({entryPoints:['lib/crm-contact-reconciliation.ts'],outfile:resolve(out,'jac-contact-events.mjs'),bundle:true,minify:true,format:'esm',target:'es2022'});
const framework='/assets/framework-CXnKph_e.js',dialog='/assets/dialog-ujfA88Qt.js';
const manifest=await get('__vite_rsc_assets_manifest.js');
if(![framework,dialog].every(path=>manifest.includes('"'+path+'"')))throw Error('Revisa el módulo de React.');
const cancelExport="export {CancelEvent} from './app/crm-cancel-event';";
const clientSource=options?cancelExport:"export * from './app/crm-contact-events';"+(cancellation?cancelExport+"export {CrmPaymentShowPicker} from './app/crm-shows';":'');
const client=await build({stdin:{contents:clientSource,resolveDir:process.cwd()},write:false,bundle:true,minify:true,format:'esm',charset:'utf8',jsx:'automatic',external:[framework,dialog],plugins:[{name:'shared-react',setup(b){
 b.onResolve({filter:/^@\/components\/ui\/dialog$/},()=>({path:'dialog',namespace:'shared-dialog'}));
 b.onLoad({filter:/.*/,namespace:'shared-dialog'},()=>({contents:'export {t as Dialog,n as DialogContent,i as DialogTitle} from "'+dialog+'";'}));
 b.onResolve({filter:/^react(\/jsx-runtime)?$/},a=>({path:a.path,namespace:'react'}));
 b.onLoad({filter:/.*/,namespace:'react'},a=>({contents:a.path==='react'?'import {i as get} from "'+framework+'";export const {useMemo,useState,useId,useEffect,useRef,createContext,useContext,createElement,forwardRef}=get();':'import {r as get} from "'+framework+'";export const {jsx,jsxs,Fragment}=get();'}));
}}]});
const css=await transform(await readFile(options?'app/crm-event-options.css':'app/crm-contact-profile.css','utf8'),{loader:'css',minify:true});
const styles=options?'@import url("/assets/jac-ficha-empresario-v7.css");\n'+css.code:css.code;
let entry=(await readFile(resolve(here,'entry.mjs'),'utf8')).replaceAll('__PREVIOUS__',previous);
if(options){
 entry=entry.replaceAll('-v6.','-v8.').replace('jac-vista-crm-panel-v3.js','jac-vista-crm-panel-v7.js')
  .replace('jac-eventos-empresario-v8.js','jac-opciones-evento-v8.js')
  .replace("import {integrateCards} from './client.mjs';","import {placeEventOptions as integrateCards} from '../crm-cancellation/options.mjs';");
}else if(cancellation){
 entry=entry.replaceAll('-v6.','-v7.').replace('jac-vista-crm-panel-v3.js','jac-vista-crm-panel-v6.js')
  .replace("import {integrateCards} from './client.mjs';","import {integrateCancellation as integrateCards} from '../crm-cancellation/client.mjs';");
}
const output=options?'jac-crm-event-options.mjs':cancellation?'jac-crm-event-cancellation.mjs':'jac-crm-contact-publication.mjs';
await build({stdin:{contents:entry,resolveDir:here},bundle:true,minify:true,format:'esm',target:'es2022',define:{PREVIOUS_HAS_SHARES:String(upgrade)},outfile:resolve(out,output),external:['./'+previous,'./jac-crm-profile-shares.mjs'],plugins:[{name:'assets',setup(b){
 b.onResolve({filter:/^jac-record-assets$/},()=>({path:'assets',namespace:'record'}));
 b.onLoad({filter:/.*/,namespace:'record'},()=>({contents:'export const contactView='+JSON.stringify(client.outputFiles[0].text)+', styles='+JSON.stringify(styles)+';'}));
}}]});
