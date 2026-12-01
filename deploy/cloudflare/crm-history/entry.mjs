// Additional entry for the deployed CRM client. Full builds use CrmPanel directly.
import application from './jac-siigo-entry.mjs';
import {crmHistoryHttp,crmHistoryPath,payrollRoute} from './crm-history-api.mjs';
import browser from './crm-history-browser.mjs';
export * from './jac-siigo-entry.mjs';

const scriptPath='/assets/jac-crm-show-history-v2.js';
const loaderPath='/assets/jac-crm-show-history-loader-v2.js';
const loader=`(()=>{function load(){const f=document.querySelector('.crm .crm-filters');if(!f)return;observer.disconnect();if(f.querySelector('[data-jac-history]'))return;const s=document.createElement('script');s.src='${scriptPath}';document.head.appendChild(s);}const observer=new MutationObserver(load);observer.observe(document.body,{childList:true,subtree:true});load();})();`;
export default {
  ...application,
  async fetch(request,env,ctx) {
    if(env.JAC_READY!=='1')return application.fetch(request,env,ctx);
    const path=new URL(request.url).pathname;
    if(path===crmHistoryPath)return crmHistoryHttp(request,env.DB);
    const historyAsset=path.replace(/(jac-crm-show-history(?:-loader)?)-v1\.js$/,'$1-v2.js');
    if(historyAsset===loaderPath||historyAsset===scriptPath)return new Response(request.method==='GET'?(historyAsset===loaderPath?loader:browser):null,{
      status:['GET','HEAD'].includes(request.method)?200:405,
      headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'}
    });
    const response=await application.fetch(request,env,ctx);
    if(request.method!=='GET'||response.status!==200||!response.headers.get('Content-Type')?.startsWith('text/html'))return response;
    if(payrollRoute(path)===null)return response;
    return new HTMLRewriter().on('body',{element(el){el.append(`<script defer src="${loaderPath}"></script>`,{html:true});}}).transform(response);
  }
};
