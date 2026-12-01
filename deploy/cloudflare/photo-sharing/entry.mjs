import application from './__PREVIOUS__';
export * from './__PREVIOUS__';
import {isMediaPhotoSharePath,mediaPhotoShareHttp} from './jac-photo-share-api.mjs';
import {navigation,dialog} from './jac-photo-share-client.mjs';
const galleryScript='/assets/jac-foto-compartir-v1.js',dialogScript='/assets/jac-foto-dialogo-v1.js';
export default {
 ...application,
 async fetch(request,env,ctx){
  if(env.JAC_READY!=='1')return application.fetch(request,env,ctx);
  const path=new URL(request.url).pathname;
  if(isMediaPhotoSharePath(path))return mediaPhotoShareHttp(request);
  if(path===galleryScript||path===dialogScript){
   if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
   return new Response(request.method==='HEAD'?null:path===galleryScript?navigation:dialog,{headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
  }
  const response=await application.fetch(request,env,ctx);
  if(request.method!=='GET'||response.status!==200||!response.headers.get('content-type')?.startsWith('text/html'))return response;
  // The gallery can be opened from the JAC navigation without a document request.
  return new HTMLRewriter().on('script[src^="/assets/jac-ficha-laboral-"]',{element(el){el.after('<script defer src="'+galleryScript+'"></script>',{html:true});}}).transform(response);
 }
};
