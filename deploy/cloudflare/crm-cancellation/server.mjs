// Keep the tenant's deployed CRM and Agenda fixes; transplant only the cancellation changes.
import {readFile} from 'node:fs/promises';

export async function cancellationServer(previous) {
 const fresh=await readFile('dist/server/index.js','utf8');
 function replace(before,after) {
  if(previous.split(before).length!==2)throw Error('Revisa el servidor activo: '+before);
  previous=previous.replace(before,()=>after);
 }
 function extract(start,end) {
  const i=fresh.indexOf(start), j=fresh.indexOf(end,i+start.length);
  if(i<0||j<0||fresh.indexOf(start,i+1)!==-1)throw Error('Recompila el servidor: '+start);
  return fresh.slice(i,j);
 }
 const cancellation=extract('async function cancelCrmShow(', '\nasync function syncCrmMonth(')
  .replace(/id: uuid\$?\d*,/,'id: stringType().uuid(),');
 if(!cancellation.includes('id: stringType().uuid()'))throw Error('Revisa el identificador de evento.');
 replace('async function syncCrmMonth(',cancellation+'\nasync function syncCrmMonth(');
 const route='if (body.action === "addContactFiles") return reply$14(await addCrmContactFiles(u, body.record, guard));';
 replace(route,route+'\n\t\tif (body.action === "cancelShow") return reply$14(await cancelCrmShow(u, body.record, guard));');
 const calendar='if (connection.writeAuthorized && !options.monthOnly)';
 replace(calendar,extract('if (!options.forCrmSync && (monthEvents.length || upcoming.length))',calendar)+calendar);
 replace('await readAgenda(month, { monthOnly: true })','await readAgenda(month, { monthOnly: true, forCrmSync: true })');
 replace('absent = existing.filter((s) => ![','absent = existing.filter((s) => s.status !== "cancelled" && ![');
 replace('|| old && ["deleted", "deleting"].includes(old.source_state)','|| old && (old.status==="cancelled" || ["deleted", "deleting"].includes(old.source_state))');
 replace("WHERE jac_crm_shows.source_state NOT IN ('deleted','deleting') AND (","WHERE jac_crm_shows.status<>'cancelled' AND jac_crm_shows.source_state NOT IN ('deleted','deleting') AND (");
 const removed="SET source_state='deleted',version=version+1,write_nonce=?,updated_at=? WHERE id=? AND version=?";
 replace(removed,removed+" AND status<>'cancelled'");
 const price="AND ${guard.sql} AND ${contact.sql}`).bind(sale,";
 replace(price,"AND status<>'cancelled' "+price);
 const create='WHERE id=? AND sale_cents IS NULL AND source_state NOT IN';
 replace(create,"WHERE id=? AND sale_cents IS NULL AND status<>'cancelled' AND source_state NOT IN");
 const contacts='for (let attempt = 0; attempt < 3; attempt++) {\n\t\tconst contact = await resolveShowContact(p.entrepreneur, p.contactId === void 0 ? old.contact_id';
 replace(contacts,'if (old.status === "cancelled") throw new CrmFailure("El evento está cancelado. Puedes consultar sus condiciones en la ficha.",409);\n\t'+contacts);
 const payment='const show = await showRow(u, p.showId);';
 replace(payment,payment+'\n\tif (show.status==="cancelled") throw new CrmFailure("Para registrar un abono, elige un evento activo.",409);');
 replace('readOnly:["deleted","deleting"].includes(show.source_state)','readOnly:show.status==="cancelled"||["deleted","deleting"].includes(show.source_state)');
 const workspace='var writable=(g,id)=>({sql:g.sql+" AND EXISTS(SELECT 1 FROM jac_crm_shows WHERE id=? AND ';
 replace(workspace,workspace+"status<>'cancelled' AND ");
 return 'import {commitShowCancellation} from "./jac-show-cancellation.mjs";\n'+previous;
}
