'use client';

import {useEffect, useId, useState} from 'react';
import {addAgendaDays, agendaDate} from '@/lib/calendar-core';
import {contactEventsForScope, type ContactEventScope} from '@/lib/crm-contact-events';
import type {ContactReconciliationEvent} from '@/lib/crm-contact-reconciliation';
import {crmMoney, type CrmShow} from '@/lib/crm-show';

const scopes = [['all', 'Todos los eventos'], ['active', 'Eventos activos']] as const;

export function ContactEvents({shows, reconciliationEvents = [], openShow}: {
  shows: CrmShow[];
  reconciliationEvents?: ContactReconciliationEvent[];
  openShow: (show: CrmShow) => void;
}) {
  const [scope, setScope] = useState<ContactEventScope>('all');
  const [today, setToday] = useState(() => agendaDate());
  const id = useId();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function updateDay() {
      clearTimeout(timer);
      const day = agendaDate();
      setToday(day);
      const midnight = Date.parse(addAgendaDays(day, 1) + 'T00:00:00-05:00');
      timer = setTimeout(updateDay, Math.max(1, midnight - Date.now()));
    }
    updateDay();
    document.addEventListener('visibilitychange', updateDay);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', updateDay); };
  }, []);
  const view = contactEventsForScope(shows, reconciliationEvents, scope, today);
  return <section aria-label="Eventos del empresario">
    <div className="crm-tabs" role="tablist" aria-label="Eventos del empresario">
      {scopes.map(([key, label], index) => <button key={key} type="button" role="tab" id={id + key}
        aria-selected={scope === key} aria-controls={id + 'panel'} tabIndex={scope === key ? 0 : -1}
        onClick={() => setScope(key)} onKeyDown={event => {
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 :
            ['ArrowLeft', 'ArrowRight'].includes(event.key) ? 1 - index : undefined;
          if (next === undefined) return;
          event.preventDefault();
          setScope(scopes[next][0]);
          document.getElementById(id + scopes[next][0])?.focus();
        }}>{label}</button>)}
    </div>
    <div role="tabpanel" id={id + 'panel'} aria-labelledby={id + scope} tabIndex={0}>
      <h3>{view.events.length} {view.events.length === 1 ? 'evento' : 'eventos'}</h3>
      {shows.length > 0 && <div className="crm-account-totals">
        <div><small>Ventas del CRM</small><strong>{crmMoney(view.sales)}</strong></div>
        <div><small>Abonos del CRM</small><strong>{crmMoney(view.paid)}</strong></div>
        <div><small>Por cobrar</small><strong>{crmMoney(view.pending)}</strong></div>
      </div>}
      {reconciliationEvents.length > 0 && <p>Abonos de conciliación <strong>{crmMoney(view.reconciled)}</strong></p>}
      {!view.events.length && <p className="muted">{scope === 'active'
        ? 'Este empresario no tiene eventos activos posteriores al ' + today + '.'
        : 'Este empresario aún no tiene eventos vinculados.'}</p>}
      {view.events.map(({id, title, date, city, show, reconciliation}) => <article key={id} aria-label={title} className="crm-work-card">
        {show ? <button type="button" className="crm-week-show" onClick={() => openShow(show)}>
          <span><strong>{title}</strong><small>{[date, city, show.status === 'ignored' ? 'Ignorado' : '',
            show.sourceState === 'deleted' ? 'Eliminado' : show.sourceState === 'deleting' ? 'Eliminación en curso' : ''].filter(Boolean).join(' · ')}</small></span>
          <span>{show.balance === null ? 'Pendiente de precio' : 'Saldo ' + crmMoney(show.balance)}</span>
        </button> : <><h4>{title}</h4><small className="muted">{[date, city].filter(Boolean).join(' · ')}</small></>}
        {reconciliation && (reconciliation.payments.length ? <details>
          <summary>{reconciliation.payments.length === 1 ? '1 abono de conciliación' : reconciliation.payments.length + ' abonos de conciliación'}</summary>
          <ul>{reconciliation.payments.map(payment => <li key={payment.id}><time dateTime={payment.date}>{payment.date}</time> · {crmMoney(payment.amount)}</li>)}</ul>
        </details> : <p className="muted">Sin abonos de conciliación vinculados.</p>)}
      </article>)}
    </div>
  </section>;
}
