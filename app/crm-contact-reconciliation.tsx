import type {ContactReconciliationEvent} from '@/lib/crm-contact-reconciliation';
import {crmMoney} from '@/lib/crm-show';

export function ContactReconciliation({events}:{events?:ContactReconciliationEvent[]}) {
  if(!events?.length)return null;
  return <section aria-label="Eventos de conciliación">
    <h3>Eventos de conciliación · {events.length}</h3>
    {events.map(event=><details className="crm-work-card" key={event.id}>
      <summary><strong>{event.title}</strong> · {event.date}{event.city?' · '+event.city:''} · {event.payments.length===1?'1 abono':event.payments.length+' abonos'}</summary>
      {event.payments.length
        ? <ul>{event.payments.map(payment=><li key={payment.id}>{payment.date} · {crmMoney(payment.amount)}</li>)}</ul>
        : <p className="muted">Este evento aún no tiene abonos vinculados a este empresario.</p>}
    </details>)}
  </section>;
}
