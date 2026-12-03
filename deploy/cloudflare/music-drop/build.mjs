import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync,gzipSync} from 'node:zlib';

const [output,previous,live]=process.argv.slice(2);
if(!live||!/^jac-[\w-]+\.mjs$/.test(previous))throw Error('Indica el directorio de salida, la entrada activa y sus módulos.');
const framework='/assets/framework-CXnKph_e.js',dialog='/assets/dialog-ujfA88Qt.js',button='/assets/button-Dd64WzZI.js';
const manifest=await readFile(join(live,'__vite_rsc_assets_manifest.js'),'utf8');
for(const asset of [framework,dialog,button]){
 if(!manifest.includes(JSON.stringify(asset)))throw Error('Revisa el activo compartido '+asset);
}
const mapName='jac-benefits-entry.mjs';
const html=await readFile(join(live,mapName),'utf8');
const entryName='jac-music-drop-entry.mjs',packageName='jac-music-client.gz';
const upgrading=previous===entryName;
const oldView=upgrading?'/assets/jac-vista-music-panel-v4.js':'/assets/jac-vista-music-panel-v3.js';
const newView='/assets/jac-vista-music-panel-v5.js';
if(html.split(oldView).length!==2)throw Error('Revisa la ruta vigente de Música.');

// Use the same React instance, dialog, button and class merger as the deployed shell.
const shared={
 'react':`import {i as get} from "${framework}"; export const {createContext,createElement,forwardRef,useContext,useEffect,useEffectEvent,useMemo,useRef,useState}=get();`,
 'react/jsx-runtime':`import {r as get} from "${framework}"; export const {jsx,jsxs,Fragment}=get();`,
 '@/components/ui/button':`export {t as Button} from "${button}";`,
 '@/lib/utils':`export {n as cn} from "${button}";`,
 '@/components/ui/dialog':`export {t as Dialog,n as DialogContent,i as DialogTitle,r as DialogDescription} from "${dialog}";`,
};
const oldStyles='/assets/jac-musica-arrastrar-v1.css',cssPath='/assets/jac-musica-reproductor-v2.css';
const client=await build({
 entryPoints:['app/music-panel.tsx'],bundle:true,write:false,format:'esm',platform:'browser',minify:true,
 jsx:'automatic',target:'es2022',charset:'utf8',external:[framework,dialog,button],loader:{'.css':'empty'},
 banner:{js:`if(typeof document!=="undefined"){const link=document.createElement("link");link.rel="stylesheet";link.href=${JSON.stringify(cssPath)};document.head.append(link)}`},
 plugins:[{name:'jac-shared-ui',setup(b){
  b.onResolve({filter:/^(react(?:\/jsx-runtime)?|@\/components\/ui\/(button|dialog)|@\/lib\/utils)$/},a=>({path:a.path,namespace:'ui'}));
  b.onLoad({filter:/.*/,namespace:'ui'},a=>({contents:shared[a.path]}));
 }}],
});
const dropCSS=(await transform(await readFile('app/music-drop.css','utf8'),{loader:'css',minify:true})).code;
const repeatCSS=(await transform(await readFile('app/music-repeat.css','utf8'),{loader:'css',minify:true})).code;
let parent=previous;
const assets={};
if(upgrading){
 // Keep the immutable URLs and byte content used by already open tabs.
 const activeEntry=await readFile(join(live,entryName),'utf8');
 parent=activeEntry.match(/^import application from '\.\/(jac-[\w-]+\.mjs)';/m)?.[1];
 if(!parent||!activeEntry.includes(JSON.stringify(oldView))||!activeEntry.includes(JSON.stringify(dropCSS)))throw Error('Revisa la versión activa del reproductor.');
 assets[oldView]=gunzipSync(await readFile(join(live,packageName))).toString('utf8');
 assets[oldStyles]=dropCSS;
}
assets[newView]=client.outputFiles[0].text;
assets[cssPath]=dropCSS+repeatCSS;
for(const path of ['/musica-offline.html','/jac-music-offline-shell.js'])assets[path]=await readFile('public'+path,'utf8');
const revision=(await readFile('public/jac-push-sw.js','utf8')).split('\n')[0];
if(!revision.startsWith('/* Revisión 3 de Música.'))throw Error('Revisa la revisión pública del reproductor sin conexión.');
const entry=await readFile(new URL('./entry.mjs',import.meta.url),'utf8');
await mkdir(output,{recursive:true});
await writeFile(join(output,mapName),html.replace(oldView,newView));
await writeFile(join(output,packageName),gzipSync(JSON.stringify(assets),{level:9}));
await writeFile(join(output,entryName),entry.replaceAll('__PREVIOUS__',parent)
 .replace('MUSIC_ASSET_PATHS',JSON.stringify(Object.keys(assets))).replace('MUSIC_OFFLINE_REVISION',JSON.stringify(revision)));
