'use client';

import {useEffect, useId, useMemo, useRef, useState, type ReactNode} from 'react';
import {addAgendaDays, agendaDate, validAgendaDate} from '@/lib/calendar-core';
import {contactEventsForScope, type ContactEventScope, type ContactEvent} from '@/lib/crm-contact-events';
import type {ContactReconciliationEvent} from '@/lib/crm-contact-reconciliation';
import {crmMoney, type CrmShow} from '@/lib/crm-show';
import type {CrmRequest} from './crm-workspace';

import {ShareRecord} from './crm-share-control';
export {ShareRecord} from './crm-share-control';

export function ContactReturn<T>({accountOpen,id,api,update}: {accountOpen:boolean;id:string;api:CrmRequest;update:(v:T)=>void}) {
  const previous=useRef(accountOpen), updateRef=useRef(update);
  useEffect(()=>{updateRef.current=update;},[update]);
  useEffect(()=>{
    let current=true;
    if(previous.current&&!accountOpen)api<T>('/api/crm?view=contact&id='+encodeURIComponent(id))
      .then(v=>{if(current)updateRef.current(v);}).catch(()=>{});
    previous.current=accountOpen;
    return ()=>{current=false;};
  },[accountOpen,id,api]);
  return null;
}

const scopes = [['active', 'Eventos activos'], ['all', 'Todos los eventos']] as const;
const monthName = new Intl.DateTimeFormat('es-CO', {month:'short', timeZone:'UTC'});
const paymentDate = new Intl.DateTimeFormat('es-CO', {day:'numeric', month:'short', year:'numeric', timeZone:'UTC'});
type Payment = {id:string; amount:number; paymentDate:string; status:string};

export function ContactProfileHead({children, back, busy, id, name}: {id:string; name:string; children:ReactNode; back:()=>void; busy:boolean}) {
  return <header className="contact-profile-head">
    <button type="button" className="contact-back" onClick={back} disabled={busy}><span aria-hidden="true">←</span> Empresarios</button>
    <div className="contact-profile-titlebar"><div className="crm-share-title">{children}<ShareRecord kind="empresario" id={id} name={name}/></div><small>Valores en COP</small></div>
  </header>;
}

export function ContactProfileExtras({children, edit, busy, count}: {children:ReactNode; edit:()=>void; busy:boolean; count:number}) {
  return <footer className="contact-profile-extras">
    <details><summary>Contratos y documentos{count > 0 && <span className="contact-count">{count}</span>}</summary>{children}</details>
    <button type="button" className="contact-link" onClick={edit} disabled={busy}>Editar empresario</button>
  </footer>;
}

function EventDate({date}: {date:string}) {
  if (!validAgendaDate(date)) return <span className="contact-date">Sin fecha</span>;
  const day = new Date(date + 'T12:00:00Z');
  const [year,, number] = date.split('-');
  return <time className="contact-date" dateTime={date} aria-label={paymentDate.format(day)}>
    <strong>{Number(number)}</strong><span>{monthName.format(day).replace('.', '')} {year}</span>
  </time>;
}

function PaymentRow({date, amount, voided}: {date:string; amount:number; voided?:boolean}) {
  return <li><time dateTime={date}>{validAgendaDate(date) ? paymentDate.format(new Date(date + 'T12:00:00Z')) : 'Sin fecha'}</time>
    {voided && <span>Anulado</span>}<strong>{crmMoney(amount)}</strong></li>;
}

function EventPayments({event, api, openShow}: {event:ContactEvent; api:CrmRequest; openShow:(show:Pick<CrmShow,'id'>)=>void}) {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const show = event.show, showID = show?.id;
  useEffect(() => {
    if (!showID) return;
    let current = true;
    setError('');
    api<{payments:Payment[]}>('/api/crm?id=' + encodeURIComponent(showID)).then(result => {
      if (current) setPayments(result.payments);
    }).catch((e:unknown) => {
      if (current) setError(e instanceof Error ? e.message : 'No se pudieron cargar los abonos.');
    });
    return () => { current = false; };
  }, [api, showID, show?.version, attempt]);
  const receipts = event.reconciliation?.payments ?? [];
  return <div className="contact-payment-detail">
    {show && <section><h4>Abonos del CRM</h4>
      {error ? <div role="alert">{error} <button type="button" className="contact-link" onClick={()=>setAttempt(attempt + 1)}>Reintentar</button></div>
        : payments === null ? <p role="status">Cargando abonos…</p>
        : payments.length ? <ul>{payments.map(p=><PaymentRow key={p.id} date={p.paymentDate} amount={p.amount} voided={p.status === 'voided'}/>)}</ul>
        : <p>Sin abonos registrados.</p>}
      <button type="button" className="contact-link" onClick={()=>openShow(show)}>Abrir cuenta del show <span aria-hidden="true">›</span></button>
    </section>}
    {event.reconciliation && <section><h4>Abonos de conciliación</h4>
      {receipts.length ? <ul>{receipts.map(p=><PaymentRow key={p.id} date={p.date} amount={p.amount}/>)}</ul> : <p>Sin abonos vinculados.</p>}
    {!show && <ShareRecord kind="evento" id={event.id} name={event.title}/>}</section>}
  </div>;
}

