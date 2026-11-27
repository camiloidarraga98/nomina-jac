import {adminSession} from '../assistants/access';
import {getDocument, isId, matchingDues, SiigoFailure, type AccountingDocument, type Kind, type SiigoEnv} from './client';

export type Actor={id:string;hash:string};
export type Show={id:string;title:string;show_date:string;entrepreneur:string;source_state:string};
export type Snapshot=AccountingDocument & {applied:number|null; invoiceName:string; fetched:string};
type LinkRow={id:string;kind:Kind;document_id:string;invoice_id:string;snapshot:string;version:number;bank_payment_id:string;bank_date:string|null;bank_amount:number|null;bank_ref:string|null};
export type Link=Omit<LinkRow,'snapshot'> & {doc:Snapshot};
export type Bank={id:string;version:number;date:string;amount:number;receipt:string;invoice:string;reference:string;thirdParty:string};
const activeShow="source_state NOT IN ('deleted','deleting')";
const session=`EXISTS(${adminSession})`;
const editable=`EXISTS(SELECT 1 FROM jac_crm_shows WHERE id=? AND ${activeShow}) AND ${session}`;
const invalid=(s:string)=>new SiigoFailure(409,s);
const project=(row:LinkRow):Link=>{const {snapshot,...link}=row;return {...link,doc:JSON.parse(snapshot) as Snapshot};};

