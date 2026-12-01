import {createHash,randomBytes} from 'node:crypto';
import {database} from '@/db/raw';
import {MediaFailure,readMediaJson,validMediaRequestID} from './media-core';
import {mediaGuard,type MediaGuard} from './media-drive';
import {r2File,r2PresentationSource} from './media-r2-gallery';
import {authenticatedSession,attendancePilotEnabled} from './payroll-auth-store';
import {sessionToken} from './payroll-auth-crypto';
import {encryptMail,decryptMail} from './payroll-mail-core';
import {mailKey} from './payroll-mail';
import {sectionSql} from './payroll-permissions';

const managementPath='/api/media/photo-shares',downloadPrefix='/foto/';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff'};
type Share={id:string;photo_id:string;original_revision:string;actor_id:string;duration_days:number;token_hash:string;token_cipher:string;created_at:string;expires_at:string};
const unavailable=()=>new MediaFailure('Este enlace de foto ya no está disponible. Pide un enlace nuevo a quien te lo compartió.',410);
const digest=(token:string)=>createHash('sha256').update(token).digest('hex');

// modified_at also changes when the thumbnail is generated. The uploaded original
// keeps its object ID, creation time and upload fingerprint for its lifetime.
const originalRevision="e.created_at||':'||e.payload_hash||':'||e.size||':'||e.mime_type";
// The same predicate governs link recovery, issue retries and every original-file read.
async function activePhotoShares(){
 // Production kiosks authenticate with X-JAC-Kiosk-Token. The isolated pilot also
 // has kiosk/operator users. Always exclude their reserved logins, and require an
 // ordinary role in every database supporting that column. A broken pilot fails closed.
 const {results}=await database().prepare("SELECT name FROM pragma_table_info('payroll_users') WHERE name IN ('id','attendance_role')").all<{name:string}>();
 const hasRole=results.some(column=>column.name==='attendance_role');
 if(!results.some(column=>column.name==='id')||attendancePilotEnabled()&&!hasRole)throw new MediaFailure('No pudimos comprobar los permisos de Fotografía.',503);
 const rolePredicate=hasRole?' AND u.attendance_role IS NULL':'';
 return `FROM jac_media_photo_shares s
 JOIN payroll_users u ON u.id=s.actor_id AND u.version=s.actor_version
 JOIN jac_media_r2_connection c ON c.id='jac' AND c.enabled=1 AND c.version=s.connection_version
 JOIN jac_media_r2_entries e ON e.id=s.photo_id AND s.original_revision=(${originalRevision})
 WHERE s.revoked_at='' AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
 AND u.active=1 AND u.password_hash<>'' AND lower(u.username) NOT IN ('admin','operador')${rolePredicate}
 AND ${sectionSql('u','media')} AND ${sectionSql('u','mediaUpload')}
 AND e.mime_type LIKE 'image/%' AND e.object_key='originals/'||substr(e.id,4)`;
}