function EventCard({event, api, openShow}: {event:ContactEvent; api:CrmRequest; openShow:(show:Pick<CrmShow,'id'>)=>void}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId(), {show} = event;
  const balance = show?.balance;
  const status = show?.sourceState === 'deleted' ? 'Eliminado' : show?.sourceState === 'deleting' ? 'Eliminación en curso'
    : show?.status === 'cancelled' || event.reconciliation?.cancelled ? 'Cancelado'
    : show?.status === 'ignored' || event.reconciliation?.ignored ? 'Ignorado' : '';
  return <article className="contact-event-card" aria-label={event.title}>
    <div className="contact-event-row" onClick={e=>{
      if((e.target as HTMLElement).closest('a,button')||window.getSelection()?.toString())return;
      e.currentTarget.querySelector<HTMLElement>('.contact-event-open')?.click();
    }}>
      <EventDate date={event.date}/>
      <div className="contact-event-name"><h3>{show || event.reconciliation?.source==='crm'
        ? <button type="button" className="contact-event-open" onClick={()=>openShow({id:event.id})}>{event.title}</button>
        : <a className="contact-event-open" href={'/crm/reconciliation?origen=empresarios&show='+encodeURIComponent(event.id)} target="_blank" rel="noopener">{event.title}</a>}</h3>{event.city && <p>{event.city}</p>}{status && <small>{status}</small>}</div>
      <div className="contact-event-value"><small>Precio de venta</small><strong>{show?.sale == null ? 'Pendiente de precio' : crmMoney(show.sale)}</strong></div>
      <div className={'contact-event-value' + (balance === 0 ? ' is-settled' : '')}><small>{status === 'Cancelado' ? 'Saldo histórico' : balance != null && balance < 0 ? 'Saldo a favor' : 'Saldo por cobrar'}</small>
        <strong>{balance === 0 && <span aria-hidden="true">✓ </span>}{balance == null ? 'Por calcular' : crmMoney(Math.abs(balance))}</strong></div>
      <button type="button" className="contact-link contact-payment-toggle" aria-expanded={expanded} aria-controls={id}
        onClick={()=>setExpanded(!expanded)}>{expanded ? 'Ocultar abonos' : 'Ver abonos'} <span aria-hidden="true">{expanded ? '⌄' : '›'}</span></button>
    </div>
    <div id={id} hidden={!expanded}>{expanded && <EventPayments event={event} api={api} openShow={openShow}/>}</div>
  </article>;
}

export function ContactEvents({shows, reconciliationEvents = [], api, openShow}: {
  shows:CrmShow[]; reconciliationEvents?:ContactReconciliationEvent[]; api:CrmRequest; openShow:(show:Pick<CrmShow,'id'>)=>void;
}) {
  const [scope, setScope] = useState<ContactEventScope>('active');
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
  const views = useMemo(() => ({
    active:contactEventsForScope(shows, reconciliationEvents, 'active', today),
    all:contactEventsForScope(shows, reconciliationEvents, 'all', today)
  }), [shows, reconciliationEvents, today]);
  const view = views[scope], allUnpriced = view.unpriced > 0 && view.priced === 0;
  return <section aria-label="Eventos del empresario" className="contact-events">
    <div className="contact-tabs" role="tablist" aria-label="Eventos del empresario">
      {scopes.map(([key, label], index) => <button key={key} type="button" role="tab" id={id + key}
        aria-selected={scope === key} aria-controls={id + 'panel'} tabIndex={scope === key ? 0 : -1}
        onClick={() => setScope(key)} onKeyDown={event => {
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 :
            ['ArrowLeft', 'ArrowRight'].includes(event.key) ? 1 - index : undefined;
          if (next === undefined) return;
          event.preventDefault(); setScope(scopes[next][0]);
          document.getElementById(id + scopes[next][0])?.focus();
        }}>{label} <span className="contact-count">{views[key].events.length}</span></button>)}
    </div>
    <div role="tabpanel" id={id + 'panel'} aria-labelledby={id + scope} tabIndex={0}>
      <div className="contact-totals">
        <div><small>Venta total</small><strong>{allUnpriced ? 'Pendiente de precio' : crmMoney(view.sales)}</strong></div>
        <div><small>Saldo total por cobrar</small><strong>{allUnpriced ? 'Por calcular' : crmMoney(view.pending)}</strong></div>
      </div>
      {view.priced > 0 && view.unpriced > 0 && <p className="contact-price-note">{view.unpriced === 1 ? '1 evento sin precio' : view.unpriced + ' eventos sin precio'}</p>}
      {scope === 'all' && view.excluded > 0 && <p className="contact-price-note">Los totales excluyen los eventos cancelados, ignorados o eliminados.</p>}
      {view.events.length ? <div className="contact-event-list">{view.events.map(event=><EventCard key={event.id} event={event} api={api} openShow={openShow}/>)}</div>
        : <p className="contact-empty">{scope === 'active' ? 'Sin eventos próximos.' : 'Sin eventos vinculados.'}
          {scope === 'active' && views.all.events.length > 0 && <button type="button" className="contact-link" onClick={()=>setScope('all')}>Ver todos los eventos</button>}</p>}
    </div>
  </section>;
}
