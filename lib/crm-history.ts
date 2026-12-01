import { agendaDate, validAgendaDate } from './calendar-core';
import { crmSearchKey, publicCrmShow, type CrmShowRow } from './crm-show';
import { AccessError, adminSession, json, manager } from './assistants/access';

export const crmHistoryPath = '/api/crm/history';
const pageSize = 25;
const cursorPattern = /^(\d{4}-\d{2}-\d{2})~([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;

// SQLite's lower() only folds ASCII. Normalize the Spanish letters in the
// same way as the list search before using instr() for a literal match.
const letters = [...'ÁÉÍÓÚÜÑáéíóúüñ'];
const equivalents = 'aeiouunaeiouun';
const searchColumns = 'title || char(32) || municipality || char(32) || entrepreneur';
const searchText = 'lower(' + letters.reduce((expr, letter, i) =>
  `replace(${expr},'${letter}','${equivalents[i]}')`, searchColumns) + ')';

export async function crmHistoryHttp(request: Request, db: D1Database): Promise<Response> {
  if (request.method !== 'GET') return json({error:'Usa GET para consultar el historial.'},405,{Allow:'GET'});
  try {
    const actor = await manager(db,request);
    if (!actor) return json({error:'Inicia sesión para consultar los shows.'},401);
    const params = new URL(request.url).searchParams;
    const query = (params.get('q') || '').trim();
    const cursor = params.get('cursor') || '';
    const ignored = params.get('ignored') || '0';
    const payable = params.get('payable') || '0';
    const position = cursorPattern.exec(cursor);
    if (query.length > 200 || !['0','1'].includes(ignored) || !['0','1'].includes(payable) || (cursor && (!position || !validAgendaDate(position[1])))) {
      return json({error:'Revisa los filtros del historial.'},400);
    }
    const today = agendaDate();
    const conditions = ["source_state <> 'deleted'", 'show_date < ?'];
    const values: string[] = [today];
    if (payable === '1') conditions.push("status='active'", 'sale_cents IS NOT NULL', "source_state <> 'deleting'");
    else if (ignored === '0') conditions.push("status IN ('active','cancelled')");
    if (query) {
      conditions.push(`instr(${searchText}, ?) > 0`);
      values.push(crmSearchKey(query));
    }
    if (position) {
      conditions.push('(show_date, id) < (?, ?)');
      values.push(position[1],position[2]);
    }
    const result = await db.prepare(`SELECT * FROM jac_crm_shows
      WHERE ${conditions.join(' AND ')}
      ORDER BY show_date DESC, id DESC LIMIT ?`).bind(...values,pageSize+1).all<CrmShowRow>();
    if (!await db.prepare(adminSession).bind(actor.hash).first()) {
      return json({error:'Tu acceso al CRM cambió.'},403);
    }
    const shows = result.results.slice(0,pageSize).map(publicCrmShow);
    const last = shows.at(-1);
    return json({shows,next:result.results.length > pageSize && last ? last.showDate+'~'+last.id : null});
  } catch (error) {
    if (error instanceof AccessError) return json({error:'El historial requiere acceso al CRM.'},error.status);
    return json({error:'No pudimos consultar los eventos anteriores. Vuelve a intentarlo.'},503);
  }
}
