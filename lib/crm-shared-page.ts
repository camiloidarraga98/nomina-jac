import type {ReceiptOption,SharedRecord,RecordKind} from './crm-shared-record';

const money=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2,minimumFractionDigits:0});
const day=new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const expiry=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'});
const date=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))?esc(day.format(new Date(s+'T12:00:00Z'))):'Sin fecha';
const css=`*{box-sizing:border-box}body{margin:0;background:#f3f7fa;color:#15364a;font:16px/1.5 system-ui,sans-serif}header{background:#103447;color:white;padding:15px max(5vw,calc((100% - 900px)/2));font-weight:650}main{max-width:940px;margin:auto;padding:32px 20px}h1{font-size:clamp(26px,4vw,38px);line-height:1.15;margin:5px 0 9px}h2{font-size:20px;margin:0}h3{font-size:16px;margin:18px 0 4px}p{margin:4px 0;color:#4f6778}article{background:white;border:1px solid #d7e2e9;border-radius:12px;padding:20px;margin:16px 0}summary{cursor:pointer}summary h2{display:inline}dl{display:flex;flex-wrap:wrap;gap:12px 48px;margin:16px 0}dt{font-size:13px;color:#526a7b}dd{margin:0;font-size:19px;font-weight:600}ul{padding:0;margin:0;list-style:none}li{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:9px 0;border-top:1px solid #e2eaf0}li span{display:flex;align-items:center;flex-wrap:wrap;gap:12px}a{color:#0066a0}small{color:#4d687b}nav{display:flex;gap:18px;flex-wrap:wrap;margin:15px 0}nav a[aria-current]{font-weight:600}.summary{background:#e3eff7;padding:14px 20px;border-radius:10px}`;
export function sharedPage(kind:RecordKind, record:SharedRecord,files:ReceiptOption[],path:string,expires:string,activeOnly:boolean) {
 const ledgers=new Map<string,typeof record.payments>(),attachments=new Map<string,ReceiptOption[]>();
 for(const p of record.payments){const k=p.event+p.ledger;const group=ledgers.get(k)??[];group.push(p);ledgers.set(k,group);}
 for(const f of files){const k=f.payment+f.ledger;const group=attachments.get(k)??[];group.push(f);attachments.set(k,group);}
 const contact=kind==='empresario';
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const upcoming=record.events.filter(e=>e.date>today&&e.eligible),events=contact&&activeOnly?upcoming:record.events;
 const nav=contact?'<nav aria-label="Eventos"><a '+(!activeOnly?'aria-current="page" ':'')+'href="'+path+'">Todos los eventos ('+record.events.length+')</a><a '+(activeOnly?'aria-current="page" ':'')+'href="'+path+'?vista=activos">Eventos activos ('+upcoming.length+')</a></nav>':'';
 const accounts=events.filter(e=>e.eligible&&e.sale!==null);
 const total=(field:'sale'|'balance')=>money.format(accounts.reduce((sum,e)=>sum+Math.round(Math.max(0,e[field]??0)*100),0)/100);
 const totals=contact&&accounts.length?'<dl class="summary"><div><dt>Venta total</dt><dd>'+total('sale')+'</dd></div><div><dt>Saldo total por cobrar</dt><dd>'+total('balance')+'</dd></div></dl>':'';
 const cards=events.map(e=>{
  const payments=['CRM','Conciliación'].map(source=>{
   const group=ledgers.get(e.id+source)??[];
   return group.length?'<h3>Abonos '+(source==='CRM'?'del CRM':'de conciliación')+'</h3><ul>'+group.map(p=>{
    const links=(attachments.get(p.id+p.ledger)??[]).map((f,i)=>'<a href="'+path+'/comprobante/'+encodeURIComponent(f.id)+'">Comprobante '+(i+1)+'</a>').join('');
    return '<li><time>'+date(p.date)+'</time><span>'+links+'<strong>'+money.format(p.amount)+'</strong></span></li>';
   }).join('')+'</ul>':'';
  }).join('');
  const terms=e.paid===null?'':'<dl><div><dt>Precio de venta</dt><dd>'+(e.sale===null?'Por definir':money.format(e.sale))+'</dd></div><div><dt>Abonos del CRM</dt><dd>'+money.format(e.paid)+'</dd></div><div><dt>' +((e.balance??0)<0?'Saldo a favor':'Saldo por cobrar')+'</dt><dd>'+(e.balance===null?'Por calcular':money.format(Math.abs(e.balance)))+'</dd></div></dl>';
  const title='<h2>'+esc(e.title)+'</h2>',meta='<p>'+date(e.date)+(e.city?' · '+esc(e.city):'')+'</p>';
  return '<article>'+(contact?'<details'+(events.length===1?' open':'')+'><summary>'+title+'</summary>':'')+meta+terms+(payments||'<p>Sin abonos registrados.</p>')+(contact?'</details>':'')+'</article>';
 }).join('');
 return '<!doctype html><html lang="es-CO"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(record.name)+' · JAC Music</title><style>'+css+'</style><header>JAC Music</header><main><small>Ficha '+(contact?'de empresario':'de evento')+' · Solo lectura</small><h1>'+esc(record.name)+'</h1>'+nav+totals+(cards||'<article>Sin eventos en esta vista.</article>')+'<small>Valores en COP · Enlace válido hasta el '+esc(expiry.format(new Date(expires)))+' (hora de Colombia)</small></main></html>';
}