async function link(row:Share){
 const {token}=await decryptMail<{token:string}>(row.token_cipher,mailKey());
 return {id:row.id,url:downloadPrefix+token,createdAt:row.created_at,expiresAt:row.expires_at};
}
async function checkedPhoto(g:MediaGuard,id:unknown,revision:unknown){
 if(typeof id!=='string'||!id.startsWith('r2_')||!validMediaRequestID(id.slice(3))||
    typeof revision!=='string'||!revision||revision.length>100)throw new MediaFailure('Selecciona una foto de la galería.');
 const {item}=await r2PresentationSource(g,id);
 if(item.kind!=='image')throw new MediaFailure('Selecciona una fotografía.');
 if(item.modifiedAt!==revision&&item.createdAt!==revision)throw new MediaFailure('La foto cambió. Actualiza la galería antes de compartirla.',409);
 return item;
}
async function manage(req:Request,url:URL){
 if(!['GET','POST'].includes(req.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, POST'}});
 if(req.method==='POST'&&req.headers.get('origin')!==url.origin)throw new MediaFailure('Origen no autorizado.',403);
 const local=['localhost','127.0.0.1'].includes(url.hostname);
 const user=await authenticatedSession(sessionToken(req.headers.get('cookie')||'',!local));
 if(!user||req.headers.has('x-jac-kiosk-token'))throw new MediaFailure('Inicia sesión en JAC.',401);
 if(['admin','operador'].includes(user.username.toLowerCase()))throw new MediaFailure('Esta cuenta de asistencia no puede compartir fotos.',403);
 const g=mediaGuard(req,user,'upload'),input=req.method==='POST'?await readMediaJson(req):Object.fromEntries(url.searchParams);
 const photo=await checkedPhoto(g,input.photoId,input.revision),db=database(),activeShares=await activePhotoShares();
 let result:unknown;
 if(req.method==='GET'){
  const rows=await db.prepare(`SELECT s.* ${activeShares} AND s.photo_id=? ORDER BY s.created_at DESC,s.id LIMIT 100`).bind(photo.id).all<Share>();
  result={links:await Promise.all(rows.results.map(link))};
 }else{
  if(!validMediaRequestID(input.id))throw new MediaFailure('El identificador del enlace no es válido.');
  if(input.action==='create'){
   if(![7,30,90].includes(input.days as number))throw new MediaFailure('Elige un vencimiento de 7, 30 o 90 días.');
   const token=randomBytes(32).toString('base64url'),now=new Date(),expires=new Date(now.getTime()+Number(input.days)*86400000);
   const cipher=await encryptMail({token},mailKey());
   await db.prepare(`INSERT OR IGNORE INTO jac_media_photo_shares(id,photo_id,original_revision,token_hash,token_cipher,actor_id,actor_version,connection_version,duration_days,created_at,expires_at)
    SELECT ?,e.id,(${originalRevision}),?,?,u.id,u.version,c.version,?,?,? FROM jac_media_r2_entries e CROSS JOIN payroll_users u CROSS JOIN jac_media_r2_connection c
    WHERE e.id=? AND e.modified_at=? AND e.mime_type LIKE 'image/%' AND u.id=? AND c.id='jac' AND c.enabled=1 AND ${g.sql}`)
    .bind(input.id,digest(token),cipher,input.days,now.toISOString(),expires.toISOString(),photo.id,photo.modifiedAt,g.actorID,...g.bindings).run();
   const row=await db.prepare(`SELECT s.* ${activeShares} AND s.id=? AND s.photo_id=? AND s.actor_id=? AND s.duration_days=?`)
    .bind(input.id,photo.id,g.actorID,input.days).first<Share>();
   if(!row)throw new MediaFailure('La solicitud de enlace cambió. Crea uno nuevo.',409);
   result={link:await link(row)};
  }else if(input.action==='revoke'){
   await db.prepare(`UPDATE jac_media_photo_shares SET revoked_at=? WHERE id=? AND photo_id=? AND original_revision=(SELECT ${originalRevision} FROM jac_media_r2_entries e WHERE e.id=?) AND revoked_at='' AND ${g.sql}`)
    .bind(new Date().toISOString(),input.id,photo.id,photo.id,...g.bindings).run();
   result={revoked:true};
  }else throw new MediaFailure('Acción inválida.');
 }
 await checkedPhoto(g,photo.id,photo.modifiedAt);
 return Response.json(result,{headers});
}
async function download(req:Request,token:string){
 if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw unavailable();
 const hash=digest(token),activeShares=await activePhotoShares();
 const row=await database().prepare(`SELECT s.photo_id,s.original_revision,s.actor_id,e.name,e.size ${activeShares} AND s.token_hash=?`).bind(hash).first<Pick<Share,'photo_id'|'original_revision'|'actor_id'>&{name:string;size:number}>();
 if(!row)throw unavailable();
 const g:MediaGuard={actorID:row.actor_id,sql:`EXISTS(SELECT 1 ${activeShares} AND s.token_hash=? AND s.photo_id=? AND s.original_revision=?)`,bindings:[hash,row.photo_id,row.original_revision]};
 // The token supplies the file and revision. Query parameters never select a different file or rendition.
 const filename=encodeURIComponent(row.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
 const attachment={...headers,'Content-Disposition':"attachment; filename*=UTF-8''"+filename};
 if(req.method==='HEAD'){
  const {item}=await r2PresentationSource(g,row.photo_id);
  return new Response(null,{headers:{...attachment,'Content-Type':item.mimeType,'Content-Length':String(item.size),'Accept-Ranges':'bytes'}});
 }
 const original=await r2File(g,row.photo_id,false,req.headers.get('range'));
 if(original.status===200&&original.headers.has('Content-Length')&&Number(original.headers.get('Content-Length'))!==row.size){
  await original.body?.cancel();throw new MediaFailure('El original llegó incompleto. Vuelve a intentarlo.',502);
 }
 for(const [k,v] of Object.entries(attachment))original.headers.set(k,v);
 return original;
}
export function isMediaPhotoSharePath(path:string){return path===managementPath||path.startsWith(downloadPrefix);}
export async function mediaPhotoShareHttp(req:Request):Promise<Response>{
 const url=new URL(req.url),privateRoute=url.pathname===managementPath;
 try{return privateRoute?await manage(req,url):await download(req,url.pathname.slice(downloadPrefix.length));}
 catch(e){
  const status=e instanceof MediaFailure?e.status:503;
  if(privateRoute)return Response.json({error:e instanceof MediaFailure?e.message:'No pudimos preparar el enlace de la foto.'},{status,headers});
  const gone=[401,403,404,409,410].includes(status);
  return new Response(req.method==='HEAD'?null:gone?unavailable().message:status===416?'El rango de descarga no es válido.':'No pudimos descargar la foto. Vuelve a intentarlo.',{status:gone?410:status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
 }
}
