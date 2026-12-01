// A contact can own the CRM account or just specific reconciled deposits on a show.
export type RecordKind = 'evento' | 'empresario';
export type RecordScope = {kind:RecordKind; id:string};
export type SharedEvent = {id:string; title:string; date:string; city:string; sale:number|null; paid:number|null; balance:number|null; eligible:number; cancelled?:number};
export type SharedPayment = {id:string; event:string; date:string; amount:number; ledger:'CRM'|'Conciliación'};
export type ReceiptOption = {id:string; payment:string; ledger:string; name:string; event:string; date:string; amount:number};
export type SharedRecord = {name:string; events:SharedEvent[]; payments:SharedPayment[]};

// All projections, including the R2 lookup, use these same two ownership predicates.
function scopeQuery({kind}:RecordScope) {
 const contact = kind === 'empresario';
 return `WITH scope(id) AS (VALUES (?)),
 accounts AS (SELECT s.* FROM jac_crm_shows s,scope WHERE s.source_state NOT IN ('deleted','deleting')
   AND ${contact?'s.contact_id':'s.id'}=scope.id),
 links AS (SELECT DISTINCT e.show_id,e.title,e.show_date,e.city,e.payment_id,e.payment_date,e.amount
   FROM jac_crm_reconciliation_event_links e
   ${contact?'LEFT JOIN jac_crm_reconciliation_names n ON n.name=e.name':''} CROSS JOIN scope
   WHERE ${contact?"coalesce(nullif(e.explicit_contact_id,''),n.contact_id)":"e.show_id"}=scope.id),
 payments(id,event,date,amount,ledger) AS (
   SELECT p.id,p.show_id,p.payment_date,p.amount_cents/100.0,'CRM' FROM jac_crm_payments p
   JOIN accounts s ON s.id=p.show_id WHERE p.status='recorded'
   UNION ALL SELECT payment_id,show_id,payment_date,amount,'Conciliación' FROM links WHERE payment_id IS NOT NULL)`;
}
export async function recordName(db:D1Database, scope:RecordScope) {
 const sql=scope.kind==='empresario'?'SELECT name FROM jac_crm_contacts WHERE id=?':
   `SELECT title AS name FROM jac_crm_shows WHERE id=?1 AND source_state NOT IN ('deleted','deleting')
    UNION ALL SELECT data->>'$.name' FROM jac_reconciliation_shows WHERE id=?1 LIMIT 1`;
 return (await db.prepare(sql).bind(scope.id).first<{name:string}>())?.name;
}
export async function readSharedRecord(db:D1Database, scope:RecordScope, name:string):Promise<SharedRecord> {
 const cte=scopeQuery(scope);
 const extra=scope.kind==='evento'?` UNION ALL SELECT id,data->>'$.name',data->>'$.date',data->>'$.city',NULL,NULL,NULL,1,0
 FROM jac_reconciliation_shows WHERE id=(SELECT id FROM scope) AND NOT EXISTS(SELECT 1 FROM links) AND NOT EXISTS(SELECT 1 FROM accounts)`:'';
 const [events,payments]=await db.batch([
  db.prepare(cte+` SELECT id,title,show_date AS date,municipality AS city,sale_cents/100.0 AS sale,paid_cents/100.0 AS paid,(sale_cents-paid_cents)/100.0 AS balance,(status='active') AS eligible,(status='cancelled') AS cancelled FROM accounts
   UNION ALL SELECT DISTINCT show_id,title,show_date,city,NULL,NULL,NULL,coalesce((SELECT status='active' FROM jac_crm_shows WHERE id=links.show_id),1),coalesce((SELECT status='cancelled' FROM jac_crm_shows WHERE id=links.show_id),0) FROM links WHERE NOT EXISTS(SELECT 1 FROM accounts WHERE id=show_id)`+extra+' ORDER BY date DESC,title,id').bind(scope.id),
  db.prepare(cte+' SELECT id,event,date,amount,ledger FROM payments ORDER BY date DESC,id').bind(scope.id)
 ]);
 return {name,events:events.results as SharedEvent[],payments:payments.results as SharedPayment[]};
}
const receiptQuery = `, files(id,payment,ledger,name,mime,object_key) AS (
 SELECT 'c-'||a.id,p.id,p.ledger,a.filename,a.mime_type,a.file_key FROM payments p JOIN jac_notice_attachments a
 ON p.ledger='CRM' AND a.notice_id='crm-payment:'||p.id WHERE a.state='ready' AND a.cleaned=0
 UNION ALL SELECT 'r-'||a.id,p.id,p.ledger,a.name,a.type,a.object_key FROM payments p JOIN jac_reconciliation_attachments a
 ON p.ledger='Conciliación' AND a.payment_id=p.id WHERE a.state='ready'
 AND EXISTS(SELECT 1 FROM jac_reconciliation_audit t WHERE t.payment_id=p.id AND t.action='attach' AND t.data->>'$.id'=a.id)
 AND NOT EXISTS(SELECT 1 FROM jac_reconciliation_audit t,json_each(t.data,'$.parts') part
   WHERE t.action='identify-receipt-batch' AND part.value->>'$.fileId'=a.id)
 ), allowed AS (SELECT * FROM files WHERE mime IN ('image/jpeg','image/png','image/webp','application/pdf') AND object_key<>'')`;
export async function recordReceipts(db:D1Database, scope:RecordScope, selected?:string[]) {
 if(selected?.length===0)return [];
 const filter=selected?' WHERE f.id IN (SELECT value FROM json_each(?))':'';
 const stmt=db.prepare(scopeQuery(scope)+receiptQuery+` SELECT f.id,f.payment,f.ledger,f.name,coalesce((SELECT title FROM accounts WHERE id=p.event),(SELECT title FROM links WHERE show_id=p.event LIMIT 1)) AS event,p.date,p.amount
 FROM allowed f JOIN payments p ON p.id=f.payment AND p.ledger=f.ledger`+filter+' ORDER BY p.date DESC,p.event,f.name,f.id');
 return (await stmt.bind(scope.id,...(selected?[JSON.stringify(selected)]:[])).all<ReceiptOption>()).results;
}
export function sharedFile(db:D1Database, scope:RecordScope, id:string) {
 return db.prepare(scopeQuery(scope)+receiptQuery+' SELECT mime,object_key FROM allowed WHERE id=?')
  .bind(scope.id,id).first<{mime:string;object_key:string}>();
}
