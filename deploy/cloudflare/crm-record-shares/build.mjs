import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [out,previous,live]=process.argv.slice(2);
if(!live||previous!=='jac-contact-profile-entry.mjs')throw Error('Revisa la versión activa de las fichas.');
const here=fileURLToPath(new URL('.',import.meta.url)),get=n=>readFile(resolve(live,n),'utf8'),put=(n,data)=>writeFile(resolve(out,n),data);
await mkdir(out,{recursive:true});
function replace(s,from,to){if(s.split(from).length!==2)throw Error('Revisa el activo '+from);return s.replace(from,to);}
await put('jac-benefits-entry.mjs',replace(replace(await get('jac-benefits-entry.mjs'),'/assets/jac-vista-crm-panel-v3.js','/assets/jac-vista-crm-panel-v4.js'),'/assets/jac-ficha-empresario-v3.css','/assets/jac-ficha-empresario-v4.css'));
const services={'./payroll-auth-store':'authenticatedSession','./payroll-auth-crypto':'sessionToken','./crm-access':'crmGuard','./crm-core':'canCrm','./payroll-permissions':'sectionSql','./payroll-mail':'mailKey'};
const names=Object.values(services).join(','),server=await get('index.js');
for(const name of Object.values(services))if(!new RegExp('^(?:(?:async )?function |var |const )'+name+'\\b','m').test(server))throw Error('Revisa el servicio '+name);
const bridge='jac-crm-profile-services.mjs';
await put(bridge,'export let '+names+';export function install(api){({'+names+'}=api)}');
await put('index.js',server+'\nimport {install as installCRMProfile} from "./'+bridge+'";installCRMProfile({'+names+'});\n');
await build({entryPoints:['lib/crm-profile-shares.ts'],outfile:resolve(out,'jac-crm-profile-shares.mjs'),bundle:true,minify:true,charset:'utf8',platform:'neutral',format:'esm',target:'es2022',external:['node:*','cloudflare:workers'],plugins:[{name:'current-services',setup(b){b.onResolve({filter:/^\.\//},a=>{if(a.importer.endsWith('/lib/crm-profile-shares.ts')&&Object.hasOwn(services,a.path))return{path:'./'+bridge,external:true};});}}]});
await build({entryPoints:['lib/crm-contact-reconciliation.ts'],outfile:resolve(out,'jac-contact-events.mjs'),bundle:true,minify:true,format:'esm',target:'es2022'});
const framework='/assets/framework-CXnKph_e.js';
if(!(await get('__vite_rsc_assets_manifest.js')).includes('"'+framework+'"'))throw Error('Revisa el módulo de React.');
const client=await build({entryPoints:['app/crm-contact-events.tsx'],write:false,bundle:true,minify:true,format:'esm',charset:'utf8',jsx:'automatic',external:[framework],plugins:[{name:'shared-react',setup(b){
 b.onResolve({filter:/^react(\/jsx-runtime)?$/},a=>({path:a.path,namespace:'react'}));
 b.onLoad({filter:/.*/,namespace:'react'},a=>({contents:a.path==='react'?'import {i as get} from "'+framework+'";export const {useMemo,useState,useId,useEffect,useRef}=get();':'import {r as get} from "'+framework+'";export const {jsx,jsxs,Fragment}=get();'}));
}}]});
const css=await transform(await readFile('app/crm-contact-profile.css','utf8'),{loader:'css',minify:true});
await build({stdin:{contents:(await readFile(resolve(here,'entry.mjs'),'utf8')).replaceAll('__PREVIOUS__',previous),resolveDir:here},bundle:true,minify:true,format:'esm',target:'es2022',outfile:resolve(out,'jac-crm-sharing-entry.mjs'),external:['./'+previous,'./jac-crm-profile-shares.mjs'],plugins:[{name:'assets',setup(b){
 b.onResolve({filter:/^jac-record-assets$/},()=>({path:'assets',namespace:'record'}));
 b.onLoad({filter:/.*/,namespace:'record'},()=>({contents:'export const contactView='+JSON.stringify(client.outputFiles[0].text)+', styles='+JSON.stringify(css.code)+';'}));
}}]});
