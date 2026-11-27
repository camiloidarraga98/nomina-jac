import {commonHeaders} from '../assistants/access';
import {escapeHtml as e} from '../assistants/portal';
import {matchingDues, type AccountingDocument, type Kind} from './client';
import type {Bank,Link,Show} from './store';

export const route='/crm/siigo';
type Params=Record<string,string>;
const hidden=(p:Params)=>Object.entries(p).map(([name,value])=>`<input type="hidden" name="${e(name)}" value="${e(value)}">`).join('');
export const url=(p:Params)=>route+'?'+new URLSearchParams(p);
const nav=(p:Params,label:string,primary=false)=>`<a class="${primary?'button':'link'}" href="${e(url(p))}">${e(label)}</a>`;
const act=(show:string,fields:Params,label:string,style='')=>`<form method="post" action="${route}">${hidden({show,...fields})}<button class="${style}">${e(label)}</button></form>`;
const money=(n:number|null,c='COP')=>n===null?'Sin desglose':new Intl.NumberFormat('es-CO',{style:'currency',currency:/^[A-Z]{3}$/.test(c)?c:'COP',currencyDisplay:'code',maximumFractionDigits:2}).format(n);
const humanDate=(value:string)=>/^\d{4}-\d{2}-\d{2}/.test(value)?`${value.slice(8,10)}/${value.slice(5,7)}/${value.slice(0,4)}`:value;
const atom=(s:string)=>`<span>${e(s)}</span>`;
const card=(title:string,meta:string,actions:string)=>`<article><div class="row"><div><h3>${e(title)}</h3>${meta}</div><div class="actions">${actions}</div></div></article>`;
export function page(title:string,body:string,status=200) {
  return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} · JAC Music</title><style>
