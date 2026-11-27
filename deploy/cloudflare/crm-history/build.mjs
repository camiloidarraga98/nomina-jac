// Build the three additive modules for a release over the existing Worker.
import {build} from 'esbuild';
import {copyFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const out=process.argv[2];
if(!out)throw Error('Indica el directorio de salida de los módulos.');
const here=fileURLToPath(new URL('.',import.meta.url));
await mkdir(out,{recursive:true});
const client=await build({entryPoints:[resolve(here,'navigation.tsx')],bundle:true,minify:true,
  platform:'browser',target:'es2022',write:false,define:{'process.env.NODE_ENV':'"production"'}});
await writeFile(resolve(out,'crm-history-browser.mjs'),'export default '+JSON.stringify(client.outputFiles[0].text)+';\n');
await build({entryPoints:[resolve(here,'api.ts')],outfile:resolve(out,'crm-history-api.mjs'),
  format:'esm',platform:'neutral',minify:true,bundle:true,external:['node:*'],mainFields:['module','main']});
await copyFile(resolve(here,'entry.mjs'),resolve(out,'jac-crm-history-entry.mjs'));
