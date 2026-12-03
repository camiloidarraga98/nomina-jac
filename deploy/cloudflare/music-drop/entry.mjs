import application from './__PREVIOUS__';
export * from './__PREVIOUS__';
import bundle from './jac-music-client.gz';

const paths=new Set(MUSIC_ASSET_PATHS),revision=MUSIC_OFFLINE_REVISION;
let assets;

// Keep the active push handlers. A new script revision triggers the existing
// install handler, which stores the updated public offline shell on the device.
async function serviceWorker(request,env,ctx){
 const headers=new Headers(request.headers);
 for(const name of ['If-None-Match','If-Modified-Since','If-Range','Range'])headers.delete(name);
 const original=await application.fetch(new Request(request.url,{method:request.method,headers}),env,ctx);
 if(original.status!==200)return original;
 const output=new Headers(original.headers);
 for(const name of ['Content-Length','Content-Encoding','ETag','Last-Modified'])output.delete(name);
 output.set('Cache-Control','no-cache');
 if(request.method==='HEAD')return new Response(null,{headers:output});
 const script=await original.text();
 return new Response(script.startsWith(revision)?script:revision+'\n'+script,{headers:output});
}
export default {
 ...application,
 async fetch(request,env,ctx){
  const path=new URL(request.url).pathname;
  if(env.JAC_READY!=='1')return application.fetch(request,env,ctx);
  if(path==='/jac-push-sw.js'&&['GET','HEAD'].includes(request.method))return serviceWorker(request,env,ctx);
  if(!paths.has(path))return application.fetch(request,env,ctx);
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const type=path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'text/html';
  const headers={'Content-Type':type+'; charset=utf-8','X-Content-Type-Options':'nosniff',
   'Cache-Control':path.startsWith('/assets/')?'public, max-age=31536000, immutable':'no-cache'};
  if(request.method==='HEAD')return new Response(null,{headers});
  assets??=new Response(new Blob([bundle]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  return new Response((await assets)[path],{headers});
 },
};
