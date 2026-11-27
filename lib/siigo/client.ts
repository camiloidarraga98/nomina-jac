import {smallBody} from '../assistants/access';

export type SiigoEnv = {DB:D1Database; SIIGO_USERNAME?:string; SIIGO_ACCESS_KEY?:string};
export type Kind = 'invoice' | 'voucher';
export type Due = {ref:string; quota:number|null; value:number|null};
export type AccountingDocument = {
  id:string; name:string; date:string; nit:string; branch:string; customer:string; currency:string;
  total:number|null; balance:number|null; voided:boolean; type:string; dues:Due[]; ledgerRef?:string;
};
export type ListPage = {documents:AccountingDocument[]; more:boolean};
export class SiigoFailure extends Error {
  constructor(readonly status:number, message:string, readonly reason='invalid'){super(message);}
}
export const isId=(s:string)=>/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s);
const siigo='https://api.siigo.com';
const partner='JACApp';
const endpoints={invoice:'invoices',voucher:'vouchers'};
const object=(v:unknown):Record<string,unknown>=>v!==null && typeof v==='object' && !Array.isArray(v)?v as Record<string,unknown>:{};
const str=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v).trim().slice(0,180):'';
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const array=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
export function validDate(s:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
}
export const colombiaToday=()=>new Date(Date.now()-5*3600000).toISOString().slice(0,10);
let cached:{user:string;key:string;token:string;until:number}|undefined;

