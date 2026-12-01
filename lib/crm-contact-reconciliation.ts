// Reconciliation is an independent ledger. Its entries must never enter CRM sales or balances.
export type ContactReconciliationEvent = {
  id: string;
  title: string;
  date: string;
  city: string;
  source?: 'crm'|'reconciliation';
  ignored?: true;
  cancelled?: true;
  payments: {id:string; date:string; amount:number}[];
};

type Link = {
  show_id:string; title:string; show_date:string; city:string|null; ignored:number; cancelled:number; source:'crm'|'reconciliation';
  payment_id:string|null; payment_date:string|null; amount:number|null;
};

export async function contactReconciliationEvents(db:D1Database, contactID:string) {
  const rows = await db.prepare(`SELECT e.show_id,e.source,e.title,e.show_date,e.city,e.payment_id,e.payment_date,e.amount,
    s.status='ignored' AS ignored, s.status='cancelled' AS cancelled
    FROM jac_crm_reconciliation_event_links e
    LEFT JOIN jac_crm_shows s ON e.source='crm' AND s.id=e.show_id
    LEFT JOIN jac_crm_reconciliation_names n ON n.name=e.name
    WHERE coalesce(nullif(e.explicit_contact_id,''),n.contact_id)=?
    ORDER BY e.show_date DESC,e.title,e.show_id,e.payment_date DESC,e.payment_id`).bind(contactID).all<Link>();
  const events = new Map<string,ContactReconciliationEvent>();
  for(const row of rows.results) {
    let event = events.get(row.show_id);
    if(!event) {
      event = {id:row.show_id,source:row.source,title:row.title,date:row.show_date,city:row.city??'',payments:[]};
      if (row.ignored) event.ignored = true;
      if (row.cancelled) event.cancelled = true;
      events.set(row.show_id,event);
    }
    if(row.payment_id!==null && row.amount!==null && row.payment_date!==null) {
      event.payments.push({id:row.payment_id,date:row.payment_date,amount:row.amount});
    }
  }
  return [...events.values()];
}
