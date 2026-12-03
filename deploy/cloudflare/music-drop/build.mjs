import {build,transform} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';

const [output,previous,live]=process.argv.slice(2);
if(!live||!/^jac-[\w-]+\.mjs$/.test(previous))throw Error('Indica el directorio de salida, la entrada activa y sus módulos.');
const framework='/assets/framework-CXnKph_e.js',dialog='/assets/dialog-ujfA88Qt.js',button='/assets/button-Dd64WzZI.js';
const manifest=await readFile(join(live,'__vite_rsc_assets_manifest.js'),'utf8');
for(const asset of [framework,dialog,button]){
 if(!manifest.includes(JSON.stringify(asset)))throw Error('Revisa el activo compartido '+asset);
}
const mapName='jac-benefits-entry.mjs';
const html=await readFile(join(live,mapName),'utf8');
const oldView='/assets/jac-vista-music-panel-v3.js',newView='/assets/jac-vista-music-panel-v4.js';
if(html.split(oldView).length!==2)throw Error('Revisa la ruta vigente de Música.');

// Use the same React instance, dialog, button and class merger as the deployed shell.
const shared={
 'react':`import {i as get} from "${framework}"; export const {createContext,createElement,forwardRef,useContext,useEffect,useEffectEvent,useMemo,useRef,useState}=get();`,
 'react/jsx-runtime':`import {r as get} from "${framework}"; export const {jsx,jsxs,Fragment}=get();`,
 '@/components/ui/button':`export {t as Button} from "${button}";`,
 '@/lib/utils':`export {n as cn} from "${button}";`,
 '@/components/ui/dialog':`export {t as Dialog,n as DialogContent,i as DialogTitle,r as DialogDescription} from "${dialog}";`,
};
const cssPath='/assets/jac-musica-arrastrar-v1.css';
const client=await build({
 entryPoints:['app/music-panel.tsx'],bundle:true,write:false,format:'esm',platform:'browser',minify:true,
 jsx:'automatic',target:'es2022',charset:'utf8',external:[framework,dialog,button],loader:{'.css':'empty'},
 banner:{js:`if(typeof document!=="undefined"){const link=document.createElement("link");link.rel="stylesheet";link.href=${JSON.stringify(cssPath)};document.head.append(link)}`},
 plugins:[{name:'jac-shared-ui',setup(b){
  b.onResolve({filter:/^(react(?:\/jsx-runtime)?|@\/components\/ui\/(button|dialog)|@\/lib\/utils)$/},a=>({path:a.path,namespace:'ui'}));
  b.onLoad({filter:/.*/,namespace:'ui'},a=>({contents:shared[a.path]}));
 }}],
});
const css=await transform(await readFile('app/music-drop.css','utf8'),{loader:'css',minify:true});
const entry=await readFile(new URL('./entry.mjs',import.meta.url),'utf8');
await mkdir(output,{recursive:true});
await writeFile(join(output,mapName),html.replace(oldView,newView));
await writeFile(join(output,'jac-music-client.gz'),gzipSync(client.outputFiles[0].contents,{level:9}));
await writeFile(join(output,'jac-music-drop-entry.mjs'),entry.replaceAll('__PREVIOUS__',previous)
 .replace('MUSIC_CLIENT_PATH',JSON.stringify(newView)).replace('MUSIC_STYLE_PATH',JSON.stringify(cssPath))
 .replace('MUSIC_STYLES',JSON.stringify(css.code)));
