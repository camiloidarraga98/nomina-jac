// Integrate with the active Worker without replacing the other deployed CRM and payroll features.
import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [out,previous,live]=process.argv.slice(2);
if(!out||!live||!/^[\w.-]+\.m?js$/.test(previous))throw Error('Indica el destino, el módulo principal y el directorio de la versión vigente.');
await mkdir(out,{recursive:true});
const here=fileURLToPath(new URL('.',import.meta.url));
const put=(name,data)=>writeFile(resolve(out,name),data);
const get=name=>readFile(resolve(live,name),'utf8');
function replaceOnce(source,from,to){
 if(source.split(from).length!==2)throw Error('Revisa el módulo vigente antes de actualizar la ficha.');
 return source.replace(from,()=>to);
}
const server=await get('index.js');
const original=server.match(/"assets\/(crm-panel-[\w-]{8}\.js)"/)?.[1]??server.match(/assets\/(crm-panel-[\w-]{8}\.js)/)?.[1];
if(!original)throw Error('Falta la referencia al panel del CRM.');
const detail=server.indexOf('async function crmContactDetail('),end=server.indexOf('\nasync function ',detail+1);
if(detail<0||end<0)throw Error('No se identificó la función de detalle del empresario.');
const current=server.slice(detail,end);
const updated=replaceOnce(current,'await authorize$3(u, g);\n\treturn {\n\t\tcontact,','const reconciliationEvents=await jacReadContactEvents(db,id);\n\tawait authorize$3(u, g);\n\treturn {\n\t\treconciliationEvents,\n\t\tcontact,');
const region='//#region lib/crm-workspace.ts\n',start=server.indexOf(region),finish=server.indexOf('//#endregion',start);
if(start<0||finish<detail)throw Error('Revisa el módulo de empresarios vigente.');
const workspace=server.slice(start+region.length,finish);
// Compact only the updated CRM module. Its exports and the other live modules keep their names.
const formatted=await transform(replaceOnce(workspace,current,updated),{format:'esm',target:'esnext',minifyWhitespace:true,treeShaking:false,legalComments:'inline'});
await put('index.js','import {contactReconciliationEvents as jacReadContactEvents} from "./jac-contact-events.mjs";\n'+replaceOnce(server,workspace,formatted.code));
const shell=await get('jac-benefits-entry.mjs');
await put('jac-benefits-entry.mjs',replaceOnce(shell,'[originalUI]:currentUI','[originalUI]:currentUI,"/assets/'+original+'":"/assets/jac-empresarios-crm-v1.js"'));
await build({entryPoints:['lib/crm-contact-reconciliation.ts'],outfile:resolve(out,'jac-contact-events.mjs'),bundle:true,minify:true,format:'esm',target:'es2022'});
const framework='/assets/framework-CXnKph_e.js';
if(!(await get('__vite_rsc_assets_manifest.js')).includes('"'+framework+'"'))throw Error('Revisa el componente React vigente.');
const view=await build({entryPoints:['app/crm-contact-reconciliation.tsx'],bundle:true,minify:true,write:false,format:'esm',target:'es2022',jsx:'automatic',external:[framework],
 plugins:[{name:'gallery-jsx',setup(b){
   b.onResolve({filter:/^react\/jsx-runtime$/},()=>({path:'runtime',namespace:'jac-contact'}));
   b.onLoad({filter:/.*/,namespace:'jac-contact'},()=>({contents:'import {r as runtime} from "'+framework+'";export const {jsx,jsxs,Fragment}=runtime();'}));
 }}]});
const entry=await readFile(resolve(here,'entry.mjs'),'utf8');
await build({
 stdin:{contents:entry.replaceAll('__PREVIOUS__',previous).replaceAll('__CRM_ASSET__',original),resolveDir:here},
 outfile:resolve(out,'jac-contact-entry.mjs'),bundle:true,minify:true,format:'esm',target:'es2022',external:['./'+previous],
 plugins:[{name:'contact-client',setup(b){
  b.onResolve({filter:/^\.\/jac-contact-client\.mjs$/},()=>({path:resolve(here,'client.mjs')}));
  b.onResolve({filter:/^\.\/jac-contact-view\.mjs$/},()=>({path:'view',namespace:'jac-view'}));
  b.onLoad({filter:/.*/,namespace:'jac-view'},()=>({contents:'export const contactView='+JSON.stringify(view.outputFiles[0].text)}));
 }}]
});