*{box-sizing:border-box}body{margin:0;background:#f2f6f9;color:#17384a;font:16px/1.45 system-ui,-apple-system,sans-serif}header{background:#102f41;color:#fff;padding:14px max(5vw,calc((100vw - 64rem)/2));display:flex;align-items:center;gap:18px}header a{color:inherit}main{max-width:66rem;margin:24px auto;padding:0 18px 44px}h1{font-size:clamp(1.5rem,4vw,2.3rem);line-height:1.13;margin:10px 0}h2{font-size:1.15rem;margin:1.3rem 0 .6rem}h3{font-size:1rem;margin:0 0 .3rem}.muted,.meta{color:#516b7a}.meta{font-size:.89rem;display:flex;gap:4px 16px;flex-wrap:wrap}.row,.actions,nav,.fields{display:flex;align-items:center;gap:.5rem .9rem;flex-wrap:wrap}.row{justify-content:space-between}.row>div:first-child{flex:1 1 15rem}article,.box{background:white;border:1px solid #cfdee5;border-radius:9px;padding:.85rem 1rem;margin:.5rem 0}.fields{align-items:flex-end}label{display:grid;gap:.2rem;color:#355565;font-size:.88rem}input,button,.button,.plain{font:inherit;border-radius:6px;padding:.52rem .78rem}input{min-width:0;border:1px solid #9bb2bf;background:white;color:#17384a}button,.button{display:inline-block;background:#fff;color:#05638d;border:1px solid #bdd0dc;cursor:pointer;text-decoration:none}.primary,a.button{background:#096e9c;border-color:#096e9c;color:white}.link,a{color:#075f89;text-underline-offset:3px}.danger{color:#883b32}form{margin:0}details{margin:.7rem 0}summary{cursor:pointer;color:#24526b}p{margin:.5rem 0 .8rem}.note{border-left:3px solid #399175;padding:.5rem .8rem;background:#e6f4ee}nav{margin:1.1rem 0}a:focus-visible,button:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid #f0ac39;outline-offset:3px}@media(max-width:550px){.fields>label{width:100%}.actions{width:100%}main{padding:0 12px 32px}.row{gap:.65rem}header{padding:.75rem}}
</style></head><body><header><strong>JAC MUSIC</strong><a href="/crm">CRM</a></header><main><h1>${e(title)}</h1>${body}</main></body></html>`,{status,headers:{...commonHeaders,'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'same-origin','X-Frame-Options':'DENY',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}
export function chooser(shows:Show[],q:string,date:string,offset:number){
  const p={q,date};
  return `<form method="get" class="box fields"><label>Evento o empresario<input name="q" value="${e(q)}" maxlength="200"></label><label>Fecha del evento<input type="date" name="date" value="${e(date)}"></label><button>Buscar evento</button></form>
    ${shows.slice(0,25).map(s=>card(s.title,`<div class="meta">${atom(humanDate(s.show_date))}${atom(s.entrepreneur)}</div>`,nav({show:s.id},'Abrir evento'))).join('')||'<p>No hay eventos con esos datos.</p>'}
    ${offset?nav({...p,offset:String(Math.max(0,offset-25))},'Anteriores'):''} ${shows.length>25?nav({...p,offset:String(offset+25)},'Siguientes'):''}`;
}
const notice:Record<string,string>={linked:'Documento vinculado al evento.',removed:'Vínculo retirado.',matched:'Cruce bancario guardado.',cleared:'Cruce bancario retirado.',updated:'Documento actualizado desde Siigo.'};
export function heading(s:Show,saved:string,readonly:boolean){
  return `<p>${e(s.title)} · ${e(humanDate(s.show_date))}${s.entrepreneur?' · '+e(s.entrepreneur):''}</p>${Object.hasOwn(notice,saved)?`<p class="note" role="status">${notice[saved]}</p>`:''}
    <nav>${nav({show:s.id},'Documentos vinculados')}${readonly?'':nav({show:s.id,vista:'facturas'},'Buscar factura en Siigo',true)+' '+nav({show:s.id,vista:'recibos'},'Buscar recibo de caja')}</nav>`;
}
export function overview(show:string,links:Link[],readonly:boolean) {
  const group=(kind:Kind,label:string)=>`<h2>${label}</h2>`+(links.filter(l=>l.kind===kind).map(l=>{
    const d=l.doc;
    const facts=[humanDate(d.date),d.nit?'NIT '+d.nit:'',kind==='invoice'?'Facturado '+money(d.total,d.currency):'Valor del recibo '+money(d.total,d.currency),
      kind==='invoice'?'Saldo Siigo '+money(d.balance,d.currency):d.invoiceName?'Aplicado a '+d.invoiceName+' · '+money(d.applied,d.currency):d.type==='AdvancePayment'?'Anticipo':'Asignación directa',
      d.voided?'Anulado en Siigo':'', 'Consultado '+humanDate(d.fetched)];
    const ref={show,id:l.id,version:String(l.version)};
    const buttons=(kind==='invoice'?nav({show,vista:'aplicados',id:l.id},'Ver recibos aplicados'):nav({show,vista:'banco',id:l.id},l.bank_payment_id?'Revisar cruce bancario':'Vincular a un abono existente'));
    const bank=l.bank_payment_id?`<p>Abono bancario · ${e(humanDate(l.bank_date||''))} · ${e(money(l.bank_amount))}${l.bank_ref?' · '+e(l.bank_ref):''}</p>`:'';
    return card(d.name,`<div class="meta">${facts.filter(Boolean).map(atom).join('')}</div>${bank}`,readonly?'':buttons+act(show,{action:'refresh',id:l.id,version:ref.version},'Actualizar')+nav({...ref,vista:'quitar'},'Desvincular'));
  }).join('')||`<p class="muted">${kind==='invoice'?'Este evento aún no tiene facturas vinculadas.':'Aún no hay recibos vinculados al evento.'}</p>`);
  return group('invoice','Facturas de venta')+group('voucher','Recibos de caja');
}
export function searchForm(show:string,kind:Kind,q:string,nit:string,from:string,to:string){
  return `<form method="get" class="box fields">${hidden({show,vista:kind==='invoice'?'facturas':'recibos',buscar:'1'})}
    <label>Número del documento<input name="q" maxlength="100" value="${e(q)}" placeholder="${kind==='invoice'?'FV-1-123':'RC-1-123'}"></label>
    ${kind==='invoice'?`<label>NIT del cliente<input name="nit" maxlength="30" value="${e(nit)}"></label>`:''}
    <label>Desde<input name="desde" type="date" value="${e(from)}"></label><label>Hasta<input name="hasta" type="date" value="${e(to)}"></label>
    <button class="primary">Buscar en Siigo</button></form>`;
}
export function searchRows(show:string,kind:Kind,docs:AccountingDocument[],linked:Link[],onlyInvoice?:Link) {
  const invoices=onlyInvoice?[onlyInvoice]:linked.filter(l=>l.kind==='invoice');
  return docs.map(d=>{
    const fields={action:'attach',kind,document:d.id};
    const match=invoices.filter(i=>matchingDues(i.doc,d).length);
    const button=(parent:string,label:string)=>linked.some(l=>l.kind===kind&&l.document_id===d.id&&l.invoice_id===parent)?'<span>Ya vinculado</span>':act(show,{...fields,parent},label);
    const actions=d.voided?'Anulado en Siigo':kind==='invoice'?button('','Vincular factura'):match.length?match.map(i=>{
      const dues=matchingDues(i.doc,d),val=dues.every(v=>v.value!==null)?dues.reduce((n,x)=>n+x.value!,0):null;
      return button(i.document_id,'Vincular a '+i.doc.name+' · '+money(val,d.currency));
    }).join(''):d.type==='AdvancePayment'||(!d.dues.length&&d.type!=='DebtPayment')?button('','Vincular al evento'):'Vincula primero la factura correspondiente.';
    return card(d.name,`<div class="meta">${[humanDate(d.date),d.nit?'NIT '+d.nit:'',money(d.total,d.currency),kind==='invoice'?'Saldo '+money(d.balance,d.currency):'',d.type==='AdvancePayment'?'Anticipo':''].filter(Boolean).map(atom).join('')}</div>`,actions);
  }).join('');
}
export function bankList(show:string,link:Link,rows:Bank[],q:string,offset:number){
  const p={show,id:link.id,vista:'banco',q};
  return `<h2>Abono bancario para ${e(link.doc.name)}</h2><p>Valor del recibo ${e(money(link.doc.total,link.doc.currency))}. Al confirmar se guarda la relación con este movimiento.</p>
    ${link.bank_payment_id?act(show,{action:'bank',id:link.id,version:String(link.version),bank:'',bankVersion:'0'},'Retirar cruce actual','danger'):''}
    <form method="get" class="box fields">${hidden({show,id:link.id,vista:'banco'})}<label>Referencia, fecha, tercero o valor<input name="q" value="${e(q)}" maxlength="100"></label><button>Buscar en conciliación</button></form>
    ${rows.slice(0,25).map(b=>card(humanDate(b.date)+' · '+money(b.amount),`<div class="meta">${[b.receipt,b.reference,b.invoice,b.thirdParty].filter(Boolean).map(atom).join('')}</div>`,b.id===link.bank_payment_id?'Vinculado':act(show,{action:'bank',id:link.id,version:String(link.version),bank:b.id,bankVersion:String(b.version)},'Confirmar cruce'))).join('')||'<p>No hay coincidencias. Puedes buscar por la referencia del extracto.</p>'}
    ${offset?nav({...p,offset:String(Math.max(0,offset-25))},'Anteriores'):''} ${rows.length>25?nav({...p,offset:String(offset+25)},'Siguientes'):''}`;
}
export function confirmUnlink(show:string,link:Link){
  return `<section class="box"><h2>Desvincular ${e(link.doc.name)} del evento</h2><p>Se retirará esta relación de la ficha. El documento contable se conserva en Siigo.</p><div class="actions">${act(show,{action:'unlink',id:link.id,version:String(link.version)},'Confirmar desvinculación','danger')}${nav({show},'Cancelar')}</div></section>`;
}
export {nav};
