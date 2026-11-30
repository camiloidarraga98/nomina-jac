import {camiloEmployeeId,routeDrivers} from './payroll';
import type {PayrollState,Period} from './payroll';
export const isOwnerEmail=(email:string)=>email.trim().toLowerCase()==='camilo@mac2you.co';
export function sameValue(a:unknown,b:unknown):boolean{if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;if(Array.isArray(a)!==Array.isArray(b))return false;const aa=a as Record<string,unknown>,bb=b as Record<string,unknown>,ak=Object.keys(aa).filter(k=>aa[k]!==undefined),bk=Object.keys(bb).filter(k=>bb[k]!==undefined);return ak.length===bk.length&&ak.every(k=>Object.hasOwn(bb,k)&&sameValue(aa[k],bb[k]));}
export function reopenPeriod(p:Period,actor:string,authorized=isOwnerEmail(actor)){if(!authorized)throw new Error('No tienes permiso para modificar cierres de quincena.');if(p.status!=='cerrada'||!p.snapshot)throw new Error('La quincena no está cerrada.');if((p.revisions?.length||0)>=50)throw new Error('Este cierre alcanzó el límite de revisiones.');p.revisions=[...(p.revisions||[]),structuredClone(p.snapshot)];p.calculationBase={employees:structuredClone(p.snapshot.employees),settings:structuredClone(p.snapshot.settings)};p.ownerOnly=true;p.reopenedAt=new Date().toISOString();p.reopenedBy=actor;p.status='abierta';delete p.snapshot;}
export function deleteEmployee(state:PayrollState,id:string){const e=state.employees.find(e=>e.id===id);if(!e||e.deleted)throw new Error('La persona no existe o ya fue eliminada.');for(const p of state.periods.filter(p=>p.status==='abierta'&&!p.calculationBase)){if(p.shows.some(s=>s.participants.some(x=>x.employeeId===id))||p.movements.some(x=>x.employeeId===id)||p.routes.some(x=>routeDrivers(x).some(d=>d.employeeId===id))||p.hours.some(x=>x.employeeId===id))throw new Error('Esta persona tiene registros en una quincena abierta. Retira esos registros o cierra la quincena antes de eliminarla.');}e.active=false;e.deleted=true;}
// Older clients can omit this optional field when replacing an employee record.
export function preserveCamiloCommissionRate(current:PayrollState,next:PayrollState){
 const incoming=next.employees.find(e=>e.id===camiloEmployeeId);
 if(!incoming||incoming.commissionRate!==undefined)return;
 const saved=current.employees.find(e=>e.id===camiloEmployeeId)?.commissionRate;
 if(saved!==undefined)incoming.commissionRate=saved;
}
export function validateSave(current:PayrollState,next:PayrollState,actor:string,canModifyClosed=isOwnerEmail(actor)):string|null{
 for(const old of current.employees){const e=next.employees.find(e=>e.id===old.id);if(!e)return 'Usa la opción Eliminar persona para conservar el historial.';if(!!e.deleted!==!!old.deleted)return 'Usa la opción de eliminar o restaurar persona.';if(old.deleted&&!sameValue(e,old))return 'Restaura la persona antes de modificarla.';}
 for(const old of current.employees){
  if(!old.benefits)continue;
  const profile=next.employees.find(e=>e.id===old.id)?.benefits;
  if(!profile)return 'Actualiza el formulario para conservar la ficha laboral.';
  if(old.benefits.payments.some(payment=>!sameValue(payment,profile.payments.find(p=>p.id===payment.id))))return 'Conserva los registros de pago y consignación de prestaciones.';
 }
 for(const p of current.periods){const n=next.periods.find(n=>n.id===p.id);if(!n)return 'Usa la opción Eliminar quincena, exclusiva de administradores, para borrar un período.';if(p.status==='cerrada'&&(!n||!sameValue(n,p)))return 'Reabre la quincena antes de modificarla.';if(p.ownerOnly&&!canModifyClosed&&(!n||!sameValue(n,p)))return 'No tienes permiso para modificar cierres de quincena.';if(p.ownerOnly&&p.status==='abierta'&&!n)return 'No se puede eliminar una quincena reabierta.';
 for(const h of p.hours){const leave=n.hours.find(other=>other.employeeId===h.employeeId)?.vacationLeave;
 if(h.vacationLeave&&(leave===undefined||(h.vacationLeave.dates&&leave&&!leave.dates)))
  return 'Actualiza el formulario para conservar las vacaciones registradas. Puedes retirarlas de forma explícita en Horas y salarios.';}
 if(p.showExpenses?.length&&n&&n.showExpenses===undefined)return 'Actualiza el formulario para conservar los gastos vinculados a shows.';
 if(n)for(const show of p.shows)if(show.promotional===true&&n.shows.find(s=>s.id===show.id)?.promotional===undefined&&n.shows.some(s=>s.id===show.id))return 'Actualiza el formulario para conservar la clasificación promocional del show.';
 if(n)for(const show of p.shows){const next=n.shows.find(s=>s.id===show.id);if(show.halfPay===true&&next?.promotional===true&&next.halfPay===undefined)return 'Actualiza el formulario para conservar el pago del 50% del show promocional.';}
 if(n){for(const key of ['revisions','ownerOnly','reopenedAt','reopenedBy'] as const)if(!sameValue(n[key],p[key]))return 'Usa las acciones de reapertura y cierre para modificar el historial.';if(!p.ownerOnly&&!sameValue(n.calculationBase,p.calculationBase))return 'No puedes modificar las condiciones históricas de esta quincena.';}
 }
 for(const p of next.periods){const old=current.periods.find(o=>o.id===p.id);if(p.status==='cerrada'&&old?.status!=='cerrada')return 'Usa la acción de cierre para cerrar una quincena.';if(p.status==='abierta'&&p.snapshot)return 'Un borrador no puede contener un cierre.';if(!old&&(p.ownerOnly||p.calculationBase||p.revisions?.length||p.reopenedBy||p.reopenedAt))return 'Una quincena nueva no puede tener historial de reapertura.';}
 return null;
}
