import {createHash,randomBytes} from 'node:crypto';
import {env} from 'cloudflare:workers';
import {database} from '@/db/raw';
import {authenticatedSession} from './payroll-auth-store';
import {sessionToken} from './payroll-auth-crypto';
import {sectionSql} from './payroll-permissions';
import {crmGuard} from './crm-access';
import {canCrm} from './crm-core';
import {mailKey} from './payroll-mail';
import {encryptMail,decryptMail} from './payroll-mail-core';
import {readSharedRecord,recordName,recordReceipts,sharedFile,type RecordScope} from './crm-shared-record';
import {sharedPage} from './crm-shared-page';
import {contactSharePath,contactShareSlug} from './crm-contact-share-access';
export {contactSharePath} from './crm-contact-share-access';

export const shareAPI='/api/crm/compartir', publicPath='/ficha-compartida/';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i,fileID=/^[cr]-[a-zA-Z0-9_-]{1,100}$/;
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
class ShareError extends Error {constructor(message:string,readonly status:number){super(message);}}
const unavailable=()=>new ShareError('Este enlace ya no está disponible. Pide un enlace nuevo a quien te lo compartió.',410);
type Grant={id:string;kind:RecordScope['kind'];record_id:string;token_cipher:string;receipts:string;expires_at:string;created_at:string;duration_days:number;slug:string|null};
const active=` FROM jac_crm_profile_shares s JOIN payroll_users u ON u.id=s.actor_id AND u.version=s.actor_version
 LEFT JOIN jac_crm_contact_share_paths path ON s.kind='empresario' AND path.contact_id=s.record_id AND path.share_id=s.id
 WHERE s.revoked_at='' AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND u.active=1 AND u.password_hash<>'' AND lower(u.username) NOT IN ('admin','operador') AND ${sectionSql('u','crm')}`;
