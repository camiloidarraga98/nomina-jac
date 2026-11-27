import {payrollRoute} from '../payroll-navigation';

const scriptPath='/crm/siigo/navigation.js';
// Older deployed CRM bundles already identify their show dialog with its title
// and ISO date. Resolve that pair on the server; ambiguous events stay a choice.
const navigation=`(()=>{
  const update=()=>{
    for(const tabs of document.querySelectorAll('[role="tablist"][aria-label="Secciones del show"]')){
      const dialog=tabs.closest('[role="dialog"]');
      const totals=dialog?.querySelector('.crm-account-totals');
      if(!totals||dialog.querySelector('[data-siigo-show]'))continue;
      const title=document.getElementById(dialog.getAttribute('aria-labelledby')||'')?.textContent?.trim()||'';
      const description=document.getElementById(dialog.getAttribute('aria-describedby')||'')?.textContent||'';
      const date=description.match(/\\d{4}-\\d{2}-\\d{2}/)?.[0]||'';
      const u=new URL('/crm/siigo',location.origin);
      if(title)u.searchParams.set('q',title);
      if(date)u.searchParams.set('date',date);
      if(title&&date)u.searchParams.set('exact','1');
      let link=dialog.querySelector('[data-siigo-legacy]');
      if(!link){link=document.createElement('a');link.dataset.siigoLegacy='1';link.className='crm-siigo-link';link.textContent='Facturas y recibos de Siigo';link.target='_blank';link.rel='noopener';totals.after(link);}
      if(link.href!==u.href)link.href=u.href;
    }
  };
  let frame;const changed=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;update()});};
  new MutationObserver(changed).observe(document.body,{childList:true,subtree:true,characterData:true});update();
})();`;
export function siigoNavigationScript(request:Request) {
  if(new URL(request.url).pathname!==scriptPath)return null;
  return new Response(request.method==='GET'?navigation:null,{status:['GET','HEAD'].includes(request.method)?200:405,
    headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public,max-age=300','X-Content-Type-Options':'nosniff'}});
}
export function includeSiigoNavigation(request:Request,response:Response){
  if(request.method!=='GET'||response.status!==200||!response.headers.get('Content-Type')?.startsWith('text/html')||
    payrollRoute(new URL(request.url).pathname)===null)return response;
  return new HTMLRewriter().on('body',{element(el){el.append(`<script defer src="${scriptPath}"></script>`,{html:true});}}).transform(response);
}
