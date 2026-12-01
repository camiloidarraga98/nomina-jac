import type {ReceiptOption,SharedRecord,RecordKind,SharedEvent,SharedPayment} from './crm-shared-record';
import {sharedPageStyle} from './crm-shared-page-style';

const pesos=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2,minimumFractionDigits:0});
const day=new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const month=new Intl.DateTimeFormat('es-CO',{month:'short',timeZone:'UTC'});
const expiry=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'});
const colombianDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
const escapeHTML=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function asDate(s:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
  const d=new Date(s+'T12:00:00Z');
  return Number.isFinite(d.valueOf())&&d.toISOString().startsWith(s)?d:null;
}
function dateLabel(value:string){const date=asDate(value);return date?day.format(date):'Sin fecha';}
function tile(date:Date|null){
  return date?'<time class="date-tile" datetime="'+date.toISOString().slice(0,10)+'" aria-label="'+day.format(date)+'"><strong>'+date.getUTCDate()+'</strong><small>'+month.format(date).replace('.','')+'</small></time>':'<span class="date-tile" aria-hidden="true">—</span>';
}
function metric(label:string,value:string,primary=false){
  return '<div class="metric'+(primary?' primary':'')+'"><dt>'+label+'</dt><dd>'+value+'</dd></div>';
}
function sale(e:SharedEvent){return e.sale===null?'Por definir':pesos.format(e.sale);}
function balance(e:SharedEvent){return e.balance===null?'Por calcular':pesos.format(Math.abs(e.balance));}
function balanceLabel(e:SharedEvent){return e.cancelled?'Saldo histórico':e.balance!==null&&e.balance<0?'Saldo a favor':'Saldo por cobrar';}
function grouped<T>(items:T[],key:(item:T)=>string){
  const result=new Map<string,T[]>();
  for(const item of items){const id=key(item),group=result.get(id);if(group)group.push(item);else result.set(id,[item]);}
  return result;
}

export function sharedPage(kind:RecordKind,record:SharedRecord,files:ReceiptOption[],path:string,expires:string,activeOnly:boolean){
  const contact=kind==='empresario',today=colombianDay.format(new Date());
  const all=record.events.map(e=>({...e,date:e.date??'',title:e.title||'Evento sin nombre',city:e.city??''}));
  const upcoming=all.filter(e=>e.date>today && e.eligible);
  const events=[...(contact&&activeOnly?upcoming:all)].sort((a,b)=>{
    const nextA=a.date>=today,nextB=b.date>=today;
    if(nextA!==nextB)return nextA?-1:1;
    return (nextA?a.date.localeCompare(b.date):b.date.localeCompare(a.date))||a.title.localeCompare(b.title,'es-CO')||a.id.localeCompare(b.id);
  });
  const payments=grouped(record.payments,p=>p.event+'|'+p.ledger),attachments=grouped(files,f=>f.payment+'|'+f.ledger);
  const fileBase=path.replace(/\/$/,'')+'/comprobante/';
  function movements(e:SharedEvent){
    function paymentRow(p:SharedPayment){
      const receipts=attachments.get(p.id+'|'+p.ledger)??[];
      const links=receipts.map((f,i)=>'<a href="'+fileBase+encodeURIComponent(f.id)+'">Descargar comprobante'+(receipts.length>1?' '+(i+1):'')+'</a>').join('');
      return '<li><time>'+dateLabel(p.date)+'</time><strong>'+pesos.format(p.amount)+'</strong><span class="files">'+links+'</span></li>';
    }
    const groups=['CRM','Conciliación'].map(source=>{
      const rows=payments.get(e.id+'|'+source);
      return rows?.length?'<section class="payments"><h3>Abonos '+(source==='CRM'?'del CRM':'de conciliación')+'</h3><ul>'+rows.map(paymentRow).join('')+'</ul></section>':'';
    }).join('');
    return '<div class="detail">'+(e.paid===null?'':'<p class="date-line">Abonado en el CRM · <strong>'+pesos.format(e.paid)+'</strong></p>')+(groups||'<p class="empty">Sin abonos registrados.</p>')+'</div>';
  }
  function eventCard(e:SharedEvent){
    if(!contact)return '<article class="event standalone"><h2>Abonos del evento</h2>'+movements(e)+'</article>';
    const date=asDate(e.date);
    const meta=[escapeHTML(e.city),date?date.getUTCFullYear():'Sin fecha',e.cancelled?'Cancelado':e.eligible?'':'Fuera del total'].filter(Boolean).join(' · ');
    return '<details class="event"'+(events.length===1?' open':'')+'><summary class="row">'+tile(date)+
      '<span class="identity"><strong class="name">'+escapeHTML(e.title)+'</strong><span class="meta">'+meta+'</span></span>'+
      '<span class="amount"><span class="money-label">Precio de venta</span><strong>'+sale(e)+'</strong></span>'+
      '<span class="amount balance"><span class="money-label">'+balanceLabel(e)+'</span><strong>'+balance(e)+'</strong></span>'+
      '<span class="view-payments"><span class="when-closed">Ver abonos</span><span class="when-open">Ocultar</span><i class="chevron" aria-hidden="true"></i></span></summary>'+movements(e)+'</details>';
  }
  const accounts=events.filter(e=>e.eligible&&e.sale!==null);
  const total=(field:'sale'|'balance')=>pesos.format(accounts.reduce((sum,e)=>sum+Math.round(Math.max(0,e[field]??0)*100),0)/100);
  const first=events[0];
  const summary=contact?(accounts.length?metric('Venta total',total('sale'))+metric('Saldo total por cobrar',total('balance'),true):''):
    first?metric('Precio de venta',sale(first))+metric(balanceLabel(first),balance(first),true):'';
  function tab(label:string,count:number,active:boolean,selected:boolean){
    return '<a href="'+path+(active?'?vista=activos':'')+'"'+(selected?' aria-current="page"':'')+'>'+label+' <span class="count">'+count+'</span></a>';
  }
  const filters=contact?'<div class="events-head"><h2>Eventos</h2><nav class="tabs" aria-label="Eventos">'+tab('Todos',record.events.length,false,!activeOnly)+tab('Activos',upcoming.length,true,activeOnly)+'</nav></div>':'';
  const subtitle=contact?'Ficha de empresario':first?[first.cancelled?'Evento cancelado':'',dateLabel(first.date),escapeHTML(first.city)].filter(Boolean).join(' · '):'Ficha de evento';
  return '<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escapeHTML(record.name)+' · JAC Music</title><style>'+sharedPageStyle+'</style></head><body>'+
    '<header class="brand"><div class="wrap"><img src="/document-jac-logo.png" width="88" height="34" alt="JAC Music"><span class="access"><i class="lock" aria-hidden="true"></i>Solo lectura</span></div></header>'+
    '<main class="wrap"><div class="title"><p>'+subtitle+'</p><h1>'+escapeHTML(record.name)+'</h1></div>'+
    (summary?'<dl class="metrics">'+summary+'</dl>':'')+filters+'<div class="event-list">'+(events.map(eventCard).join('')||'<p class="empty event empty-card">'+(activeOnly?'Sin eventos activos.':'Sin eventos registrados.')+'</p>')+'</div>'+
    '<footer class="foot"><span>Valores en pesos colombianos (COP)</span><span>Vigente hasta el '+escapeHTML(expiry.format(new Date(expires)))+' · Hora de Colombia</span></footer></main></body></html>';
}