const visibleGrants='SELECT s.*,path.slug'+active+' AND (s.named=0 OR path.share_id=s.id)';
const privateResult=(data:unknown)=>Response.json(data,{headers});
const allow=(methods:string)=>new Response(null,{status:405,headers:{...headers,Allow:methods}});
async function inputOf(req:Request) {
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ShareError('Envía datos JSON.',415);
 const reader=req.body?.getReader();if(!reader)throw new ShareError('Faltan los datos del enlace.',400);
 const chunks:Uint8Array[]=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024*1024){await reader.cancel();throw new ShareError('Demasiados datos para un enlace.',413);}chunks.push(value);}
 try{const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(input&&!Array.isArray(input)&&typeof input==='object')return input as Record<string,unknown>;}catch{}
 throw new ShareError('Revisa los datos del enlace.',400);
}
async function link(row:Grant){
 const files=JSON.parse(row.receipts) as string[];
 const url=row.slug?contactSharePath+row.slug+'/':publicPath+(await decryptMail<{token:string}>(row.token_cipher,mailKey())).token;
 return {id:row.id,url,expiresAt:row.expires_at,createdAt:row.created_at,receipts:files.length,
   ...(row.slug?{published:true,days:row.duration_days,files}:{})};
}
async function manage(req:Request,url:URL) {
 if(!['GET','POST'].includes(req.method))return allow('GET, POST');
 if(req.method==='POST'&&req.headers.get('origin')!==url.origin)throw new ShareError('Origen no autorizado.',403);
 const local=['localhost','127.0.0.1'].includes(url.hostname);
 const user=await authenticatedSession(sessionToken(req.headers.get('cookie')||'',!local));
 if(!user||req.headers.has('x-jac-kiosk-token'))throw new ShareError('Inicia sesión en JAC.',401);
 if(!canCrm(user)||['admin','operador'].includes(user.username.toLowerCase()))throw new ShareError('Se requiere acceso de administración al CRM.',403);
 const guard=crmGuard(req,user),db=database(),check=async()=>{
  if(!await db.prepare('SELECT 1 WHERE '+guard.sql).bind(...guard.bindings).first())throw new ShareError('Tu sesión cambió.',403);
 };
 const input=req.method==='POST'?await inputOf(req):Object.fromEntries(url.searchParams);
 if((input.kind!=='evento'&&input.kind!=='empresario')||typeof input.id!=='string'||!/^[\w-]{1,160}$/.test(input.id))throw new ShareError('Elige una ficha válida.',400);
 const scope:RecordScope={kind:input.kind,id:input.id};
 const name=await recordName(db,scope);if(!name)throw new ShareError('Ficha no disponible.',404);
 if(req.method==='GET'){
  const [rows,options,slug]=await Promise.all([
   db.prepare(visibleGrants+' AND s.kind=? AND s.record_id=? ORDER BY s.created_at DESC,s.id').bind(scope.kind,scope.id).all<Grant>(),
   recordReceipts(db,scope),scope.kind==='empresario'?contactShareSlug(db,scope.id,name):null]);
  const links=await Promise.all(rows.results.map(link));await check();
  return privateResult({links,...(slug?{address:contactSharePath+slug+'/'}:{}),files:options.map(f=>({id:f.id,name:f.name,event:f.event,date:f.date,amount:f.amount,
    preview:f.ledger==='CRM'?'/api/crm/file?id='+encodeURIComponent(f.payment)+'&file='+encodeURIComponent(f.id.slice(2)):'/api/reconciliation/files/'+encodeURIComponent(f.id.slice(2))}))});
 }
 if(typeof input.linkId!=='string'||!uuid.test(input.linkId))throw new ShareError('Identificador de enlace inválido.',400);
 if(input.action==='revoke'){
  await db.prepare(`UPDATE jac_crm_profile_shares SET revoked_at=? WHERE kind=? AND record_id=? AND id=? AND revoked_at='' AND ${guard.sql}`)
   .bind(new Date().toISOString(),scope.kind,scope.id,input.linkId,...guard.bindings).run();
  await check();return privateResult({revoked:true});
 }
 if(input.action!=='create'||![7,30,90].includes(Number(input.days))||!Array.isArray(input.files)||input.files.some(id=>typeof id!=='string'||!fileID.test(id)))throw new ShareError('Revisa el vencimiento y los comprobantes seleccionados.',400);
 const selected=[...new Set(input.files as string[])].sort(),receipts=JSON.stringify(selected);
 if((await recordReceipts(db,scope,selected)).length!==selected.length)throw new ShareError('Algún comprobante ya no pertenece a esta ficha.',409);
 const named=scope.kind==='empresario',token=randomBytes(32).toString('base64url'),tokenHash=hash(token);
 const compare=named&&input.replaces!==undefined;
 if(compare&&(typeof input.replaces!=='string'||(input.replaces!==''&&!uuid.test(input.replaces))))throw new ShareError('Publicación inválida.',400);
 const versionCheck=compare?" AND coalesce((SELECT s.id"+active+" AND path.share_id=s.id AND s.record_id=? LIMIT 1),'')=?":"";
 const cipher=named?'':await encryptMail({token},mailKey()),created=new Date(),days=Number(input.days);
 const insert=db.prepare(`INSERT INTO jac_crm_profile_shares(id,kind,record_id,token_hash,token_cipher,named,actor_id,actor_version,receipts,duration_days,created_at,expires_at)
  SELECT ?,?,?,?,?,?,u.id,u.version,?,?,?,? FROM payroll_users u WHERE u.id=? AND ${guard.sql}${versionCheck} ON CONFLICT(id) DO NOTHING`)
  .bind(input.linkId,scope.kind,scope.id,tokenHash,cipher,Number(named),receipts,days,created.toISOString(),new Date(created.getTime()+days*86400000).toISOString(),user.id,...guard.bindings,...(compare?[scope.id,input.replaces]:[]));
 if(named){
   await contactShareSlug(db,scope.id,name);
   // Only the request that inserted this grant can publish it. A delayed retry cannot restore an older selection.
   await db.batch([insert,db.prepare(`UPDATE jac_crm_contact_share_paths SET share_id=?1 WHERE contact_id=?2
    AND EXISTS(SELECT 1 FROM jac_crm_profile_shares WHERE id=?1 AND record_id=?2 AND token_hash=?3 AND named=1)`).bind(input.linkId,scope.id,tokenHash)]);
 }else await insert.run();
 const row=await db.prepare(visibleGrants+' AND s.kind=? AND s.record_id=? AND s.id=? AND s.actor_id=? AND s.receipts=? AND s.duration_days=?').bind(scope.kind,scope.id,input.linkId,user.id,receipts,days).first<Grant>();
 await check();if(!row)throw new ShareError('La publicación cambió. Abre Compartir de nuevo para ver la versión vigente.',409);
 return privateResult({link:await link(row)});
}
async function guest(req:Request,url:URL) {
 if(!['GET','HEAD'].includes(req.method))return allow('GET, HEAD');
 const named=url.pathname.startsWith(contactSharePath);
 const match=named?/^\/empresario\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/comprobante\/([\w-]+)|\/?)$/.exec(url.pathname)
   :/^\/ficha-compartida\/([\w-]{43})(?:\/comprobante\/([\w-]+))?$/.exec(url.pathname);
 if(!match)throw unavailable();
 const db=database(),lookup=named?'path.slug=?':'s.named=0 AND s.token_hash=?',key=named?match[1]:hash(match[1]);
 const current=()=>db.prepare('SELECT s.id,s.kind,s.record_id,s.receipts,s.expires_at'+active+' AND '+lookup)
   .bind(key).first<Pick<Grant,'id'|'kind'|'record_id'|'receipts'|'expires_at'>>();
 const row=await current();if(!row)throw unavailable();
 const pagePath=named?contactSharePath+match[1]+'/':publicPath+match[1];
 if(named&&!match[2]&&url.pathname!==pagePath)return new Response(null,{status:308,headers:{...headers,Location:pagePath+(url.searchParams.get('vista')==='activos'?'?vista=activos':'')}});
 const scope={kind:row.kind,id:row.record_id},selected=JSON.parse(row.receipts) as string[],name=await recordName(db,scope);
 if(!name)throw unavailable();
 if(match[2]){
  const id=match[2];if(!fileID.test(id)||!selected.includes(id))throw unavailable();
  const file=await sharedFile(db,scope,id);if(!file)throw unavailable();
  const object=req.method==='HEAD'?await env.BUCKET.head(file.object_key):await env.BUCKET.get(file.object_key);
  if(!object||(await sharedFile(db,scope,id))?.object_key!==file.object_key||(await current())?.id!==row.id)throw unavailable();
  const ext:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
  return new Response('body' in object?(object as R2ObjectBody).body:null,{headers:{...headers,'Content-Type':file.mime,'Content-Length':String(object.size),'Content-Disposition':'attachment; filename="comprobante.'+ext[file.mime]+'"','Content-Security-Policy':"default-src 'none'; sandbox; frame-ancestors 'none'"}});
 }
 const [record,files]=await Promise.all([readSharedRecord(db,scope,name),recordReceipts(db,scope,selected)]);
 if((await current())?.id!==row.id)throw unavailable();
 return new Response(req.method==='HEAD'?null:sharedPage(scope.kind,record,files,pagePath,row.expires_at,url.searchParams.get('vista')==='activos'),{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}
export async function crmProfileShareHttp(req:Request){
 const url=new URL(req.url),owner=url.pathname===shareAPI;
 try{return await (owner?manage(req,url):guest(req,url));}catch(e){
  const status=e instanceof ShareError?e.status:503,message=e instanceof ShareError?e.message:'No se pudo cargar la ficha. Vuelve a intentarlo.';
  return owner?Response.json({error:message},{status,headers}):new Response(req.method==='HEAD'?null:message,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
 }
}
