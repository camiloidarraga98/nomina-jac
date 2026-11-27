import { createHash } from 'node:crypto';
import { randomToken, tokenHash } from '../payroll-auth-crypto';
import { AccessError, adminSession, authorizePath, checkOrigin, commonHeaders, fields, formBody, json, liveConnections, manager,
  newAccessToken, now, originFor, selectScopes, single, tokenPath } from './access';
import { scopes, scopeLabels, type Scope } from './catalog';
import { escapeHtml as esc, go, page, signIn } from './portal';

export function metadata(origin:string,server:boolean) {
  return json(server?{issuer:origin,authorization_endpoint:origin+authorizePath,token_endpoint:origin+tokenPath,
    response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],
    token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256'],scopes_supported:scopes}
    :{resource:origin+'/mcp',authorization_servers:[origin],bearer_methods_supported:['header'],scopes_supported:scopes},
  200,{'Access-Control-Allow-Origin':'*'});
}
type Client={id:string;name:string;redirect_uri:string;scopes:string;expires_at:number};
const resourceOk=(value:string,origin:string)=>!value||value===origin+'/mcp';
function oauthRedirect(uri:string,state:string,key:string,value:string){
  const target=new URL(uri);
  target.searchParams.set(key,value);
  if(state)target.searchParams.set('state',state);
  return go(target.href);
}
export async function authorize(request:Request,db:D1Database,url:URL) {
  if(!['GET','POST'].includes(request.method))return new Response(null,{status:405,headers:{...commonHeaders,Allow:'GET, POST'}});
  if(request.method==='POST') checkOrigin(request,true);
  const params=url.searchParams,origin=originFor(url);
  const clientId=single(params,'client_id'),uri=single(params,'redirect_uri'),state=single(params,'state');
  const challenge=single(params,'code_challenge'),scope=single(params,'scope');
  if(state.length>1024||url.search.length>5000||!/^jac_[A-Za-z0-9_-]{43}$/.test(clientId))throw new AccessError(400,'Solicitud OAuth inválida.');
  const actor=await manager(db,request); if(!actor)return signIn(url);
  const client=await db.prepare(`SELECT g.id,g.name,g.redirect_uri,g.scopes,g.expires_at ${liveConnections}
    AND g.kind='oauth' AND g.id=? AND g.user_id=(SELECT id FROM (${adminSession}))`).bind(clientId,actor.hash).first<Client>();
  if(!client||client.redirect_uri!==uri) throw new AccessError(400,'El cliente OAuth o la URL de retorno no coinciden con la conexión registrada en JAC.');
  if(single(params,'response_type')!=='code') return oauthRedirect(uri,state,'error','unsupported_response_type');
  if(!resourceOk(single(params,'resource'),origin)) return oauthRedirect(uri,state,'error','invalid_target');
  if(single(params,'code_challenge_method')!=='S256'||!/^[A-Za-z0-9_-]{43}$/.test(challenge))return oauthRedirect(uri,state,'error','invalid_request');
  const requested=scope?fields(scope):fields(client.scopes);
  if(!requested.length||requested.some(s=>!scopes.includes(s as Scope))) return oauthRedirect(uri,state,'error','invalid_scope');
  // Clients may request the entire advertised catalog. Consent and the token
  // describe the intersection with the permissions registered by this owner.
  const permitted=requested.filter(s=>fields(client.scopes).includes(s));
  if(!permitted.length)return oauthRedirect(uri,state,'error','invalid_scope');
  const allowed=selectScopes(permitted,fields(client.scopes));
  if(request.method==='GET')return page('Autorizar conexión',`<section><h2>${esc(client.name)}</h2>
    <p>Esta conexión solicita consultar las siguientes áreas con tu cuenta administradora.</p><ul>${allowed.map(s=>`<li>${esc(scopeLabels[s])}</li>`).join('')}</ul>
    <p>JAC devolverá la autorización a <strong>${esc(new URL(uri).host)}</strong>.</p>
    <form method="post"><button name="decision" value="allow">Autorizar</button> <button class="secondary" name="decision" value="deny">Cancelar</button></form></section>`,
    200,new URL(uri).origin);
  const decision=single(await formBody(request),'decision');
  if(decision!=='allow')return oauthRedirect(uri,state,'error','access_denied');
  const code='jac_code_'+randomToken();
  const [,saved]=await db.batch([
    db.prepare('DELETE FROM jac_assistant_codes WHERE expires_at<=unixepoch()'),
    db.prepare(`INSERT INTO jac_assistant_codes(hash,client_id,challenge,scopes,expires_at)
      SELECT ?,g.id,?,?,unixepoch()+300 ${liveConnections} AND g.id=? AND g.redirect_uri=?
      AND g.user_id=(SELECT id FROM (${adminSession}))`).bind(tokenHash(code),challenge,allowed.join(' '),clientId,uri,actor.hash),
  ]);
  if(saved.meta.changes!==1)throw new AccessError(403,'La conexión cambió antes de confirmar.');
  return oauthRedirect(uri,state,'code',code);
}
const oauthError=(type:string,status=400)=>json({error:type},status,{'Access-Control-Allow-Origin':'*'});
export async function exchange(request:Request,db:D1Database,url:URL){
  if(request.method!=='POST')return new Response(null,{status:405,headers:{...commonHeaders,Allow:'POST'}});
  const f=await formBody(request);
  if(!resourceOk(single(f,'resource'),originFor(url)))return oauthError('invalid_target');
  if(request.headers.has('Authorization')||f.has('client_secret'))return oauthError('invalid_client',401);
  const id=single(f,'client_id'),kind=single(f,'grant_type');
  if(!/^jac_[A-Za-z0-9_-]{43}$/.test(id))return oauthError('invalid_client',401);
  const client=await db.prepare(`SELECT g.scopes,g.expires_at,g.redirect_uri,g.token_scopes ${liveConnections}
    AND g.id=? AND g.kind='oauth'`).bind(id).first<Client & {token_scopes:string}>();
  if(!client)return oauthError('invalid_grant');
  const token=newAccessToken(),refresh='jac_refresh_'+randomToken(),until=Math.min(now()+3600,client.expires_at);
  const live=`id IN (SELECT g.id ${liveConnections} AND g.id=? AND g.kind='oauth')`;
  const issued=`UPDATE jac_assistant_connections SET token_hash=?,refresh_hash=?,token_until=?,token_scopes=? WHERE ${live}`;
  let permissions:string;
  if(kind==='authorization_code'){
    const verify=single(f,'code_verifier'),code=single(f,'code');
    if(!/^[A-Za-z0-9._~-]{43,128}$/.test(verify)||!/^jac_code_[A-Za-z0-9_-]{43}$/.test(code)||client.redirect_uri!==single(f,'redirect_uri'))return oauthError('invalid_grant');
    const challenge=createHash('sha256').update(verify).digest('base64url');
    const condition='hash=? AND client_id=? AND challenge=? AND expires_at>unixepoch()';
    const args=[tokenHash(code),id,challenge];
    const record=await db.prepare(`SELECT scopes FROM jac_assistant_codes WHERE ${condition}`).bind(...args).first<{scopes:string}>();
    if(!record)return oauthError('invalid_grant');
    permissions=record.scopes;
    const [saved,consumed]=await db.batch([
      db.prepare(`${issued} AND EXISTS(SELECT 1 FROM jac_assistant_codes WHERE ${condition})`)
        .bind(tokenHash(token),tokenHash(refresh),until,permissions,id,...args),
      db.prepare(`DELETE FROM jac_assistant_codes WHERE ${condition}`).bind(...args),
    ]);
    if(saved.meta.changes!==1||consumed.meta.changes!==1)return oauthError('invalid_grant');
  }else if(kind==='refresh_token'){
    const previous=single(f,'refresh_token');
    if(!/^jac_refresh_[A-Za-z0-9_-]{43}$/.test(previous))return oauthError('invalid_grant');
    const requested=single(f,'scope');
    const subset=requested?fields(requested):fields(client.token_scopes);
    if(!subset.length||subset.some(s=>!fields(client.token_scopes).includes(s)||!fields(client.scopes).includes(s)))return oauthError('invalid_scope');
    permissions=scopes.filter(s=>subset.includes(s as Scope)).join(' ');
    const saved=await db.prepare(`${issued} AND refresh_hash=? AND token_scopes=?`)
      .bind(tokenHash(token),tokenHash(refresh),until,permissions,id,tokenHash(previous),client.token_scopes).run();
    if(saved.meta.changes!==1)return oauthError('invalid_grant');
  }else{return oauthError('unsupported_grant_type');}
  return json({access_token:token,token_type:'Bearer',expires_in:Math.max(1,until-now()),refresh_token:refresh,scope:permissions},200,{'Access-Control-Allow-Origin':'*'});
}