async function call(url:URL, options:RequestInit) {
  try {
    return await fetch(url,{...options,redirect:'manual',signal:AbortSignal.timeout(10000)});
  } catch { throw new SiigoFailure(503,'No hubo respuesta de Siigo. Vuelve a intentarlo.','network'); }
}
async function payload(response:Response) {
  if (!response.ok) {
    const code=response.status;
    await response.body?.cancel();
    if (code===401||code===403) throw new SiigoFailure(502,'Siigo rechazó la credencial o el permiso de consulta.','denied');
    if (code===404) throw new SiigoFailure(404,'El documento ya no está disponible en Siigo.','missing');
    if (code===429) throw new SiigoFailure(429,'Siigo alcanzó su límite de consultas. Espera un momento y reintenta.','rate');
    if (code===400||code===422) throw new SiigoFailure(422,'Siigo no aceptó los datos de la consulta. Revisa el número o las fechas.','parameters');
    throw new SiigoFailure(502,'Siigo no pudo completar esta consulta.','unavailable');
  }
  try {
    // Limit remote JSON before parsing. Ignore external links and observations.
    const text=await smallBody(response,4*1024*1024);
    return object(JSON.parse(text));
  } catch { throw new SiigoFailure(502,'La respuesta de Siigo no se pudo leer.','format'); }
}
async function access(env:SiigoEnv) {
  const user=env.SIIGO_USERNAME?.trim(), key=env.SIIGO_ACCESS_KEY?.trim();
  if(!user||!key) throw new SiigoFailure(503,'Falta configurar la credencial de Siigo en JAC.','configuration');
  if(cached?.user===user && cached.key===key && cached.until>Date.now())return cached.token;
  const res=await call(new URL('/auth',siigo),{method:'POST',headers:{'Content-Type':'application/json','Partner-Id':partner,'Accept':'application/json'},
    body:JSON.stringify({username:user,access_key:key})});
  if(res.status===400||res.status===401||res.status===403){
    await res.body?.cancel();throw new SiigoFailure(502,'Siigo rechazó la credencial configurada en JAC.','credentials');
  }
  const body=await payload(res);
  if(typeof body.access_token!=='string'||!body.access_token)throw new SiigoFailure(502,'Siigo no entregó un token de acceso.','credentials');
  const life=Math.min(86400,Math.max(0,Number(body.expires_in)||0));
  cached={user,key,token:body.access_token,until:Date.now()+Math.max(0,life-60)*1000};
  return cached.token;
}
async function read(env:SiigoEnv, path:string, query?:URLSearchParams) {
  const url=new URL('/v1/'+path,siigo);
  if(query)url.search=query.toString();
  const get=(token:string)=>call(url,{headers:{Authorization:'Bearer '+token,'Partner-Id':partner,Accept:'application/json'}});
  let token=await access(env), res=await get(token);
  if(res.status===401){
    await res.body?.cancel();if(cached?.token===token)cached=undefined;
    token=await access(env);res=await get(token);
  }
  return payload(res);
}
function normalize(raw:unknown,kind:Kind):AccountingDocument {
  const doc=object(raw), c=object(doc.customer), id=str(doc.id).toLowerCase(), name=str(doc.name), date=str(doc.date);
  if(!isId(id)||!name||!validDate(date))throw new SiigoFailure(502,'Siigo devolvió un documento sin identidad o fecha válida.','format');
  const payments=Array.isArray(doc.payments)?doc.payments:doc.payment?[doc.payment]:[];
  const values=payments.map(p=>num(object(p).value));
  const paid=values.length&&values.every((n):n is number=>n!==null)?values.reduce((a,b)=>a+b,0):null;
  const dues=kind==='invoice'?[]:array(doc.items).flatMap(item=>{
    const line=object(item),due=object(line.due),prefix=str(due.prefix),number=str(due.consecutive);
    return prefix && /^\d+$/.test(number)?[{ref:prefix+'-'+number,quota:num(due.quote),value:num(line.value)}]:[];
  });
  const ledgerRef=kind==='invoice' && str(doc.prefix) && /^\d+$/.test(str(doc.number))?str(doc.prefix)+'-'+str(doc.number):'';
  return {id,name,date,nit:str(c.identification),branch:str(c.branch_office??0),customer:str(c.id).toLowerCase(),ledgerRef,
    currency:str(object(doc.currency).code)||'COP',type:str(doc.type),
    total:kind==='invoice'?num(doc.total):(paid??num(doc.total)),balance:num(doc.balance),
    voided:doc.annulled===true||doc.canceled===true||doc.cancelled===true,dues};
}
export async function listDocuments(env:SiigoEnv,kind:Kind,params:URLSearchParams,page:number):Promise<ListPage> {
  const size=25;
  const query=new URLSearchParams(params);query.set('page',String(page));query.set('page_size',String(size));
  const data=await read(env,endpoints[kind],query);
  if(!Array.isArray(data.results))throw new SiigoFailure(502,'Siigo no devolvió el listado solicitado.','format');
  const count=num(object(data.pagination).total_results);
  return {documents:data.results.map(r=>normalize(r,kind)),more:count!==null?page*size<count:data.results.length===size};
}
export async function getDocument(env:SiigoEnv,kind:Kind,id:string) {
  if(!isId(id))throw new SiigoFailure(400,'Documento de Siigo inválido.');
  const doc=normalize(await read(env,endpoints[kind]+'/'+id),kind);
  if(doc.id!==id.toLowerCase())throw new SiigoFailure(502,'La identidad del documento no coincide con la solicitada.','format');
  return doc;
}
export function matchingDues(invoice:AccountingDocument,receipt:AccountingDocument) {
  const matchCustomer=invoice.customer&&receipt.customer?invoice.customer===receipt.customer&&invoice.branch===receipt.branch:
    !!invoice.nit && invoice.nit===receipt.nit && invoice.branch===receipt.branch;
  const ref=(s:string)=>s.trim().toUpperCase().replace(/-0+(\d+)$/,'-$1');
  const refs=[invoice.name,invoice.ledgerRef||''].filter(Boolean).map(ref);
  return matchCustomer?receipt.dues.filter(d=>refs.includes(ref(d.ref))):[];
}
export async function probeSiigo(env:SiigoEnv) {
  if(!env.SIIGO_USERNAME||!env.SIIGO_ACCESS_KEY)return;
  // The initial check and daily refresh record only endpoint availability.
  const db=env.DB,now=Math.floor(Date.now()/1000);
  const claim=await db.prepare(`INSERT INTO jac_siigo_connection(id,status,checked_at,next_check) VALUES('jac','checking',0,?)
    ON CONFLICT(id) DO UPDATE SET next_check=excluded.next_check WHERE jac_siigo_connection.next_check<=?`).bind(now+120,now).run();
  if(!claim.meta.changes)return;
  let state='ready';
  try {
    const date=colombiaToday(),query=new URLSearchParams({page_size:'1',page:'1',date_start:date,date_end:date});
    for(const resource of ['invoices','vouchers']){
      const result=await read(env,resource,query);
      if(!Array.isArray(result.results))throw new SiigoFailure(502,'Respuesta inesperada de Siigo.','format');
    }
  } catch(e){state=e instanceof SiigoFailure?e.reason:'unavailable';}
  await db.prepare(`UPDATE jac_siigo_connection SET status=?,checked_at=?,next_check=? WHERE id='jac' AND next_check=?`)
    .bind(state,now,now+(state==='ready'?86400:900),now+120).run();
}
