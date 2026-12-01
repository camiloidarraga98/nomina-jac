import { randomToken, tokenHash } from '../payroll-auth-crypto';
import { AccessError, adminSession, base, callbackUrl, checkOrigin, commonHeaders, fields, formBody, manager, newAccessToken,
  now, originFor, portal, selectScopes, single } from './access';
import { cancellationScope, readScopes, scopeLabels, type Scope } from './catalog';

export const escapeHtml=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function page(title:string,body:string,status=200,formOrigin='') {
  const html=`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(title)} · JAC</title><style>
    *{box-sizing:border-box}body{margin:0;background:#f3f6f9;color:#17394b;font:16px/1.55 system-ui,sans-serif}header{background:#123245;padding:.85rem max(1.25rem,calc((100vw - 52rem)/2));color:white}header a{color:white;text-decoration:none;white-space:nowrap}
    main{max-width:54rem;margin:2.5rem auto;padding:0 1rem}h1{font-size:clamp(1.7rem,5vw,2.4rem);line-height:1.12}h2{font-size:1.15rem;margin:0 0 .65rem}
    section,article{background:white;border:1px solid #d6e1e8;border-radius:.8rem;margin:1rem 0;padding:1.15rem}p{margin:.5rem 0 1rem}a{color:#056a9f}
    label{display:block;margin:.6rem 0}.field{display:block;width:100%;border:1px solid #adbfcb;border-radius:.4rem;padding:.6rem;color:inherit;background:#fff;font:inherit}
    fieldset{border:1px solid #d6e1e8;border-radius:.5rem;margin:1rem 0}legend{padding:0 .35rem}.checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(13rem,1fr));gap:0 1rem}
    button{background:#076da3;color:white;border:0;border-radius:.4rem;padding:.6rem 1rem;font:inherit;cursor:pointer}.secondary{background:white;color:#8b3030;border:1px solid #d9bdbd}
    code{overflow-wrap:anywhere}.credential{background:#eef6fa;padding:1rem;display:block;user-select:all}small{color:#496677}summary{cursor:pointer;color:#056a9f}details[open]>summary{margin-bottom:.8rem}
    </style><header><a href="/">JAC MUSIC &nbsp; / &nbsp; Gestión</a></header><main><h1>${escapeHtml(title)}</h1>${body}</main></html>`;
  // HTML forms need their same-origin Origin header on POST (including in Safari and Chromium).
  return new Response(html,{status,headers:{...commonHeaders,'Referrer-Policy':'same-origin','Content-Type':'text/html; charset=utf-8','X-Frame-Options':'DENY',
    'Content-Security-Policy':`default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'${formOrigin?' '+formOrigin:''}`}});
}
export const back=`<p><a href="${portal}">Volver a mis conexiones</a></p>`;
export const go=(path:string)=>new Response(null,{status:303,headers:{...commonHeaders,Location:path}});
export const signIn=(url:URL)=>go('/acceso?returnTo='+encodeURIComponent(url.pathname+url.search));
const date=(seconds:number)=>new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeZone:'America/Bogota'}).format(seconds*1000);
type Connection={id:string;name:string;kind:string;scopes:string;expires_at:number;user_version:number;redirect_uri:string|null;revoked_at:number|null};
export const cancellationField=`<fieldset><legend>Acciones</legend><label><input type="checkbox" name="cancel_events" value="yes"> ${scopeLabels[cancellationScope]}</label></fieldset>`;
const names=(s:string)=>fields(s).map(k=>scopeLabels[k as Scope]).filter(Boolean).join(' · ');
function dashboard(origin:string,grants:Connection[],version:number) {
  const list=grants.map(g=>{
    const active=!g.revoked_at && g.expires_at>now() && g.user_version===version;
    const status=g.revoked_at?'Revocada':g.user_version!==version?'Permisos de cuenta actualizados':g.expires_at<=now()?'Vencida':'Activa';
    const method=g.kind==='automatic'?'MCP automático':g.kind==='oauth'?'OAuth con PKCE':'Clave API';
    return `<article><h2>${escapeHtml(g.name)}</h2><p>${status} · ${method} · Vence el ${date(g.expires_at)}</p>
      <p>${escapeHtml(names(g.scopes))}</p>${g.kind==='automatic' && g.redirect_uri?`<p>Destino autorizado · <strong>${escapeHtml(new URL(g.redirect_uri).host)}</strong></p>`:''}
      ${g.kind==='oauth'?`<p>ID de cliente <code>${escapeHtml(g.id)}</code><br>Retorno <code>${escapeHtml(g.redirect_uri)}</code></p>`:''}
      ${active?`<form method="post"><input type="hidden" name="action" value="revoke"><input type="hidden" name="id" value="${escapeHtml(g.id)}"><button class="secondary">Revocar acceso</button></form>`:''}</article>`;
  }).join('');
  const checkboxes=readScopes.map(k=>`<label><input type="checkbox" name="scope" value="${k}"> ${scopeLabels[k]}</label>`).join('');
  return page('Conexiones para asistentes',`
    <section><h2>Conectar un chatbot</h2><p>Copia esta dirección en la opción de agregar un servidor MCP de tu chatbot.</p>
    <code class="credential">${origin}/mcp</code><p>Elige OAuth y pulsa Conectar. JAC te mostrará el destino y te pedirá elegir las áreas de consulta y las acciones que autorizas.</p></section>
    <h2>Mis conexiones</h2>${list||'<p>Aún no has autorizado ningún chatbot.</p>'}
    <section><details><summary>Configuración manual para API u OAuth</summary>
    <p>Si el chatbot pide una clave, un ID de cliente o un <a href="${base}/openapi.json">esquema OpenAPI</a>, crea aquí su conexión.</p>
    <form method="post"><input type="hidden" name="action" value="create">
    <label>Nombre del chatbot o integración<input class="field" name="name" required maxlength="80" placeholder="Ej. Asistente de contabilidad"></label>
    <label>Autenticación<select name="kind" class="field"><option value="key">Clave API (Bearer)</option><option value="oauth">OAuth con PKCE</option></select></label>
    <label>URL de retorno para OAuth<input class="field" type="url" name="redirect" placeholder="Copia la URL exacta que indica el chatbot"></label>
    <details><summary>Acceso directo desde un navegador</summary><label>Origen web autorizado<input type="url" class="field" name="browser_origin" placeholder="https://mi-asistente.example"></label><small>Opcional. Para OAuth se usa el origen de la URL de retorno si dejas este campo vacío.</small></details>
    <fieldset><legend>Acceso de lectura</legend><label><input type="radio" name="access" value="selected" checked> Solo las áreas que marque</label>
    <div class="checks">${checkboxes}</div><label><input type="radio" name="access" value="all"> Todas las áreas actuales</label></fieldset>${cancellationField}
    <label>Vigencia<select class="field" name="days"><option value="30">30 días</option><option value="7">7 días</option><option value="90">90 días</option></select></label>
    <button>Crear conexión</button></form></details></section>`);
}
export async function management(request:Request,db:D1Database,url:URL) {
  if(!['GET','POST'].includes(request.method)) return new Response(null,{status:405,headers:{...commonHeaders,Allow:'GET, POST'}});
  if(request.method==='POST') checkOrigin(request,true);
  const actor=await manager(db,request);
  if(!actor) return signIn(url);
  if(request.method==='GET'){
    const rows=await db.prepare(`SELECT id,name,kind,scopes,user_version,expires_at,revoked_at,redirect_uri FROM jac_assistant_connections
      WHERE user_id=(SELECT id FROM (${adminSession})) ORDER BY (revoked_at IS NULL AND expires_at>unixepoch() AND user_version=?) DESC,created_at DESC,id LIMIT 100`)
      .bind(actor.hash,actor.version).all<Connection>();
    return dashboard(originFor(url),rows.results,actor.version);
  }
  const form=await formBody(request);
  if(single(form,'action')==='revoke'){
    const id=single(form,'id');
    await db.prepare(`UPDATE jac_assistant_connections SET revoked_at=unixepoch(),token_hash=NULL,refresh_hash=NULL
      WHERE id=? AND revoked_at IS NULL AND user_id=(SELECT id FROM (${adminSession}))`).bind(id,actor.hash).run();
    return go(portal);
  }
  if(single(form,'action')!=='create') throw new AccessError(400,'Operación desconocida.');
  const name=single(form,'name').trim(),kind=single(form,'kind'),days=Number(single(form,'days'));
  if(!name||name.length>80||!['key','oauth'].includes(kind)||![7,30,90].includes(days)) throw new AccessError(400,'Revisa el nombre, el tipo y la vigencia.');
  const access=single(form,'access');
  if(!['selected','all'].includes(access)) throw new AccessError(400,'Elige el acceso de lectura.');
  const reads:string[]=access==='all'?readScopes:form.getAll('scope');
  if(reads.includes(cancellationScope))throw new AccessError(400,'Selecciona la cancelación en Acciones.');
  const selected=selectScopes([...reads,...(single(form,'cancel_events')==='yes'?[cancellationScope]:[])]).join(' ');
  const uri=kind==='oauth'?callbackUrl(single(form,'redirect').trim()):null;
  const web=single(form,'browser_origin').trim(),browserOrigin=web?new URL(callbackUrl(web)).origin:uri?new URL(uri).origin:'';
  if(web && web!==browserOrigin && web!==browserOrigin+'/') throw new AccessError(400,'El origen web contiene solo protocolo, dominio y puerto.');
  const token=kind==='key'?newAccessToken():null,id='jac_'+randomToken(),expiry=now()+days*86400;
  const saved=await db.prepare(`INSERT INTO jac_assistant_connections
    (id,user_id,user_version,name,kind,scopes,redirect_uri,browser_origin,token_hash,token_scopes,token_until,created_at,expires_at)
    SELECT ?,a.id,a.version,?,?,?,?,?,?,?,?,unixepoch(),? FROM (${adminSession}) a WHERE
    (SELECT count(*) FROM jac_assistant_connections WHERE user_id=a.id AND user_version=a.version AND revoked_at IS NULL AND expires_at>unixepoch())<40`)
    .bind(id,name,kind,selected,uri,browserOrigin,token?tokenHash(token):null,token?selected:'',token?expiry:0,expiry,actor.hash).run();
  if(saved.meta.changes!==1) throw new AccessError(409,'Verifica tu sesión y el máximo de 40 conexiones activas.');
  const details=token?`<p>Copia esta clave ahora y guárdala en el campo de credenciales privadas del chatbot. JAC la muestra una sola vez.</p>
    <code class="credential">${token}</code><p>Elige autenticación Bearer. Si el cliente pide un encabezado, usa <code>Authorization: Bearer</code> seguido de un espacio y tu clave.</p>`
    :`<p>Introduce este ID de cliente en el chatbot, selecciona OAuth público con PKCE (S256) y deja vacío el secreto de cliente.</p><code class="credential">${id}</code>
      <p>Cuando el chatbot abra JAC, revisa los permisos y pulsa Autorizar.</p>`;
  return page('Conexión creada',`<section><h2>${escapeHtml(name)}</h2>${details}<p>Servidor MCP &nbsp;<code>${originFor(url)}/mcp</code></p>
    <p>Acceso hasta el ${date(expiry)} · ${escapeHtml(names(selected))}</p></section>${back}`,201);
}
