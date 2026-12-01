import { createHash } from 'node:crypto';
import { randomToken, tokenHash } from '../payroll-auth-crypto';
import { AccessError, adminSession, authorizePath, checkOrigin, commonHeaders, fields, formBody, json, liveConnections,
  manager, newAccessToken, now, originFor, registerPath, selectScopes, single, tokenPath } from './access';
import { cancellationScope, scopes, scopeLabels, type Scope } from './catalog';
import { cancellationField, escapeHtml as esc, go, page, signIn } from './portal';
import { acceptsRedirect, clientMethods, manualClientId, oauthCors, oauthError, readRegistration, tokenClient, type PresentedClient } from './registration';

export function metadata(origin:string, server:boolean, automatic:boolean) {
  return json(server ? {
    issuer:origin, authorization_endpoint:origin+authorizePath, token_endpoint:origin+tokenPath,
    ...(automatic ? {registration_endpoint:origin+registerPath} : {}),
    response_types_supported:['code'], grant_types_supported:['authorization_code','refresh_token'],
    token_endpoint_auth_methods_supported:automatic ? clientMethods : ['none'],
    code_challenge_methods_supported:['S256'], scopes_supported:[...scopes, 'offline_access'],
  } : {resource:origin+'/mcp', authorization_servers:[origin], bearer_methods_supported:['header'], scopes_supported:scopes}, 200, oauthCors);
}

type Actor = NonNullable<Awaited<ReturnType<typeof manager>>>;
type Client = {id:string; name:string; redirect_uri:string; scopes:string};
type Grant = Client & {user_id:string; kind:string; expires_at:number; token_scopes:string};
const resourceOk=(value:string, origin:string)=>!value || value===origin+'/mcp';
const automaticGrantId=(clientId:string, userId:string)=>'jac_link_'+tokenHash(JSON.stringify([clientId,userId]));

function oauthRedirect(uri:string, state:string, key:string, value:string) {
  const target=new URL(uri);
  target.searchParams.set(key,value);
  if(state) target.searchParams.set('state',state);
  return go(target.href);
}

function consentPage(name:string, uri:string, allowed:Scope[], automatic:boolean) {
  const reads=allowed.filter(s=>s!==cancellationScope);
  const options=reads.map(s=>`<label><input type="checkbox" name="scope" value="${s}" checked> ${esc(scopeLabels[s])}</label>`).join('');
  const permissionFields=automatic ? `${reads.length?`<fieldset><legend>Áreas que puede consultar</legend><div class="checks">${options}</div></fieldset>`:''}
    <label>Vigencia<select class="field" name="days"><option value="30">30 días</option><option value="7">7 días</option><option value="90">90 días</option></select></label>`
    : reads.length?`<ul>${reads.map(s=>`<li>${esc(scopeLabels[s])}</li>`).join('')}</ul>`:'';
  return page('Autorizar conexión', `<section><h2>${esc(name)}</h2>
    <p>Puedes revocar esta conexión en <strong>Mis conexiones</strong>.</p>
    <p>La autorización volverá a <strong>${esc(new URL(uri).host)}</strong>.</p>
    <form method="post">${permissionFields}${allowed.includes(cancellationScope)?cancellationField:''}<button name="decision" value="allow">Autorizar</button>
    <button class="secondary" name="decision" value="deny">Cancelar</button></form></section>`,200,new URL(uri).origin);
}

function saveAutomaticGrant(db:D1Database, actor:Actor, client:Client, selected:string, days:number) {
  // A fresh consent replaces this installation's previous approval. Separate
  // registrations and separate JAC users have separate grants and revocation.
  return db.prepare(`INSERT INTO jac_assistant_connections
    (id,user_id,user_version,name,kind,scopes,redirect_uri,browser_origin,created_at,expires_at)
    SELECT ?,a.id,a.version,?,'automatic',?,?,?,unixepoch(),? FROM (${adminSession}) a WHERE
      EXISTS(SELECT 1 FROM jac_assistant_connections WHERE id=? AND user_id=a.id AND user_version=a.version AND revoked_at IS NULL AND expires_at>unixepoch())
      OR (SELECT count(*) FROM jac_assistant_connections WHERE user_id=a.id AND user_version=a.version AND revoked_at IS NULL AND expires_at>unixepoch())<40
    ON CONFLICT(id) DO UPDATE SET user_version=excluded.user_version,name=excluded.name,scopes=excluded.scopes,redirect_uri=excluded.redirect_uri,
      browser_origin=excluded.browser_origin,expires_at=excluded.expires_at,revoked_at=NULL,token_hash=NULL,token_scopes='',token_until=0,refresh_hash=NULL
    WHERE jac_assistant_connections.kind='automatic' AND jac_assistant_connections.user_id=excluded.user_id`)
    .bind(client.id,client.name,selected,client.redirect_uri,new URL(client.redirect_uri).origin,now()+days*86400,actor.hash,client.id);
}