export function getShow(db:D1Database,id:string,actor:Actor){
  return db.prepare(`SELECT id,title,show_date,entrepreneur,source_state FROM jac_crm_shows WHERE id=? AND ${session}`).bind(id,actor.hash).first<Show>();
}
export async function showChoices(db:D1Database,actor:Actor,title:string,date:string,offset:number,exact:boolean){
  const test=exact?'title=?':'instr(lower(title || char(32) || entrepreneur),lower(?))>0';
  return (await db.prepare(`SELECT id,title,show_date,entrepreneur,source_state FROM jac_crm_shows
    WHERE ${activeShow} AND ${test} AND (?='' OR show_date=?) AND ${session}
    ORDER BY abs(julianday(show_date)-julianday('now')),show_date,id LIMIT 26 OFFSET ?`).bind(title,date,date,actor.hash,offset).all<Show>()).results;
}
export async function links(db:D1Database,show:string,actor:Actor) {
  const result=await db.prepare(`SELECT l.id,l.kind,l.document_id,l.invoice_id,l.snapshot,l.version,l.bank_payment_id,
    b.original->>'$.date' AS bank_date,b.original->>'$.amount' AS bank_amount,
    COALESCE(NULLIF(b.original->>'$.receipt',''),b.original->>'$.reference') AS bank_ref
    FROM jac_siigo_links l LEFT JOIN jac_reconciliation_payments b ON b.id=l.bank_payment_id
    WHERE l.show_id=? AND removed=0 AND ${session} ORDER BY json_extract(l.snapshot,'$.date') DESC,l.linked_at DESC,l.id`)
    .bind(show,actor.hash).all<LinkRow>();
  return result.results.map(project);
}
export async function attach(env:SiigoEnv,actor:Actor,show:string,kind:Kind,id:string,parentId:string) {
  if(kind==='invoice' && parentId)throw new SiigoFailure(400,'Elige la factura del evento.');
  const doc=await getDocument(env,kind,id);
  if(doc.voided)throw invalid('Este documento figura anulado en Siigo.');
  let parentName='', applied:number|null=doc.total;
  if(kind==='voucher'){
    if(parentId){
      if(!isId(parentId))throw new SiigoFailure(400,'Factura inválida.');
      const parent=await env.DB.prepare(`SELECT snapshot FROM jac_siigo_links WHERE kind='invoice' AND document_id=? AND show_id=? AND removed=0 AND ${session}`)
        .bind(parentId,show,actor.hash).first<string>('snapshot');
      if(!parent)throw invalid('Vincula primero esa factura al evento.');
      const invoice=JSON.parse(parent) as Snapshot, due=matchingDues(invoice,doc);
      if(!due.length)throw invalid('El tercero o el vencimiento del recibo no coincide con esa factura.');
      parentName=invoice.name;
      applied=due.every(d=>d.value!==null)?Math.round(due.reduce((n,d)=>n+d.value!,0)*100)/100:null;
    }else if(doc.type!=='AdvancePayment' && (doc.dues.length||doc.type==='DebtPayment')){
      throw invalid('Este recibo paga una factura. Vincula la factura y selecciona su aplicación.');
    }
  }
  const stamp=new Date().toISOString(), part=kind==='voucher'?parentId:'';
  const data:Snapshot={...doc,applied,invoiceName:parentName,fetched:stamp};
  // The same invoice, voucher allocation or whole advance is linked once.
  // Multiple allocations of a voucher can belong to different shows.
  const result=await env.DB.prepare(`INSERT INTO jac_siigo_links(id,show_id,kind,document_id,invoice_id,snapshot,linked_by,linked_at,updated_by,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${editable}
    AND (?='' OR EXISTS(SELECT 1 FROM jac_siigo_links WHERE show_id=? AND kind='invoice' AND document_id=? AND removed=0))
    AND NOT EXISTS(SELECT 1 FROM jac_siigo_links WHERE kind='voucher' AND kind=? AND document_id=? AND removed=0 AND (invoice_id='' OR ?=''))
    ON CONFLICT DO NOTHING`).bind(crypto.randomUUID(),show,kind,id,part,JSON.stringify(data),actor.id,stamp,actor.id,stamp,
      show,actor.hash,part,show,part,kind,id,part).run();
  if(!result.meta.changes){
    const existing=await env.DB.prepare(`SELECT id FROM jac_siigo_links WHERE show_id=? AND kind=? AND document_id=? AND invoice_id=? AND removed=0 AND ${editable}`)
      .bind(show,kind,id,part,show,actor.hash).first();
    if(!existing)throw invalid('El documento ya tiene otra asignación o el evento cambió. Actualiza la ficha.');
  }
}
export async function unlink(db:D1Database,actor:Actor,show:string,id:string,version:number){
  const result=await db.prepare(`UPDATE jac_siigo_links AS l SET removed=1, version=version+1,updated_by=?,updated_at=?
    WHERE l.id=? AND l.show_id=? AND l.version=? AND l.removed=0 AND ${editable}
    AND NOT EXISTS(SELECT 1 FROM jac_siigo_links v WHERE l.kind='invoice' AND v.kind='voucher' AND v.invoice_id=l.document_id AND v.removed=0)`)
    .bind(actor.id,new Date().toISOString(),id,show,version,show,actor.hash).run();
  if(!result.meta.changes)throw invalid('Actualiza la ficha. Para retirar una factura, desvincula primero sus recibos.');
}
export async function bankCandidates(db:D1Database,actor:Actor,show:string,link:Link,query:string,offset:number) {
  const d=link.doc;
  const result=await db.prepare(`WITH candidates AS (SELECT p.id,p.version,
    p.original->>'$.date' AS date,p.original->>'$.amount' AS amount,p.original->>'$.receipt' AS receipt,
    p.original->>'$.invoice' AS invoice,p.original->>'$.reference' AS reference,p.original->>'$.thirdParty' AS thirdParty,
    COALESCE(p.annotation->>'$.showId','') AS event,COALESCE(p.annotation->>'$.nit','') AS nit FROM jac_reconciliation_payments p),
    scored AS (SELECT *, (
      8*(upper(COALESCE(receipt,'')) IN (upper(?),'RC '||upper(?))) +
      4*(?<>'' AND upper(COALESCE(invoice,''))=upper(?)) +
      2*(date=? AND ?='COP' AND (round(amount*100)=round(?*100) OR round(amount*100)=round(?*100))) +
      2*(?<>'' AND nit=?) + (event=?) ) AS score FROM candidates WHERE event IN ('',?))
    SELECT id,version,date,amount,receipt,invoice,reference,thirdParty FROM scored WHERE ${session}
    AND ((?='' AND score>0) OR (?<>'' AND instr(lower(coalesce(receipt,'')||' '||coalesce(reference,'')||' '||coalesce(invoice,'')||' '||coalesce(thirdParty,'')||' '||date||' '||amount),lower(?))>0))
    ORDER BY score DESC,date DESC,id LIMIT 26 OFFSET ?`).bind(d.name,d.name,d.invoiceName,d.invoiceName,d.date,d.currency,d.applied??-1,d.total??-1,
      d.nit,d.nit,show,show,actor.hash,query,query,query,offset).all<Bank>();
  return result.results;
}
export async function setBank(db:D1Database,actor:Actor,show:string,id:string,version:number,bank:string,bankVersion:number){
  const result=await db.prepare(`UPDATE jac_siigo_links SET bank_payment_id=?,version=version+1,updated_by=?,updated_at=?
    WHERE id=? AND version=? AND show_id=? AND kind='voucher' AND removed=0 AND ${editable}
    AND (?='' OR EXISTS(SELECT 1 FROM jac_reconciliation_payments WHERE id=? AND version=? AND COALESCE(annotation->>'$.showId','') IN ('',?)))`)
    .bind(bank,actor.id,new Date().toISOString(),id,version,show,show,actor.hash,bank,bank,bankVersion,show).run();
  if(!result.meta.changes)throw invalid('El recibo o el abono cambió. Actualiza antes de confirmar el cruce.');
}
export async function refreshDocument(env:SiigoEnv,actor:Actor,show:string,link:Link){
  const doc=await getDocument(env,link.kind,link.document_id);
  let applied=doc.total;
  if(link.invoice_id){
    const invoice=(await links(env.DB,show,actor)).find(i=>i.kind==='invoice'&&i.document_id===link.invoice_id);
    const dues=invoice?matchingDues(invoice.doc,doc):[];
    applied=dues.length&&dues.every(d=>d.value!==null)?Math.round(dues.reduce((a,d)=>a+d.value!,0)*100)/100:null;
  }
  const stamp=new Date().toISOString(),snapshot={...doc,invoiceName:link.doc.invoiceName,applied,fetched:stamp};
  const result=await env.DB.prepare(`UPDATE jac_siigo_links SET snapshot=?,version=version+1,updated_by=?,updated_at=?
    WHERE id=? AND version=? AND show_id=? AND removed=0 AND ${editable}`)
    .bind(JSON.stringify(snapshot),actor.id,stamp,link.id,link.version,show,show,actor.hash).run();
  if(!result.meta.changes)throw invalid('El vínculo cambió. Actualiza la ficha.');
}
