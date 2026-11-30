import {benefitsPath,vacationPath,payrollBenefitsHttp} from '../lib/payroll-benefits-page';
import {crmHistoryHttp,crmHistoryPath} from '../lib/crm-history';
import {teamAttendance} from '../lib/team-attendance';
import {assistantHttp} from '../lib/assistants/http';
import {siigoHttp,probeSiigo} from '../lib/siigo/http';
import {dispatchPush} from '../lib/notifications';
import {runMaintenance} from '../lib/maintenance';
import {handleBirthdayApi,processBirthdayJobs} from '../lib/fans-birthday';
import {attendanceBoundary} from '../lib/attendance-http';
import application from './index';

type DeploymentEnv=Parameters<typeof application.fetch>[1]&{JAC_HOSTING?:string;JAC_READY?:string};
const publicFiles=new Set(['/favicon.svg','/manifest.webmanifest','/jac-music-logo.png','/jac-app-icon.png','/jac-push-sw.js','/jac-media-offline.js','/fotografia-offline.html','/musica-offline.html','/jac-music-offline.js','/jac-music-offline-shell.js','/file.svg','/globe.svg','/window.svg']);
// Generic application code only. Financial rows and documents stay behind API/session guards.
const reconciliationAssets=new Set(['/reconciliation/receipt-collection.js','/reconciliation/receipt-segmentation.js','/reconciliation/receipt-batch.js','/reconciliation/app.js','/reconciliation/files.js','/reconciliation/style.css','/reconciliation/jszip.min.js','/reconciliation/JSZip-LICENSE.md']);
const fanAssetRevision='internal-gallery-1';

