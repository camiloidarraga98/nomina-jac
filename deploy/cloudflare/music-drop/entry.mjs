import application from './__PREVIOUS__';
export * from './__PREVIOUS__';
import client from './jac-music-client.gz';

const scriptPath=MUSIC_CLIENT_PATH,stylePath=MUSIC_STYLE_PATH;
export default {
 ...application,
 fetch(request,env,ctx){
  const path=new URL(request.url).pathname;
  if(env.JAC_READY!=='1'||(path!==scriptPath&&path!==stylePath))return application.fetch(request,env,ctx);
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const script=path===scriptPath;
  const headers={
   'Content-Type':script?'application/javascript; charset=utf-8':'text/css; charset=utf-8',
   'Cache-Control':'public, max-age=31536000, immutable',
   'X-Content-Type-Options':'nosniff',
  };
  if(request.method==='HEAD')return new Response(null,{headers});
  const body=script?new Blob([client]).stream().pipeThrough(new DecompressionStream('gzip')):MUSIC_STYLES;
  return new Response(body,{headers});
 },
};
