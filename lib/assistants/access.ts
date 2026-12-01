import { randomToken, sessionToken, tokenHash } from '../payroll-auth-crypto';
import { sectionSql } from '../payroll-permissions';
import { scopes, type Scope } from './catalog';

export const portal = '/integraciones/asistentes';
export const base = '/api/asistentes/v1';
export const canonical = 'https://jhonalexcastano.com';
export const authorizePath = '/integraciones/asistentes/autorizar';
export const tokenPath = '/api/asistentes/oauth/token';
export const registerPath = '/api/asistentes/oauth/registrar';
export const tokenPrefix = 'jac_ext_';
export const newAccessToken = () => tokenPrefix + randomToken();
export const now = () => Math.floor(Date.now()/1000);
export const fields = (value:string) => value.split(' ').filter(Boolean);
const enabledUser = "u.active=1 AND u.password_hash<>''";
const managerRole = sectionSql('u','crm');
const adminUser = `${enabledUser} AND ${managerRole}`;
const activeSession = `FROM payroll_sessions s JOIN payroll_users u
  ON u.id=s.user_id AND u.version=s.user_version WHERE s.id=? AND ${enabledUser}
  AND (s.persistent=1 OR s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
export const adminSession = `SELECT u.id,u.version ${activeSession} AND ${managerRole}`;
export const liveConnections = `FROM jac_assistant_connections g JOIN payroll_users u ON u.id=g.user_id AND u.version=g.user_version
  WHERE g.revoked_at IS NULL AND g.expires_at>unixepoch() AND ${adminUser}`;
const liveAccess = `${liveConnections} AND g.token_hash=? AND g.token_until>unixepoch()`;
export const scopedGrant = `${liveAccess}
  AND instr(' '||g.token_scopes||' ',' '||?||' ')>0 AND instr(' '||g.scopes||' ',' '||?||' ')>0`;

export const scopedOwner = 'SELECT g.user_id '+scopedGrant;

export class AccessError extends Error {
  constructor(public status:number, message:string) { super(message); }
}
export function callbackUrl(raw: string) {
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new AccessError(400, 'Copia la URL de retorno exacta que muestra el chatbot.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (raw.length > 1500 || !/^https?:\/\/[^/]/i.test(raw) || /[\s\\#]/.test(raw) || url.username || url.password ||
      !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) {
    throw new AccessError(400, 'La URL de retorno debe usar HTTPS o una dirección de loopback local.');
  }
  return raw;
}
export const selectScopes = (value:string[], allowed:readonly string[]=scopes):Scope[] => {
  if(!value.length || value.some(k=>!allowed.includes(k))) throw new AccessError(400,'Selecciona permisos válidos para esta conexión.');
  return scopes.filter(k=>value.includes(k));
};
export type Access = {hash:string; scopes:Scope[]; browserOrigin:string};
export async function authenticate(db:D1Database, req:Request):Promise<Access> {
  const match=/^Bearer (jac_ext_[A-Za-z0-9_-]{43})$/i.exec(req.headers.get('Authorization') ?? '');
  if(!match) throw new AccessError(401,'Presenta la credencial de la conexión JAC.');
  const hash=tokenHash(match[1]);
  const grant=await db.prepare(`SELECT g.token_scopes,g.scopes,g.browser_origin ${liveAccess}`).bind(hash).first<{token_scopes:string;scopes:string;browser_origin:string}>();
  if(!grant) throw new AccessError(401,'La credencial venció o fue revocada.');
  return {hash,browserOrigin:grant.browser_origin,scopes:scopes.filter(k=>fields(grant.token_scopes).includes(k) && fields(grant.scopes).includes(k))};
}
export async function checkCurrent(db:D1Database,access:Access,scope:Scope) {
  if(!access.scopes.includes(scope)) throw new AccessError(403,'La conexión no tiene permiso para esta consulta.');
  if(!await db.prepare(scopedOwner).bind(access.hash,scope,scope).first()) throw new AccessError(401,'El acceso a JAC cambió.');
}
export async function reserveRead(db:D1Database,access:Access,scope:Scope) {
  const updated=await db.prepare(`UPDATE jac_assistant_connections SET usage_minute=unixepoch()/60,
    usage_count=CASE WHEN usage_minute=unixepoch()/60 THEN usage_count+1 ELSE 1 END
    WHERE token_hash=? AND EXISTS(${scopedOwner}) AND (usage_minute<>unixepoch()/60 OR usage_count<120)`)
    .bind(access.hash,access.hash,scope,scope).run();
  if(!updated.meta.changes){
    await checkCurrent(db,access,scope);
    throw new AccessError(429,'Se alcanzaron las 120 consultas por minuto de esta conexión. Reintenta en un minuto.');
  }
}
export async function manager(db:D1Database,request:Request) {
  const cookie=sessionToken(request.headers.get('Cookie') ?? '',new URL(request.url).protocol==='https:');
  if(!cookie) return null;
  const hash=tokenHash(cookie);
  const row=await db.prepare(`SELECT u.id,u.version,${managerRole} AS admin ${activeSession}`).bind(hash).first<{id:string;version:number;admin:number}>();
  if(!row) return null;
  if(!row.admin) throw new AccessError(403,'Abre JAC con una cuenta administradora activa para gestionar conexiones.');
  return {id:row.id,version:row.version,hash};
}
export async function smallBody(request:Pick<Request,'headers'|'body'>,max=16384) {
  if(Number(request.headers.get('Content-Length'))>max) throw new AccessError(413,'La solicitud es demasiado grande.');
  const stream=request.body?.getReader();
  if(!stream) return '';
  const bytes=new Uint8Array(max); let used=0;
  try {
    for(;;){const part=await stream.read(); if(part.done) break;
      if(used+part.value.length>max){await stream.cancel();throw new AccessError(413,'La solicitud es demasiado grande.');}
      bytes.set(part.value,used); used+=part.value.length;}
  } finally {stream.releaseLock();}
  return new TextDecoder().decode(bytes.subarray(0,used));
}
export const commonHeaders = {'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
export const json = (value:unknown,status=200,headers:Record<string,string>={}) =>
  Response.json(value,{status,headers:{...commonHeaders,...headers}});
export function single(params:URLSearchParams,key:string) {
  if(params.getAll(key).length>1) throw new AccessError(400,`El parámetro ${key} se repite.`);
  return params.get(key) ?? '';
}
export function originFor(url:URL) {
  return ['localhost','127.0.0.1','[::1]'].includes(url.hostname) ? url.origin : canonical;
}
export function checkOrigin(req:Request,required=false) {
  const origin=req.headers.get('Origin');
  if((required || origin!==null) && origin!==originFor(new URL(req.url))) throw new AccessError(403,'Origen no autorizado.');
}
export async function formBody(request:Request) {
  if(request.headers.get('Content-Type')?.split(';')[0]?.trim()!=='application/x-www-form-urlencoded')
    throw new AccessError(415,'Utiliza un formulario URL-encoded.');
  return new URLSearchParams(await smallBody(request));
}