export default {
  async scheduled(controller:{cron?:string},env:DeploymentEnv){
    if(env.JAC_READY!=='1')return;
    // Two independent invocations each start at most five generations. This
    // stays below Workers' six pending outgoing connections per invocation;
    // the database enforces ten active leases across both cron triggers.
    if(controller.cron==='0-59 * * * *')await processBirthdayJobs();
    else await Promise.all([runMaintenance(),probeSiigo(env).catch(()=>{})]);
  },
  async fetch(request:Request,env:DeploymentEnv,ctx:Parameters<typeof application.fetch>[2]){
    const url=new URL(request.url);
    if(url.pathname==='/.well-known/apple-app-site-association'&&['GET','HEAD'].includes(request.method))return Response.json({applinks:{details:[{appIDs:['AYHVYN8BJF.co.jacmusic.nomina'],components:[{'/':'/compartir/*'}]}]}},{headers:{'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}});
    if(['/_jac/transfer','/migracion','/api/hosting-transfer','/api/hosting-transfer-inventory'].includes(url.pathname))return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
    if(url.pathname==='/_jac/health'){
      return Response.json({service:'JAC',ready:env.JAC_READY==='1'},{headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
    }
    // A deployment alone cannot activate an empty database, send notifications
    // or expose the CRM. Readiness is a runtime secret set after migration QA;
    // it is deliberately absent from the build configuration and GitHub.
    if(env.JAC_READY!=='1')return new Response('JAC está preparando este entorno. El sitio habitual sigue disponible.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Retry-After':'3600','X-Robots-Tag':'noindex, nofollow'}});
    if(url.pathname===benefitsPath||url.pathname===vacationPath)return payrollBenefitsHttp(request,r=>application.fetch(r,env,ctx));
    if(url.pathname===crmHistoryPath)return crmHistoryHttp(request,env.DB);
    const assistant=await assistantHttp(request,env); if(assistant)return assistant;
    const siigo=await siigoHttp(request,env); if(siigo)return siigo;
    const team=await teamAttendance(request,env,id=>ctx.waitUntil(dispatchPush(id).catch(()=>{}))); if(team)return team;
    const attendance=await attendanceBoundary(request,env);if(attendance)return attendance;
    // Public fan experience has its own anonymous cookie, bot checks and bounded
    // queue. It never enters the administrative application's authentication.
    if(url.pathname==='/api/fans/cumpleanos')return handleBirthdayApi(request);
    if(url.pathname==='/cumple'||url.pathname==='/cumple/'||url.pathname==='/cumple/index.html'||url.pathname==='/cumpleanos'||url.pathname.startsWith('/cumpleanos/')){
      if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
      if(['/cumple/','/cumple/index.html','/cumpleanos','/cumpleanos/','/cumpleanos/index.html'].includes(url.pathname)){
        url.pathname='/cumple';
        return new Response(null,{status:308,headers:{Location:url.href,'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
      }
      if(url.pathname==='/cumple')url.pathname='/cumpleanos/';
      const response=await env.ASSETS.fetch(new Request(url,request));
      const fanPage=new Response(response.body,response);
      fanPage.headers.set('X-Content-Type-Options','nosniff');
      fanPage.headers.set('Referrer-Policy','no-referrer');
      fanPage.headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
      if(url.pathname==='/cumpleanos/'){
        fanPage.headers.set('Cache-Control','private, no-store');
        // Once per UI revision, ask supporting browsers to discard HTTP cache.
        // Cookies/storage remain intact; versioned JS/CSS cover other browsers.
        const seen=(request.headers.get('cookie')??'').split(';').map(value=>value.trim()).includes(`jac_fan_cache=${fanAssetRevision}`);
        if(!seen){
          fanPage.headers.set('Clear-Site-Data','"cache"');
          fanPage.headers.append('Set-Cookie',`jac_fan_cache=${fanAssetRevision}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`);
        }
      }else fanPage.headers.set('Cache-Control',url.pathname.endsWith('.png')?'public, max-age=31536000, immutable':'public, max-age=300');
      return fanPage;
    }
    // Public press release: static read-only assets, never CRM/session data.
    if(url.pathname==='/cumple-movistar'||url.pathname.startsWith('/cumple-movistar/')){
      if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
      if(url.pathname==='/cumple-movistar/'||url.pathname==='/cumple-movistar/index.html'){
        url.pathname='/cumple-movistar';
        return new Response(null,{status:308,headers:{Location:url.href,'Cache-Control':'public, max-age=300'}});
      }
      if(url.pathname==='/cumple-movistar')url.pathname='/cumple-movistar/';
      const response=await env.ASSETS.fetch(new Request(url,request));
      const press=new Response(response.body,response);
      press.headers.set('X-Content-Type-Options','nosniff');
      press.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
      press.headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
      press.headers.set('Cache-Control','public, max-age=300, stale-while-revalidate=3600');
      return press;
    }
    // The artist's rider is explicitly public. Keep its static namespace apart
    // from the application router and all authenticated API/document routes.
    if(url.pathname==='/rider'||url.pathname.startsWith('/rider/')||url.pathname==='/rider2'||url.pathname.startsWith('/rider2/')){
      if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
      if(url.pathname==='/rider'||url.pathname==='/rider2')url.pathname+='/';
      const response=await env.ASSETS.fetch(new Request(url,request));
      const rider=new Response(response.body,response);
      rider.headers.set('X-Content-Type-Options','nosniff');
      rider.headers.set('Referrer-Policy','strict-origin-when-cross-origin');
      rider.headers.set('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
      rider.headers.set('Cache-Control',url.pathname.endsWith('.pdf')?'public, max-age=3600':'public, max-age=300, stale-while-revalidate=86400');
      return rider;
    }
    // run_worker_first sends even CSS/JS here. Only public build files bypass
    // the application; APIs and private documents always retain their guards.
    if(['GET','HEAD'].includes(request.method)&&(url.pathname.startsWith('/assets/')||url.pathname.startsWith('/licenses/')||publicFiles.has(url.pathname)||reconciliationAssets.has(url.pathname)))return env.ASSETS.fetch(request);
    const response=await application.fetch(request,env,ctx);
    if(url.pathname.startsWith('/compartir/')){const protectedResponse=new Response(response.body,response);protectedResponse.headers.set('Cache-Control','private, no-store');protectedResponse.headers.set('Referrer-Policy','no-referrer');protectedResponse.headers.set('X-Robots-Tag','noindex, nofollow, noarchive');return protectedResponse;}
    return response;
  }
};
