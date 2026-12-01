import application from './__PREVIOUS__';
export * from './__PREVIOUS__';
import {shareAPI,publicPath,contactSharePath,crmProfileShareHttp} from './jac-crm-profile-shares.mjs';
import {integrateCards} from './client.mjs';
import {contactView,styles} from 'jac-record-assets';
const panel='/assets/jac-vista-crm-panel-v6.js',basePanel='/assets/jac-vista-crm-panel-v3.js';
const events='/assets/jac-eventos-empresario-v6.js',css='/assets/jac-ficha-empresario-v6.css';
let compiled;
export default {...application,async fetch(request,env,ctx){
 const url=new URL(request.url),p=url.pathname;
 if(env.JAC_READY!=='1')return application.fetch(request,env,ctx);
 if(p===shareAPI||p.startsWith(publicPath)||p.startsWith(contactSharePath))return crmProfileShareHttp(request);
 const fromProfile=url.searchParams.get('origen')==='empresarios',show=url.searchParams.get('show')||'';
 if(!PREVIOUS_HAS_SHARES&&p==='/crm/reconciliation'&&fromProfile&&/^[\w-]{1,160}$/.test(show)&&request.method==='GET'){
  const response=await application.fetch(request,env,ctx);
  if(response.status===401)return new HTMLRewriter().on('a[href^="/acceso?"]',{element(el){
   el.setAttribute('href','/acceso?returnTo='+encodeURIComponent('/crm/reconciliation?origen=empresarios&show='+encodeURIComponent(show)));
  }}).transform(response);
  if(!response.ok)return response;
  return new HTMLRewriter().on('script[src^="/reconciliation/app.js"]',{element(el){
   const src=new URL(el.getAttribute('src'),url);src.searchParams.set('ficha','evento-v1');el.setAttribute('src',src.pathname+src.search);
  }}).transform(response);
 }
 if(!PREVIOUS_HAS_SHARES&&p==='/reconciliation/app.js'&&url.searchParams.get('ficha')==='evento-v1'&&request.method==='GET'){
  url.searchParams.delete('ficha');
  const response=await application.fetch(new Request(url,request),env,ctx);
  if(!response.ok)return response;
  const source=await response.text(),assignment=/state\.shows\s*=\s*[\w$]+\.shows\s*;/;
  const focus="if(!state.jacOpenedProfile){const query=new URLSearchParams(location.search),id=query.get('show');if(query.get('origen')==='empresarios'&&id&&state.shows.some(show=>show.id===id)){state.showId=id;state.view='payments';state.page=1;state.filter='all';state.jacOpenedProfile=true;}}";
  // The original script stays responsible for authorization, payment editing and saving.
  const body=assignment.test(source)?source.replace(assignment,matched=>matched+focus):
   "if(new URLSearchParams(location.search).get('origen')==='empresarios'){const dest=new URL(location.href);dest.searchParams.set('origen','preparacion');location.replace(dest);}else{"+source+"\n}";
  return new Response(body,{headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
 }
 if(![panel,events,css].includes(p))return application.fetch(request,env,ctx);
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
 const headers={'Content-Type':p===css?'text/css; charset=utf-8':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'};
 if(request.method==='HEAD')return new Response(null,{headers});
 if(p===css||p===events)return new Response(p===css?styles:contactView,{headers});
 if(!compiled)compiled=(async()=>{
  const reply=await application.fetch(new Request(new URL(basePanel,url)),env,ctx);
  if(!reply.ok||reply.headers.get('Cache-Control')?.includes('no-store'))throw Error('El CRM anterior no está disponible.');
  return integrateCards(await reply.text());
 })();
 try{return new Response(await compiled,{headers});}catch{compiled=undefined;return new Response('export {default} from "'+basePanel+'";export * from "'+basePanel+'";',{headers:{...headers,'Cache-Control':'no-store'}});}
}};
