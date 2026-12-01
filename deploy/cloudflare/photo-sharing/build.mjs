// Add the gallery action to the live Worker while retaining its other features and static assets.
import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [out,previous,liveDirectory]=process.argv.slice(2);
if(!out||!liveDirectory||!/^[\w.-]+\.m?js$/.test(previous))throw Error('Indica el destino, el módulo principal vigente y el directorio de la versión activa.');
const here=fileURLToPath(new URL('.',import.meta.url));
await mkdir(out,{recursive:true});
const put=(name,data)=>writeFile(resolve(out,name),data);
const readLive=name=>readFile(resolve(liveDirectory,name),'utf8');

const galleryModules={
 './media-core':['MediaFailure','readMediaJson','validMediaRequestID'],
 './media-drive':['mediaGuard'],
 './media-r2-gallery':['r2File','r2PresentationSource'],
 './payroll-mail':['mailKey'],
};
const services=Object.values(galleryModules).flat();
const server=await readLive('index.js');
for(const name of services){
 if(!new RegExp('^(?:(?:async )?function |var )'+name+'\\b','m').test(server))throw Error('Revisa la función de galería vigente '+name);
}
const serviceModule='jac-photo-share-services.mjs';
await put(serviceModule,'export let '+services.join(',')+';\nexport function installGalleryServices(api){({'+services.join(',')+'}=api);}\n');
// Only the internal module receives these functions. They are not Worker entry points.
await put('index.js',server+'\nimport {installGalleryServices as installIndividualPhotoServices} from "./'+serviceModule+'";\ninstallIndividualPhotoServices({'+services.join(',')+'});\n');
await build({
 entryPoints:['lib/media-photo-shares.ts'],outfile:resolve(out,'jac-photo-share-api.mjs'),bundle:true,minify:true,
 format:'esm',platform:'neutral',target:'es2022',external:['cloudflare:workers','node:*'],mainFields:['module','main'],
 plugins:[{name:'live-gallery',setup(b){
  b.onResolve({filter:/^\.\//},args=>{
   if(args.importer.endsWith('/lib/media-photo-shares.ts')&&Object.hasOwn(galleryModules,args.path))
    return {path:'./'+serviceModule,external:true};
  });
 }}],
});

// Reuse the React instance and accessible dialog shipped with this gallery.
const manifest=await readLive('__vite_rsc_assets_manifest.js');
const framework='/assets/framework-CXnKph_e.js',dialogAsset='/assets/dialog-ujfA88Qt.js';
if(!manifest.includes('"'+framework+'"')||!manifest.includes('"'+dialogAsset+'"'))throw Error('Revisa los componentes de la galería en el manifiesto activo.');
const frontend={
 react:'import {i as react} from "'+framework+'"; export const {useEffect,useState,useRef}=react();',
 'react/jsx-runtime':'import {r as runtime} from "'+framework+'"; export const {jsx,jsxs,Fragment}=runtime();',
 'react-dom/client':'import {t as client} from "'+framework+'"; export const {hydrateRoot}=client();',
 '@/components/ui/dialog':'export {t as Dialog,n as DialogContent,i as DialogTitle,r as DialogDescription} from "'+dialogAsset+'";',
};
const dialog=await build({
 entryPoints:[resolve(here,'dialog.tsx')],bundle:true,minify:true,format:'esm',target:'es2022',platform:'browser',
 jsx:'automatic',write:false,external:[framework,dialogAsset],define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'live-dialog',setup(b){
  b.onResolve({filter:/^(?:react(?:\/jsx-runtime)?|react-dom\/client|@\/components\/ui\/dialog)$/},args=>({path:args.path,namespace:'live-dialog'}));
  b.onLoad({filter:/.*/,namespace:'live-dialog'},args=>({contents:frontend[args.path],loader:'js'}));
 }}],
});
const navigation=await readFile(resolve(here,'navigation.js'),'utf8');
await put('jac-photo-share-client.mjs','export const navigation='+JSON.stringify(navigation)+';\nexport const dialog='+JSON.stringify(dialog.outputFiles[0].text)+';\n');
const entry=await readFile(resolve(here,'entry.mjs'),'utf8');
await put('jac-photo-share-entry.mjs',entry.replaceAll('__PREVIOUS__',previous));
