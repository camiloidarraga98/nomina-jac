import { readAgenda } from '../calendar';
import { AccessError, checkCurrent, reserveRead, scopedOwner, type Access } from './access';
import { type Resource, type Row } from './catalog';

const definitions = {
  q:{type:'string',maxLength:120,description:'Texto que debe aparecer en el resultado. También busca el identificador.'},
  desde:{type:'string',format:'date',description:'Fecha inicial incluida, AAAA-MM-DD.'},
  hasta:{type:'string',format:'date',description:'Fecha final incluida, AAAA-MM-DD.'},
  valor:{type:'number',minimum:0,maximum:1e14,description:'Valor exacto en COP, con hasta dos decimales.'},
  evento_id:{type:'string',maxLength:150,description:'Identificador exacto del show en JAC.'},
  mes:{type:'string',pattern:'^(19|20|21)[0-9]{2}-(0[1-9]|1[0-2])$',description:'Mes de la agenda AAAA-MM. Por defecto se consulta el mes actual de Colombia.'},
  limit:{type:'integer',minimum:1,maximum:50,default:20,description:'Número de resultados por página.'},
  offset:{type:'integer',minimum:0,maximum:1_000_000,default:0,description:'Copia next_offset de la respuesta anterior.'},
} as const;
type Param=keyof typeof definitions;
export const paramsFor=(r:Resource):Param[] => ['q',...(r.date?['desde','hasta']:[]),...(r.amount?['valor']:[]),
  ...(r.show?['evento_id']:[]),...(r.scope==='agenda'?['mes']:[]),'limit','offset'] as Param[];
export const inputSchema=(r:Resource)=>({type:'object',properties:Object.fromEntries(paramsFor(r).map(k=>[k,definitions[k]])),additionalProperties:false});
const validDate=(s:string)=> /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
type Page = {datos:Row[];next_offset:number|null};
function page(rows:Row[],offset:number,limit:number,r:Resource):Page {
  return {datos:rows.slice(0,limit).map(item=>r.shape?r.shape(item):item),next_offset:rows.length>limit?offset+limit:null};
}
function validate(input:Record<string,unknown>,r:Resource) {
  const allowed=paramsFor(r);
  if(Object.keys(input).some(k=>!allowed.includes(k as Param))) throw new AccessError(400,'La consulta contiene parámetros no admitidos.');
  for(const key of ['q','mes','desde','hasta','evento_id'] as const) {
    if(input[key]!==undefined && (typeof input[key]!=='string' || (input[key] as string).length>(key==='q'?120:150)))
      throw new AccessError(400,`Revisa el parámetro ${key}.`);
  }
  const q=String(input.q??'').trim(), mes=String(input.mes??''), desde=String(input.desde??''), hasta=String(input.hasta??'');
  if((input.desde!==undefined&&!validDate(desde)) || (input.hasta!==undefined&&!validDate(hasta)) || (desde&&hasta&&desde>hasta))
    throw new AccessError(400,'Revisa el intervalo de fechas.');
  if(input.mes!==undefined&&!/^(19|20|21)\d\d-(0[1-9]|1[0-2])$/.test(mes)) throw new AccessError(400,'Indica el mes como AAAA-MM.');
  const limit=input.limit??20,offset=input.offset??0,valor=input.valor;
  if(typeof limit!=='number'||!Number.isInteger(limit)||limit<1||limit>50||typeof offset!=='number'||!Number.isInteger(offset)||offset<0||offset>1_000_000)
    throw new AccessError(400,'Usa un límite entre 1 y 50 y un desplazamiento válido.');
  if(valor!==undefined && (typeof valor!=='number'||!Number.isFinite(valor)||valor<0||valor>1e14||
    Math.abs(Math.round(valor*100)/100-valor)>0.000001)) throw new AccessError(400,'Indica un importe válido en pesos.');
  return {q,desde,hasta,mes,limit,offset,valor:valor as number|undefined,evento:String(input.evento_id??'')};
}
export function restInput(query:URLSearchParams):Record<string,unknown> {
  const input:Record<string,unknown>=Object.create(null);
  for(const [k,v] of query) {
    if(Object.hasOwn(input,k)) throw new AccessError(400,`El parámetro ${k} se repite.`);
    input[k]=['limit','offset','valor'].includes(k) ? (/^\d+(?:\.\d+)?$/.test(v)?Number(v):NaN) : v;
  }
  return input;
}
export async function consult(db:D1Database,access:Access,r:Resource,input:Record<string,unknown>):Promise<Page> {
  if(!access.scopes.includes(r.scope)) throw new AccessError(403,'La conexión no tiene permiso para esta consulta.');
  const {q,desde,hasta,mes,limit,offset,valor,evento}=validate(input,r);
  await reserveRead(db,access,r.scope);
  let result:Page;
  if(r.scope==='agenda') {
    const data=await readAgenda(mes || (desde||hasta).slice(0,7) || undefined,{monthOnly:true}).catch(()=>{
      throw new AccessError(503,'La agenda de JAC no está disponible en este momento.');
    });
    if(!data.connection.connected||!data.connection.selected) throw new AccessError(503,'JAC necesita un calendario conectado para consultar la agenda.');
    const asDay=(instant:string)=> instant.length===10?instant:new Date(Date.parse(instant)-5*3600000).toISOString().slice(0,10);
    const rows=data.events.map(e=>({id:e.id,evento:e.title,inicio:e.start,fin:e.end,todo_el_dia:e.allDay,lugar:e.location,fecha:asDay(e.start)}))
      .filter(e=>e.fecha.slice(0,7)===data.month && (!desde||e.fecha>=desde) && (!hasta||e.fecha<=hasta) &&
        (!q||[e.id,e.evento,e.lugar].some(v=>v.toLocaleLowerCase('es').includes(q.toLocaleLowerCase('es')))))
      .sort((a,b)=>a.inicio.localeCompare(b.inicio)||a.id.localeCompare(b.id));
    result=page(rows.slice(offset,offset+limit+1),offset,limit,r);
  } else {
    const params:(number|string)[]=[access.hash,r.scope,r.scope],conditions=['EXISTS(SELECT 1 FROM grant_owner)'];
    if(q){conditions.push(`(${['id',...r.search].map(k=>`instr(lower(CAST(${k} AS TEXT)), lower(?))>0`).join(' OR ')})`);
      params.push(...['id',...r.search].map(()=>q));}
    if(desde){conditions.push(`${r.date}>=?`);params.push(desde);}
    if(hasta){conditions.push(`${r.date}<=?`);params.push(hasta);}
    if(valor!==undefined){conditions.push(`${r.amount}=?`);params.push(valor);}
    if(evento){conditions.push(`${r.show}=?`);params.push(evento);}
    const sql=`WITH grant_owner AS (${scopedOwner}) SELECT * FROM (${r.sql}) AS visible
      WHERE ${conditions.join(' AND ')} ORDER BY ${r.order} LIMIT ? OFFSET ?`;
    const rows=await db.prepare(sql).bind(...params,limit+1,offset).all<Row>();
    result=page(rows.results,offset,limit,r);
  }
  // Authorization can change during a Calendar call or an expensive D1 query.
  await checkCurrent(db,access,r.scope);
  return result;
}
