import {validAgendaDate} from './calendar-core';
import type {CrmShow} from './crm-show';
import type {ContactReconciliationEvent} from './crm-contact-reconciliation';

export type ContactEventScope = 'all' | 'active';
export type ContactEvent = {
  id: string;
  title: string;
  date: string;
  city: string;
  show?: CrmShow;
  reconciliation?: ContactReconciliationEvent;
};

function currentAccount(show: CrmShow) {
  return show.status === 'active' && show.sourceState !== 'deleted' && show.sourceState !== 'deleting';
}

export function contactEventsForScope(shows: CrmShow[], reconciliation: ContactReconciliationEvent[], scope: ContactEventScope, today: string) {
  const byId = new Map<string, ContactEvent>();
  for (const show of shows) {
    byId.set(show.id, {id: show.id, title: show.title, date: show.showDate, city: show.municipality, show});
  }
  for (const record of reconciliation) {
    const event = byId.get(record.id) ?? {id: record.id, title: record.title, date: record.date, city: record.city};
    event.reconciliation = record;
    byId.set(record.id, event);
  }
  const events = [...byId.values()].filter(event => scope === 'all' || (
    validAgendaDate(event.date) && event.date > today &&
    (!event.show || currentAccount(event.show)) && !event.reconciliation?.ignored && !event.reconciliation?.cancelled
  ));
  events.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    return (scope === 'active' ? byDate : -byDate) || a.title.localeCompare(b.title, 'es') || a.id.localeCompare(b.id);
  });

  let sales = 0, paid = 0, pending = 0, reconciled = 0;
  let priced = 0, unpriced = 0, excluded = 0;
  for (const event of events) {
    if (event.show ? !currentAccount(event.show) : event.reconciliation?.ignored || event.reconciliation?.cancelled) excluded++;
    else if (event.show?.sale == null) unpriced++;
    else priced++;
    if (event.show && currentAccount(event.show)) {
      sales += Math.round((event.show.sale ?? 0) * 100);
      paid += Math.round(event.show.paid * 100);
      pending += Math.round(Math.max(0, event.show.balance ?? 0) * 100);
    }
    for (const payment of event.reconciliation?.payments ?? []) {
      reconciled += Math.round(payment.amount * 100);
    }
  }
  return {events, priced, unpriced, excluded, sales: sales / 100, paid: paid / 100, pending: pending / 100, reconciled: reconciled / 100};
}
