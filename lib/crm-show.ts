export const crmMoney=(amount:number)=>'$ '+amount.toLocaleString('es-CO',{minimumFractionDigits:0,maximumFractionDigits:2});
export type CrmShowRow={id:string;calendar_id:string;event_id:string;title:string;municipality:string;show_date:string;source_state:string;status:string;sale_cents:number|null;paid_cents:number;receipt_sequence:number;entrepreneur:string;contact_id:string;note:string;promotional:number;version:number;created_at:string;updated_at:string};
export function publicCrmShow(r:CrmShowRow){const balance=r.sale_cents===null?null:(r.sale_cents-r.paid_cents)/100;return {id:r.id,title:r.title,municipality:r.municipality,showDate:r.show_date,sourceState:r.source_state,status:r.status,sale:r.sale_cents===null?null:r.sale_cents/100,paid:r.paid_cents/100,receiptNext:(r.receipt_sequence??0)+1,balance,entrepreneur:r.entrepreneur,contactId:r.contact_id||null,note:r.note,promotional:r.promotional===1,version:r.version,updatedAt:r.updated_at};}
export type CrmShow=ReturnType<typeof publicCrmShow>;

export function crmSearchKey(value:string) {
  return value.trim().normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es');
}
