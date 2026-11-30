import application from './__PREVIOUS_ENTRY__';
import {payrollBenefitsHttp} from './jac-benefits-module.mjs';
import {core,navigation,calendar} from './jac-benefits-client.mjs';
export * from './__PREVIOUS_ENTRY__';
const original='__ORIGINAL_ASSET__',facade='/assets/jac-nomina-prestaciones-v3.js',rules='/assets/jac-calculo-prestaciones-v3.js',nav='/assets/jac-ficha-laboral-v2.js';
const assets=new Map([[facade,`export * from "${original}?original";export {calculate as __CALC_ALIAS__,closeIssues as __CLOSE_ALIAS__} from "${rules}";`],[rules,core],[nav,navigation],['/assets/jac-vacaciones-corte-v1.js',calendar]]);
for(const path of [facade,rules]){
  for(const version of [1,2]) assets.set(path.replace('-v3.js','-v'+version+'.js'),assets.get(path));
}
assets.set('/assets/jac-ficha-laboral-v1.js',navigation);
const pages=new Set(['/','/personal','/crm','/asistencia-equipo','/gastos-de-viaje','/agenda','/itinerarios','/alertas','/reglas','/conceptos','/archivo','/correos','/mi-cuenta','/usuarios','/musica','/fotografia']);
export default {
 ...application,
 async fetch(req,env,ctx){
  if(env.JAC_READY!=='1')return application.fetch(req,env,ctx);
  const url=new URL(req.url),path=url.pathname;
  if(path==='/nomina/prestaciones'||path==='/nomina/vacaciones')return payrollBenefitsHttp(req,inner=>application.fetch(inner,env,ctx));
  if(assets.has(path))return new Response(req.method==='GET'?assets.get(path):null,{status:['GET','HEAD'].includes(req.method)?200:405,headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}});
  const response=await application.fetch(req,env,ctx);
  if(req.method!=='GET'||response.status!==200||!(response.headers.get('Content-Type')||'').startsWith('text/html')||!(pages.has(path)||path.startsWith('/quincena/')||path.startsWith('/configuracion')))return response;
  return new HTMLRewriter().on('head',{element(el){el.prepend(`<script type="importmap">${JSON.stringify({imports:{[original]:facade}})}</script>`,{html:true});}}).on('body',{element(el){el.append(`<script defer src="${nav}"></script>`,{html:true});}}).transform(response);
 }
};