export async function authorize(request:Request, db:D1Database, url:URL, key?:string) {
  if(!['GET','POST'].includes(request.method))return new Response(null,{status:405,headers:{...commonHeaders,Allow:'GET, POST'}});
  if(request.method==='POST')checkOrigin(request,true);
  const params=url.searchParams, origin=originFor(url);
  const clientId=single(params,'client_id'), uri=single(params,'redirect_uri'), state=single(params,'state');
  const challenge=single(params,'code_challenge'), scope=single(params,'scope');
  const registration=readRegistration(clientId,key);
  if(state.length>1024 || url.search.length>8192 || (!registration && !manualClientId(clientId)))
    throw new AccessError(400,'Solicitud OAuth inválida.');
  if(registration && !acceptsRedirect(registration,uri)) throw new AccessError(400,'La URL de retorno no coincide con la del chatbot.');
  const actor=await manager(db,request);
  if(!actor)return signIn(url);
  const client:Client|null=registration ? {
    id:automaticGrantId(clientId,actor.id), name:registration.name, redirect_uri:uri, scopes:(registration.permissions ?? scopes).join(' '),
  } : await db.prepare(`SELECT g.id,g.name,g.redirect_uri,g.scopes ${liveConnections}
      AND g.kind='oauth' AND g.id=? AND g.user_id=(SELECT id FROM (${adminSession}))`).bind(clientId,actor.hash).first<Client>();
  if(!client || client.redirect_uri!==uri)throw new AccessError(400,'El cliente OAuth o la URL de retorno no coinciden con la conexión registrada en JAC.');
  if(single(params,'response_type')!=='code')return oauthRedirect(uri,state,'error','unsupported_response_type');
  if(!resourceOk(single(params,'resource'),origin))return oauthRedirect(uri,state,'error','invalid_target');
  if(single(params,'code_challenge_method')!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(challenge))return oauthRedirect(uri,state,'error','invalid_request');
  const requested=fields(scope), offline=requested.includes('offline_access') && (registration?.refresh ?? true);
  if(requested.some(s=>s!=='offline_access' && !scopes.includes(s as Scope)))return oauthRedirect(uri,state,'error','invalid_scope');
  const dataScopes=requested.filter(s=>s!=='offline_access');
  const allowed=scopes.filter(s=>fields(client.scopes).includes(s) && (!dataScopes.length || dataScopes.includes(s)));
  if(!allowed.length)return oauthRedirect(uri,state,'error','invalid_scope');
  if(request.method==='GET')return consentPage(client.name,uri,allowed,!!registration);

  const form=await formBody(request);
  if(single(form,'decision')!=='allow')return oauthRedirect(uri,state,'error','access_denied');
  const reads:string[]=registration?form.getAll('scope'):allowed.filter(s=>s!==cancellationScope);
  if(reads.includes(cancellationScope))throw new AccessError(400,'Selecciona la cancelación en Acciones.');
  const selected=selectScopes([...reads,...(single(form,'cancel_events')==='yes'?[cancellationScope]:[])],allowed);
  const permissions=selected.join(' '), code='jac_code_'+randomToken();
  const steps=[db.prepare('DELETE FROM jac_assistant_codes WHERE expires_at<=unixepoch()')];
  if(registration){
    const days=Number(single(form,'days') || '30');
    if(![7,30,90].includes(days))throw new AccessError(400,'Selecciona una vigencia válida.');
    steps.push(saveAutomaticGrant(db,actor,client,permissions,days));
    steps.push(db.prepare(`DELETE FROM jac_assistant_codes WHERE client_id=? AND EXISTS(
      SELECT g.id ${liveConnections} AND g.id=? AND g.user_id=(SELECT id FROM (${adminSession})))`).bind(client.id,client.id,actor.hash));
  }
  steps.push(db.prepare(`INSERT INTO jac_assistant_codes(hash,client_id,challenge,scopes,expires_at)
    SELECT ?,g.id,?,?,unixepoch()+300 ${liveConnections} AND g.id=? AND g.redirect_uri=?
    AND g.user_id=(SELECT id FROM (${adminSession}))`).bind(tokenHash(code),challenge,permissions+(offline?' offline_access':''),client.id,uri,actor.hash));
  const changes=await db.batch(steps);
  if(registration && changes[1].meta.changes!==1)throw new AccessError(409,'Verifica tu sesión y el máximo de 40 conexiones activas.');
  if(changes.at(-1)?.meta.changes!==1)throw new AccessError(403,'La conexión cambió antes de confirmar.');
  return oauthRedirect(uri,state,'code',code);
}

