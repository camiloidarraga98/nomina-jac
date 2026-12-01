import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {agendaDate} from '../lib/calendar-core.ts';

const bundle = await build({entryPoints:['lib/crm-contact-events.ts'], bundle:true, format:'esm', write:false});
const {contactEventsForScope} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const show = (id, showDate, overrides = {}) => ({
  id, title:id, municipality:'Cali', showDate, status:'active', sourceState:'present',
  sale:100.25, paid:40.10, balance:60.15, ...overrides
});
const receipt = (id, date, amounts, overrides = {}) => ({
  id, title:id, date, city:'Cali', ...overrides,
  payments:amounts.map((amount, i) => ({id:id+i, date:'2020-03-01', amount}))
});

test('ambas fuentes comparten la fecha del evento y conservan sus importes por separado', () => {
  const shows = [show('anterior','2026-11-30'), show('hoy','2026-12-01'), show('compartido','2026-12-02'),
    show('ignorado','2026-12-04',{status:'ignored'}), show('eliminado','2026-12-05',{sourceState:'deleted'}),
    show('eliminando','2026-12-30',{sourceState:'deleting'}), show('sin-precio','2028-01-05',{sale:null,paid:0,balance:null})];
  const receipts = [receipt('anterior','2026-11-30',[125]), receipt('hoy','2026-12-01',[130]),
    receipt('compartido','2026-12-02',[40.10,0.20]), receipt('solo-conciliación','2026-12-03',[9.75]),
    receipt('ignorado-de-otro-empresario','2026-12-06',[50],{ignored:true}),receipt('sin-fecha','',[])];
  const day = agendaDate(new Date('2026-12-02T04:59:59Z'));
  assert.equal(day, '2026-12-01');
  const {events, ...totals} = contactEventsForScope(shows, receipts, 'active', day);
  assert.deepEqual(events.map(e=>e.id), ['compartido','solo-conciliación','sin-precio']);
  assert.equal(events[0].show, shows[2]);
  assert.equal(events[0].reconciliation.payments.length, 2);
  assert.deepEqual(totals,{priced:1,unpriced:2,excluded:0,sales:100.25,paid:40.10,pending:60.15,reconciled:50.05});
  const {events:all, ...allTotals} = contactEventsForScope(shows, receipts, 'all', day);
  assert.equal(all.length, 10);
  assert.equal(all.filter(e=>e.id==='compartido').length, 1);
  assert.deepEqual(allTotals,{priced:3,unpriced:3,excluded:4,sales:300.75,paid:120.30,pending:180.45,reconciled:355.05});
  const midnight = agendaDate(new Date('2026-12-02T05:00:00Z'));
  const next = contactEventsForScope(shows, receipts, 'active', midnight);
  assert.deepEqual(next.events.map(e=>e.id), ['solo-conciliación','sin-precio']);
  assert.equal(next.reconciled, 9.75);
  assert.equal(next.sales, 0);
  assert.deepEqual(contactEventsForScope(shows, receipts, 'active', '2028-01-05'),{
    events:[], priced:0, unpriced:0, excluded:0, sales:0, paid:0, pending:0, reconciled:0
  });
});
