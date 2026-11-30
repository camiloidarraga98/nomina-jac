import type {BenefitProfile} from './payroll-benefits';
import {payrollContributionBase,vacationItem,vacationIssue,type VacationLeave} from './payroll-vacation';
import {canReceiveRoutePay} from './payroll-routes';
export type Category='musicos'|'tecnica'|'conductores'|'administracion'|'comision';
export const categoryNames:Record<Category,string>={musicos:'Músicos',tecnica:'Técnica',conductores:'Conductores',administracion:'Dependientes',comision:'Comisiones y otros'};
export const hourNames=['Recargo nocturno','Recargo dominical diurno','Recargo dominical nocturno','Extra diurna','Extra nocturna','Extra dominical diurna','Extra dominical nocturna'];
export type Employee={id:string;name:string;document:string;role:string;category:Category;active:boolean;showRate:number;kmRate:number;fixedService:number;withholding:number;ica:number;salary:number;transport:number;pension:boolean;health:boolean;cycle:'quincenal'|'mensual';monthlyHalf:1|2;nonSalary:number;contributionBase:number;incomeTax:number;solidarity:number;commissionRate?:number;benefits?:BenefitProfile;deleted?:boolean;email?:string};
export type Concept={id:string;name:string;amount:number;kind:'servicio'|'reintegro'|'salarial'|'descuento'};
export type Show={id:string;date:string;name:string;sale:number;promotional?:boolean;halfPay?:boolean;crmShowId?:string;crmVersion?:number;participants:{employeeId:string;amount:number}[]};
export const showHonorarium=(show:Pick<Show,'promotional'|'halfPay'>,base:number)=>show.promotional===true&&show.halfPay===true ? round(base*.5) : base;
export function payrollGeneral(result:Pick<Snapshot,'total'|'gross'|'camiloCommission'>){const camilo=result.camiloCommission?.amount??null;return {team:result.total,camilo,total:camilo===null?null:round(result.total+camilo),gross:camilo===null?null:round(result.gross+camilo)};}
export const showExpenseNames={tiquetes:'Tiquetes',hoteles:'Hoteles',alimentacion:'Alimentación',otros:'Otros gastos'};
export type ShowExpense={id:string;showId:string;date:string;category:keyof typeof showExpenseNames;concept:string;amount:number;note:string};
export type CommissionShow={id:string;name:string;date:string;promotional:boolean;sale:number;musicians:number;technical:number;drivers:number;expenses:number;cost:number;deductible:number};
export type CamiloCommission={rate:number;sales:number;costs:number;promotionalCosts:number;balance:number;base:number;amount:number|null;shows:CommissionShow[];issues:string[];unlinkedKilometers:number};
export type Movement={id:string;employeeId:string;concept:string;kind:Concept['kind'];quantity:number;amount:number;note:string};
export type Hours={employeeId:string;counts:number[];days:number;vacations:number;vacationLeave?:VacationLeave|null;note:string};
export type LegacyRoute={id:string;employeeId:string;date:string;name:string;km:number;rate:number};
export type ShowRoute={id:string;showId:string;date:string;name:string;km:number;drivers:{employeeId:string;rate:number}[]};
export type ExtraRoute={id:string;kind:'extra';date:string;name:string;km:number;drivers:{employeeId:string;rate:number}[]};
export type Route=LegacyRoute|ShowRoute|ExtraRoute;
export const routeDrivers=(r:Route)=>'drivers' in r?r.drivers:[{employeeId:r.employeeId,rate:r.rate}];
export function legacyRoutesForShow(p:Period,show:Show):LegacyRoute[]{return p.routes.filter((r):r is LegacyRoute=>'employeeId' in r&&r.date===show.date&&(r.name.trim().toLocaleLowerCase('es')===show.name.trim().toLocaleLowerCase('es')||p.shows.filter(s=>s.date===show.date).length===1));}
export function setShowRoute(p:Period,r:ShowRoute){const show=p.shows.find(s=>s.id===r.showId);if(!show)throw new Error('El show no existe.');const old=new Set(legacyRoutesForShow(p,show).map(x=>x.id));p.routes=p.routes.filter(x=>!old.has(x.id)&&!('showId' in x&&x.showId===r.showId));p.routes.push({...r,date:show.date,name:show.name});}
export function updateShow(p:Period,s:Show){const i=p.shows.findIndex(x=>x.id===s.id);if(i<0)p.shows.push(s);else {const old=p.shows[i],next={...s,...(s.crmShowId===undefined&&old.crmShowId?{crmShowId:old.crmShowId,crmVersion:old.crmVersion}:{}),...(s.promotional===undefined&&old.promotional!==undefined?{promotional:old.promotional}:{})};if(next.promotional&&s.halfPay===undefined&&old.halfPay!==undefined)next.halfPay=old.halfPay;p.shows[i]=next;}p.routes=p.routes.map(r=>'showId' in r&&r.showId===s.id?{...r,date:s.date,name:s.name}:r);}
export function removeShow(p:Period,id:string){p.shows=p.shows.filter(s=>s.id!==id);p.routes=p.routes.filter(r=>!('showId' in r&&r.showId===id));if(p.showExpenses)p.showExpenses=p.showExpenses.filter(e=>e.showId!==id);}
export type Item={concept:string;quantity:number;rate:number;amount:number;kind:'ingreso'|'deduccion'|'reintegro';reference?:string};
export type PayrollRow={employeeId:string;name:string;document:string;role:string;category:Category;gross:number;reimbursements:number;deductions:number;net:number;items:Item[]};
export type Snapshot={camiloCommission?:CamiloCommission;rows:PayrollRow[];sale:number;total:number;gross:number;deductions:number;reimbursements:number;company:string;nit:string;start:string;end:string;closedAt:string;closedBy:string;settings:Settings;employees:Employee[]};
export type Period={id:string;start:string;end:string;status:'abierta'|'cerrada';shows:Show[];showExpenses?:ShowExpense[];movements:Movement[];hours:Hours[];routes:Route[];excludedEmployees:string[];snapshot?:Snapshot;revisions?:Snapshot[];calculationBase?:{employees:Employee[];settings:Settings};ownerOnly?:boolean;reopenedAt?:string;reopenedBy?:string};
export type Settings={company:string;nit:string;hourDivisor:number;hourFactors:number[]};
export type PayrollState={employees:Employee[];concepts:Concept[];settings:Settings;periods:Period[]};
export const isRehearsalConcept=(name:string)=>name.trim().normalize('NFC').toLocaleLowerCase('es')==='ensayo';
export const movementPaymentKind=(m:Pick<Movement,'concept'|'kind'>):Movement['kind']=>isRehearsalConcept(m.concept)&&m.kind!=='descuento'?'servicio':m.kind;
export function rehearsalPaymentIssue(m:Pick<Movement,'concept'|'kind'>,employee?:Employee){
 return isRehearsalConcept(m.concept)&&m.kind!=='descuento'&&employee&&employee.salary>0?`${employee.name}: el ensayo solo se paga por evento; no corresponde a una persona con salario fijo.`:null;
}
export function normalizeRehearsalMovements(p:Period):Period{
 if(p.status==='cerrada')return p;
 return {...p,movements:p.movements.map(m=>{const kind=movementPaymentKind(m);return kind===m.kind?m:{...m,kind};})};
}
export const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export const money=(n:number)=>'$ '+Math.round(n).toLocaleString('es-CO',{maximumFractionDigits:0}).replace(/[\u00a0\u202f]/g,' ');
const months=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
export const shortMonth=(date:string)=>['ene.','feb.','mar.','abr.','may.','jun.','jul.','ago.','sept.','oct.','nov.','dic.'][Number(date.slice(5,7))-1];
export function closedDate(date:string){const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(date));const v=(type:string)=>parts.find(p=>p.type===type)?.value;return `${v('day')}/${v('month')}/${v('year')} ${v('hour')}:${v('minute')}`;}
export function periodLabel(p:Pick<Period,'start'|'end'>){return `${Number(p.start.slice(-2))}–${Number(p.end.slice(-2))} ${months[Number(p.start.slice(5,7))-1]} de ${p.start.slice(0,4)}`;}
export function newPeriod(start:string,end:string):Period{return {id:crypto.randomUUID(),start,end,status:'abierta',shows:[],movements:[],hours:[],routes:[],excludedEmployees:[]};}
// Stable ID of Camilo Idarraga Quiceno in the original employee directory.
export const camiloEmployeeId = 'emp-32';
export const defaultCamiloCommissionRate = 0.05;
function commissionForPeriod(state:PayrollState,p:Period,rate:number):CamiloCommission {
 const issues:string[]=[],payable=(id:string)=>state.employees.find(e=>e.id===id&&e.active&&!e.deleted&&!p.excludedEmployees.includes(id));
 const shows:CommissionShow[]=p.shows.map(s=>{
  let musicians=0,technical=0,drivers=0;
  for(const part of s.participants){const e=payable(part.employeeId),amount=showHonorarium(s,part.amount);if(e?.category==='musicos')musicians+=amount;else if(e?.category==='tecnica')technical+=amount;else if(e?.category==='conductores')drivers+=amount;}
  return {id:s.id,name:s.name,date:s.date,promotional:s.promotional===true,sale:s.sale,musicians:round(musicians),technical:round(technical),drivers:round(drivers),expenses:round((p.showExpenses||[]).filter(e=>e.showId===s.id).reduce((v,e)=>v+e.amount,0)),cost:0,deductible:0};
 });
 const byShow=new Map(shows.map(s=>[s.id,s])),legacyMatches=new Map<string,CommissionShow[]>();
 for(const show of p.shows)for(const route of legacyRoutesForShow(p,show)){const list=legacyMatches.get(route.id)||[];list.push(byShow.get(show.id)!);legacyMatches.set(route.id,list);}
 let unlinkedKilometers=0;
 for(const route of p.routes){
  if('kind' in route)continue;
  const value=round(routeDrivers(route).reduce((v,d)=>{const e=payable(d.employeeId);return v+(e&&canReceiveRoutePay(e)?round(route.km*d.rate):0);},0));
  const matches='showId' in route?(byShow.has(route.showId)?[byShow.get(route.showId)!]:[]):legacyMatches.get(route.id)||[];
  if(matches.length===1)matches[0].drivers=round(matches[0].drivers+value);
  else if(matches.length>1&&value>0)issues.push('El recorrido '+route.name+' coincide con varios shows. Vincúlalo a uno solo para calcular la comisión.');
  else unlinkedKilometers=round(unlinkedKilometers+value);
 }
 for(const row of shows){row.cost=round(row.musicians+row.technical+row.drivers+row.expenses);row.deductible=row.promotional?0:row.cost;}
 const sales=round(shows.reduce((v,s)=>v+s.sale,0)),costs=round(shows.reduce((v,s)=>v+s.deductible,0)),promotionalCosts=round(shows.filter(s=>s.promotional).reduce((v,s)=>v+s.cost,0)),balance=round(sales-costs),base=Math.max(0,balance);
 return {rate,sales,costs,promotionalCosts,balance,base,amount:issues.length?null:round(base*rate),shows,issues,unlinkedKilometers};
}
export function calculate(state:PayrollState,p:Period):Omit<Snapshot,'closedAt'|'closedBy'|'employees'>{
 if(p.status==='cerrada'&&p.snapshot)return p.snapshot;
 // Reopened periods keep their other historical conditions. The commission follows the current profile on every open payroll.
 const currentRate=state.employees.find(e=>e.id===camiloEmployeeId)?.commissionRate;
 const commissionRate=p.status==='abierta'?(currentRate??defaultCamiloCommissionRate):defaultCamiloCommissionRate;
 p=normalizeRehearsalMovements(p);
 if(p.calculationBase)state={...state,...p.calculationBase};
 const rows:PayrollRow[]=[];
 for(const e of state.employees){
  if(!e.active||e.deleted||p.excludedEmployees.includes(e.id))continue;
  const moves=p.movements.filter(m=>m.employeeId===e.id&&!rehearsalPaymentIssue(m,e));
  const service:Item[]=[];
  for(const s of p.shows){const part=s.participants.find(x=>x.employeeId===e.id);if(part&&part.amount>0){const amount=showHonorarium(s,part.amount);service.push({concept:s.name+(s.promotional&&s.halfPay?' · Promocional 50%':''),quantity:1,rate:amount,amount,kind:'ingreso',reference:s.date});}}
  for(const r of p.routes){const driver=routeDrivers(r).find(d=>d.employeeId===e.id);if(driver)service.push({concept:'kind' in r?'Kilometraje extra · '+r.name:r.name,quantity:r.km,rate:driver.rate,amount:round(r.km*driver.rate),kind:'ingreso',reference:r.date});}
  if(e.fixedService>0)service.push({concept:'Honorario fijo quincenal',quantity:1,rate:e.fixedService,amount:e.fixedService,kind:'ingreso'});
  for(const m of moves.filter(m=>m.kind==='servicio'))service.push({concept:m.concept+(m.note?' · '+m.note:''),quantity:m.quantity,rate:m.amount,amount:round(m.quantity*m.amount),kind:'ingreso'});
  if(service.length||(!e.salary&&moves.length)){
   const gross=round(service.reduce((v,x)=>v+x.amount,0));
   if(e.ica>0&&gross>0)service.push({concept:`ReteICA (${e.ica*100}%)`,quantity:1,rate:round(gross*e.ica),amount:round(gross*e.ica),kind:'deduccion'});
   if(e.withholding>0&&gross>0)service.push({concept:`Retención (${e.withholding*100}%)`,quantity:1,rate:round(gross*e.withholding),amount:round(gross*e.withholding),kind:'deduccion'});
   for(const m of moves.filter(m=>m.kind==='reintegro'||m.kind==='descuento'))service.push({concept:m.concept+(m.note?' · '+m.note:''),quantity:m.quantity,rate:m.amount,amount:round(m.quantity*m.amount),kind:m.kind==='reintegro'?'reintegro':'deduccion'});
   rows.push(makeRow(e,e.category,service));
  }
  const half=Number(p.start.slice(-2))<=15?1:2;
  if(e.salary>0&&(e.cycle==='quincenal'||e.monthlyHalf===half)){
   const h=p.hours.find(h=>h.employeeId===e.id);const days=h?.days??(e.cycle==='mensual'?30:15);
   const items:Item[]=[{concept:`Salario (${days} días)`,quantity:days,rate:round(e.salary/30),amount:round(e.salary*days/30),kind:'ingreso'}];
   const hourRate=e.salary/state.settings.hourDivisor;
   (h?.counts??Array(7).fill(0)).forEach((n,i)=>{if(n>0)items.push({concept:hourNames[i],quantity:n,rate:round(hourRate*state.settings.hourFactors[i]),amount:round(hourRate*state.settings.hourFactors[i]*n),kind:'ingreso'});});
   if(h&&(h.vacationLeave||h.vacations))items.push(vacationItem(h));
   for(const m of moves.filter(m=>m.kind==='salarial'))items.push({concept:m.concept+(m.note?' · '+m.note:''),quantity:m.quantity,rate:m.amount,amount:round(m.quantity*m.amount),kind:'ingreso'});
   const taxable=payrollContributionBase(items.reduce((v,x)=>v+x.amount,0),e.contributionBase,h?.vacationLeave);
   const transportDays=h?.vacationLeave?.transportDays??days;
   if(e.transport>0&&(!h?.vacationLeave||transportDays>0))items.push({concept:'Auxilio de transporte',quantity:transportDays,rate:round(e.transport/30),amount:round(e.transport*transportDays/30),kind:'reintegro'});
   if(e.nonSalary>0)items.push({concept:'Movilización no salarial',quantity:1,rate:e.nonSalary,amount:e.nonSalary,kind:'reintegro'});
   if(e.health)items.push({concept:'EPS (4%)',quantity:1,rate:round(taxable*0.04),amount:round(taxable*0.04),kind:'deduccion'});
   if(e.pension)items.push({concept:'AFP (4%)',quantity:1,rate:round(taxable*0.04),amount:round(taxable*0.04),kind:'deduccion'});
   if(e.incomeTax>0)items.push({concept:'Retención de nómina',quantity:1,rate:e.incomeTax,amount:e.incomeTax,kind:'deduccion'});
   if(e.solidarity>0)items.push({concept:'Fondo de solidaridad pensional',quantity:1,rate:e.solidarity,amount:e.solidarity,kind:'deduccion'});
   // Shared identity: reimbursements/discounts apply once when a person also receives service pay.
   if(!service.length)for(const m of moves.filter(m=>m.kind==='reintegro'||m.kind==='descuento'))items.push({concept:m.concept+(m.note?' · '+m.note:''),quantity:m.quantity,rate:m.amount,amount:round(m.quantity*m.amount),kind:m.kind==='reintegro'?'reintegro':'deduccion'});
   rows.push(makeRow(e,'administracion',items));
  }
 }
 return {camiloCommission:commissionForPeriod(state,p,commissionRate),rows,sale:round(p.shows.reduce((v,s)=>v+s.sale,0)),total:round(rows.reduce((v,r)=>v+r.net,0)),gross:round(rows.reduce((v,r)=>v+r.gross,0)),deductions:round(rows.reduce((v,r)=>v+r.deductions,0)),reimbursements:round(rows.reduce((v,r)=>v+r.reimbursements,0)),company:state.settings.company,nit:state.settings.nit,start:p.start,end:p.end,settings:structuredClone(state.settings)};
}
function makeRow(e:Employee,category:Category,items:Item[]):PayrollRow{const sum=(k:Item['kind'])=>round(items.filter(x=>x.kind===k).reduce((v,x)=>v+x.amount,0));const gross=sum('ingreso'),reimbursements=sum('reintegro'),deductions=sum('deduccion');return {employeeId:e.id,name:e.name,document:e.document,role:e.role,category,gross,reimbursements,deductions,net:round(gross+reimbursements-deductions),items};}
export function closeIssues(state:PayrollState,p:Period):string[]{
 p=normalizeRehearsalMovements(p);
 if(p.calculationBase)state={...state,...p.calculationBase};
 const result=calculate(state,p),issues:string[]=[];for(const r of result.rows)if(r.net<0)issues.push(`${r.name}: el neto es negativo.`);if(!result.rows.length)issues.push('La quincena no tiene pagos para cerrar.');
 const valid=(id:string)=>state.employees.find(e=>e.id===id&&e.active&&!e.deleted)&&!p.excludedEmployees.includes(id);
 for(const sh of p.shows)for(const part of sh.participants)if(!valid(part.employeeId))issues.push(`El show ${sh.name} contiene una persona excluida o inactiva. Revisa sus participantes.`);
 for(const r of p.routes)for(const d of routeDrivers(r))if(!valid(d.employeeId))issues.push(`El recorrido ${r.name} contiene una persona excluida o inactiva.`);
 for(const m of p.movements){const rehearsalIssue=rehearsalPaymentIssue(m,state.employees.find(e=>e.id===m.employeeId));if(rehearsalIssue)issues.push(rehearsalIssue);if(!valid(m.employeeId))issues.push(`La novedad ${m.concept} corresponde a una persona excluida o inactiva.`);if(m.kind==='salarial'&&!result.rows.some(r=>r.employeeId===m.employeeId&&r.category==='administracion'))issues.push(`La novedad salarial ${m.concept} no tiene un salario en este corte.`);if(!result.rows.some(r=>r.employeeId===m.employeeId))issues.push(`La novedad ${m.concept} no está incluida en un pago. Revisa la frecuencia de la persona.`);}
 for(const h of p.hours)if((h.counts.some(n=>n>0)||h.vacations>0)&&!result.rows.some(r=>r.employeeId===h.employeeId&&r.category==='administracion'))issues.push('Hay horas o vacaciones de una persona fuera de este corte.');
 for(const h of p.hours){const issue=vacationIssue(h,state.employees.find(e=>e.id===h.employeeId),p);if(issue)issues.push(issue);}
 return [...new Set(issues)];
}