async function findGrant(db:D1Database, client:PresentedClient, column:'id'|'refresh_hash', value:string) {
  const row=await db.prepare(`SELECT g.id,g.user_id,g.kind,g.scopes,g.expires_at,g.redirect_uri,g.token_scopes ${liveConnections}
    AND g.${column}=?`).bind(value).first<Grant>();
  if(!row)return null;
  if(client.registration)return row.kind==='automatic' && row.id===automaticGrantId(client.id,row.user_id) ? row : null;
  return row.kind==='oauth' && row.id===client.id ? row : null;
}

export async function exchange(request:Request, db:D1Database, url:URL, key?:string) {
  if(request.method!=='POST')return new Response(null,{status:405,headers:{...commonHeaders,Allow:'POST'}});
  const form=await formBody(request);
  if(!resourceOk(single(form,'resource'),originFor(url)))return oauthError('invalid_target');
  const client=tokenClient(request,form,key);
  if(!client)return oauthError('invalid_client',401);
  const kind=single(form,'grant_type');
  const refreshAllowed=client.registration?.refresh ?? true;
  const token=newAccessToken(), refresh=refreshAllowed ? 'jac_refresh_'+randomToken() : null;
  const refreshHash=refresh ? tokenHash(refresh) : null;
  const issued=`UPDATE jac_assistant_connections SET token_hash=?,refresh_hash=?,token_until=?,token_scopes=?
    WHERE id IN (SELECT g.id ${liveConnections} AND g.id=?)`;
  let permissions:string, until:number;
  if(kind==='authorization_code'){
    const verifier=single(form,'code_verifier'), code=single(form,'code');
    if(!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)||!/^jac_code_[A-Za-z0-9_-]{43}$/.test(code))return oauthError('invalid_grant');
    const challenge=createHash('sha256').update(verifier).digest('base64url'), hash=tokenHash(code);
    const validCode='hash=? AND challenge=? AND expires_at>unixepoch()';
    const record=await db.prepare(`SELECT client_id,scopes FROM jac_assistant_codes WHERE ${validCode}`).bind(hash,challenge).first<{client_id:string;scopes:string}>();
    if(!record)return oauthError('invalid_grant');
    const grant=await findGrant(db,client,'id',record.client_id);
    if(!grant || grant.redirect_uri!==single(form,'redirect_uri'))return oauthError('invalid_grant');
    until=Math.min(now()+3600,grant.expires_at);
    permissions=record.scopes;
    const condition=validCode+' AND client_id=?', args=[hash,challenge,grant.id];
    const [saved,consumed]=await db.batch([
      db.prepare(`${issued} AND EXISTS(SELECT 1 FROM jac_assistant_codes WHERE ${condition})`)
        .bind(tokenHash(token),refreshHash,until,permissions,grant.id,...args),
      db.prepare(`DELETE FROM jac_assistant_codes WHERE ${condition}`).bind(...args),
    ]);
    if(saved.meta.changes!==1||consumed.meta.changes!==1)return oauthError('invalid_grant');
  }else if(kind==='refresh_token'){
    if(!refreshAllowed)return oauthError('unauthorized_client');
    const previous=single(form,'refresh_token');
    if(!/^jac_refresh_[A-Za-z0-9_-]{43}$/.test(previous))return oauthError('invalid_grant');
    const previousHash=tokenHash(previous);
    const grant=await findGrant(db,client,'refresh_hash',previousHash);
    if(!grant)return oauthError('invalid_grant');
    const requested=single(form,'scope');
    const subset=requested ? fields(requested) : fields(grant.token_scopes);
    if(!subset.some(s=>s!=='offline_access') || subset.some(s=>!fields(grant.token_scopes).includes(s) || (s!=='offline_access'&&!fields(grant.scopes).includes(s))))
      return oauthError('invalid_scope');
    permissions=[...scopes,'offline_access'].filter(s=>subset.includes(s)).join(' ');
    until=Math.min(now()+3600,grant.expires_at);
    const saved=await db.prepare(`${issued} AND refresh_hash=? AND token_scopes=?`)
      .bind(tokenHash(token),refreshHash,until,permissions,grant.id,previousHash,grant.token_scopes).run();
    if(saved.meta.changes!==1)return oauthError('invalid_grant');
  }else{return oauthError('unsupported_grant_type');}
  return json({access_token:token,token_type:'Bearer',expires_in:Math.max(1,until-now()),scope:permissions,
    ...(refresh ? {refresh_token:refresh} : {})},200,oauthCors);
}
