import {commitShowCancellation} from '../crm-cancellation';
import {AccessError, now, reserveRead, scopedGrant, scopedOwner, type Access} from './access';
import {cancellationScope} from './catalog';
import {mac, sameSecret, signingReady} from './registration';

const prepareName='jac_preparar_cancelacion';
const confirmName='jac_cancelar_evento';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const lifetime=300;

export const cancellationTools=[
  {name:prepareName,title:'Revisar el evento antes de cancelar',
    description:'Usa el ID del show del CRM. Muestra su nombre y fecha y pide confirmación explícita al usuario. Si hay varios shows posibles, pregunta cuál antes de continuar.',
    inputSchema:{type:'object',additionalProperties:false,required:['evento_id'],properties:{evento_id:{type:'string',format:'uuid',description:'ID del evento en el CRM de JAC.'}}},
    annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
  {name:confirmName,title:'Cancelar evento en JAC',
    description:'Usa la confirmación de la vista previa únicamente después de que el usuario confirme ese nombre y fecha. La ficha conserva abonos y comprobantes.',
    inputSchema:{type:'object',additionalProperties:false,required:['confirmacion'],properties:{confirmacion:{type:'string',description:'Confirmación entregada por jac_preparar_cancelacion para este evento.'}}},
    annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:false}}
];

export function isCancellationTool(name:unknown):boolean { return name===prepareName || name===confirmName; }

export async function handleCancellation(db:D1Database, access:Access, name:string, args:Record<string,unknown>, key?:string) {
  if(!signingReady(key))throw new AccessError(503,'La confirmación de eventos no está disponible.');
  await reserveRead(db,access,cancellationScope);
  const bindings=[access.hash,cancellationScope,cancellationScope];
  const sign=(target:string)=>mac(key,'cancel-show',access.hash+'|'+target);
  if(name===prepareName) {
    if(Object.keys(args).length!==1 || typeof args.evento_id!=='string' || !uuid.test(args.evento_id))
      throw new AccessError(400,'Selecciona el ID exacto de un evento del CRM.');
    const show=await db.prepare(`SELECT id,title,show_date,status,source_state,version FROM jac_crm_shows
      WHERE id=? AND EXISTS(${scopedOwner})`).bind(args.evento_id,...bindings)
      .first<{id:string;title:string;show_date:string;status:string;source_state:string;version:number}>();
    if(!show)throw new AccessError(404,'Evento no disponible.');
    if(show.status==='cancelled')return {evento_id:show.id,nombre:show.title,fecha:show.show_date,estado:'cancelado'};
    if(show.status!=='active'||['deleted','deleting'].includes(show.source_state))
      throw new AccessError(409,'Este evento no admite una cancelación.');
    const expires=now()+lifetime, target=[show.id,show.version,expires].join('.');
    return {evento_id:show.id,nombre:show.title,fecha:show.show_date,estado:'pendiente_de_confirmacion',
      mensaje:`¿Cancelar «${show.title}» del ${show.show_date}? Saldrá de los eventos activos de JAC. Podrás consultar sus abonos y comprobantes.`,
      confirmacion:target+'.'+sign(target),vence:new Date(expires*1000).toISOString()};
  }
  if(name!==confirmName || Object.keys(args).length!==1 || typeof args.confirmacion!=='string'||args.confirmacion.length>130)
    throw new AccessError(400,'Primero revisa el evento que deseas cancelar.');
  const parts=args.confirmacion.split('.');
  const [id,revision,expires,signature]=parts;
  if(parts.length!==4 || !uuid.test(id) || !/^[1-9]\d{0,14}$/.test(revision) || !/^\d{10}$/.test(expires) ||
    Number(expires)<=now() || !sameSecret(sign(parts.slice(0,3).join('.')),signature))
    throw new AccessError(400,'Vuelve a revisar el evento y confirma su nombre y fecha.');
  const grant=await db.prepare('SELECT g.id,g.user_id '+scopedGrant)
    .bind(...bindings).first<{id:string;user_id:string}>();
  if(!grant)throw new AccessError(403,'La conexión perdió el permiso de cancelar eventos.');
  const guard={sql:`EXISTS(${scopedOwner} AND g.user_id=? AND g.id=?)`,bindings:[...bindings,grant.user_id,grant.id]};
  const result=await commitShowCancellation(db,{id,version:Number(revision)},grant.user_id,guard,grant.id);
  if(result==='denied')throw new AccessError(403,'La conexión perdió el permiso de cancelar eventos.');
  if(result==='missing')throw new AccessError(404,'Evento no disponible.');
  if(result==='conflict')throw new AccessError(409,'El evento cambió. Vuelve a presentar su nombre y fecha para confirmar.');
  return {evento_id:id,estado:'cancelado'};
}
