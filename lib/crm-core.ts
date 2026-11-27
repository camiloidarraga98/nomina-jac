export {crmMoney,publicCrmShow,type CrmShowRow,type CrmShow} from './crm-show';
import {z} from 'zod';
import municipalities from './colombia-municipalities.json';
import {validAgendaDate,agendaDate,type AgendaEvent} from './calendar-core';
import {hasSection,type AccessUser} from './payroll-permissions';
export class CrmFailure extends Error {constructor(message:string,readonly status=400){super(message);}}
export const canCrm=(u:AccessUser)=>!u.legacy&&u.isOwner&&hasSection(u,'crm');
export const MAX_CENTS=100_000_000_000_000;
export function cents(value:number){const n=Math.round(value*100);if(!Number.isFinite(value)||value<0||n>MAX_CENTS||!Number.isSafeInteger(n)||Math.abs(value*100-n)>0.001)throw new CrmFailure('Revisa el valor COP: usa hasta dos decimales y un máximo de un billón.');return n;}
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const names=[...new Set(municipalities.map(m=>m.name))].map(name=>({name,match:normalize(name)})).concat([{name:'BOGOTÁ, D.C.',match:'BOGOTA'},{name:'SANTIAGO DE CALI',match:'CALI'}]).sort((a,b)=>b.match.length-a.match.length);
export function showMunicipalities(title:string){const text=' '+normalize(title)+' ',found:{name:string;match:string}[]=[];for(const m of names)if(text.includes(' '+m.match+' ')&&!found.some(other=>(' '+other.match+' ').includes(' '+m.match+' ')))found.push(m);return [...new Set(found.map(m=>m.name))];}
export function calendarShowDate(event:AgendaEvent){return event.allDay?event.start:agendaDate(new Date(event.start));}
export type CrmPaymentRow={id:string;show_id:string;amount_cents:number;payment_date:string;note:string;hash:string;actor_id:string;upload_token:string;status:string;version:number;created_at:string;voided_at:string;voided_by:string;void_reason:string};
const uuid=z.string().uuid(),date=z.string().refine(validAgendaDate),amount=z.number().min(0).max(1e12).refine(n=>{try{cents(n);return true;}catch{return false;}});
export const crmShowInput=z.object({id:uuid,version:z.number().int().positive(),sale:amount,entrepreneur:z.string().trim().max(200),contactId:z.string().uuid().nullable().optional(),note:z.string().trim().max(1000),status:z.enum(['active','ignored']),promotional:z.boolean()}).strict();
export const crmPaymentInput=z.object({id:uuid,showId:uuid,amount:amount.refine(n=>n>0),paymentDate:date,note:z.string().trim().max(1000),files:z.array(z.object({filename:z.string().min(1).max(160),data:z.string().max(14*1024*1024)}).strict()).min(1).max(5)}).strict();
export const crmVoidInput=z.object({id:uuid,version:z.number().int().positive(),reason:z.string().trim().min(2).max(500)}).strict();
