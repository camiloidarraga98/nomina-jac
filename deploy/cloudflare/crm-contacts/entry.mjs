import application from './__PREVIOUS__';
export * from './__PREVIOUS__';
import {includeContactEvents} from './jac-contact-client.mjs';
import {contactView} from './jac-contact-view.mjs';
const original='/assets/__CRM_ASSET__',panel='/assets/jac-empresarios-crm-v1.js',view='/assets/jac-eventos-empresario-v1.js';
let client;
export default {
 ...application,
 async fetch(request,env,ctx){
  const path=new URL(request.url).pathname;
  if(env.JAC_READY!=='1'||(path!==panel&&path!==view))return application.fetch(request,env,ctx);
  const headers={'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'};
  if(request.method==='HEAD')return new Response(null,{headers});
  if(request.method!=='GET')return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  if(path===view)return new Response(contactView,{headers});
  try{
   client??=env.ASSETS.fetch(new URL(original,request.url).href).then(async asset=>{
    if(!asset.ok)throw Error('Módulo del CRM no disponible.');
    return includeContactEvents(await asset.text());
   });
   return new Response(await client,{headers});
  }catch{
   client=undefined;
   console.error('No se pudo integrar el historial de conciliación en la ficha.');
   return new Response('export {default} from "'+original+'?original";export * from "'+original+'?original";',{headers:{...headers,'Cache-Control':'no-store'}});
  }
 }
};
