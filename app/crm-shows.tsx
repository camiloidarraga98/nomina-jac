'use client';
import {useEffect,useState} from 'react';
import {CalendarDays, CheckCircle2} from 'lucide-react';
import {crmMoney,type CrmShow} from '@/lib/crm-show';

export function CrmShowRow({show,onOpen}:{show:CrmShow;onOpen:(show:CrmShow)=>void}) {
  return <button type="button" className="crm-show-row" onClick={()=>onOpen(show)}>
    <div className="crm-date"><CalendarDays size={18}/><span>{show.showDate}</span></div>
    <div className="crm-show-title">
      <strong>{show.title}</strong>
      <small>{show.municipality}{show.entrepreneur?' · '+show.entrepreneur:''}</small>
      {show.sourceState==='deleting'&&<span className="badge">Eliminación pendiente · abre para reintentar</span>}
      {show.sourceState==='missing'&&<span className="badge">Revisar: ya no aparece en Calendar</span>}
      {show.status==='ignored'&&<span className="badge">Ignorado</span>}
      {show.status==='cancelled'&&<span className="badge">Cancelado</span>}
    </div>
    <div><small>Venta</small><strong>{show.sale===null?'Pendiente de precio':crmMoney(show.sale)}</strong></div>
    <div><small>Abonos</small><strong>{crmMoney(show.paid)}</strong></div>
    <div className="crm-balance">
      <small>{show.status==='cancelled'?'Saldo histórico':(show.balance??0)<0?'Saldo a favor':'Pendiente'}</small>
      <strong>{show.balance===null?'—':crmMoney(Math.abs(show.balance))}</strong>
      {show.balance===0&&show.sale!==null&&<CheckCircle2 size={15}/>}
    </div>
  </button>;
}

type HistoryPage = {shows:CrmShow[]; next:string|null};

export function CrmHistory({query,ignored,onOpen,revision,onAccessLost,forPayment=false}:{query:string;ignored:boolean;onOpen:(s:CrmShow)=>void;revision?:number;onAccessLost?:()=>void;forPayment?:boolean}) {
  const [cursors,setCursors]=useState(['']);
  const cursor=cursors[cursors.length-1];
  const [page,setPage]=useState<HistoryPage|null>(null);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let controller:AbortController|undefined;
    const read=async()=>{
      controller?.abort();
      const signal=(controller=new AbortController()).signal;
      const params=new URLSearchParams({q:query.trim(),ignored:ignored?'1':'0'});
      if(forPayment)params.set('payable','1');
      if(cursor)params.set('cursor',cursor);
      try {
        const response=await fetch('/api/crm/history?'+params,{cache:'no-store',signal});
        const result=await response.json() as HistoryPage&{error?:string};
        if(!signal.aborted&&(response.status===401||response.status===403))onAccessLost?.();
        if(!response.ok)throw new Error(result.error||'No pudimos consultar los eventos anteriores.');
        if(!signal.aborted){setPage(result);setError('');}
      } catch(e) {
        if(!signal.aborted){setPage(null);setError(e instanceof Error?e.message:'No pudimos consultar los eventos anteriores.');}
      }
    };
    const visible=()=>{if(document.visibilityState==='visible')void read();};
    setPage(null);
    setError('');
    const start=setTimeout(()=>void read(),150);
    const refresh=setInterval(visible,30000);
    window.addEventListener('focus',visible);
    return ()=>{clearTimeout(start);clearInterval(refresh);controller?.abort();window.removeEventListener('focus',visible);};
  },[cursor,query,ignored,attempt,revision,onAccessLost,forPayment]);
  return <section aria-label="Eventos anteriores">
    {!forPayment&&<h3 className="panel-note">Eventos anteriores</h3>}
    {error?<p className="panel-note" role="alert">{error} <button className="btn" type="button" onClick={()=>setAttempt(n=>n+1)}>Reintentar</button></p>
      :!page?<p className="panel-note" role="status">Cargando eventos anteriores…</p>
      :!page.shows.length?<p className="panel-note">No hay eventos anteriores con estos filtros.</p>
      :forPayment?<label className="field">Evento anterior<select className="crm-show-select" aria-label="Evento anterior del abono" value="" onChange={e=>{
        const selected=page.shows.find(s=>s.id===e.target.value);
        if(selected)onOpen(selected);
      }}><option value="">Selecciona el evento</option>{page.shows.map(s=><option key={s.id} value={s.id}>{s.showDate} · {s.title}{s.entrepreneur?' · '+s.entrepreneur:''}</option>)}</select></label>
      :<div className="crm-show-list">{page.shows.map(s=><CrmShowRow key={s.id} show={s} onOpen={onOpen}/>)}</div>}
    {(cursors.length>1||page?.next)&&<nav className="crm-sheet-actions" aria-label="Páginas de eventos anteriores">
      <button type="button" className="btn" disabled={cursors.length===1} onClick={()=>setCursors(c=>c.slice(0,-1))}>Página anterior</button>
      <span aria-live="polite">Página {cursors.length}</span>
      <button type="button" className="btn" disabled={!page?.next} onClick={()=>{if(page?.next)setCursors(c=>[...c,page.next!]);}}>Ver más antiguos</button>
    </nav>}
  </section>;
}

export function CrmPaymentShowPicker({upcoming,selected,onChange,disabled}:{upcoming:CrmShow[];selected:CrmShow|null;onChange:(s:CrmShow|null)=>void;disabled:boolean}) {
  const [historical,setHistorical]=useState(false);
  const [query,setQuery]=useState('');
  return <fieldset className="editor" disabled={disabled} style={{minWidth:0,border:0,margin:0,padding:0}}>
    <label><input type="checkbox" checked={historical} onChange={e=>{setHistorical(e.target.checked);onChange(null);}}/> Buscar en eventos anteriores</label>
    {historical
      ? selected?<button type="button" className="btn" onClick={()=>onChange(null)}>Cambiar evento anterior</button>:<>
        <label className="field">Buscar evento anterior<input type="search" maxLength={200} placeholder="Show, municipio o empresario" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <CrmHistory key={query} query={query} ignored={false} forPayment onOpen={onChange}/>
      </>
      :<label className="field">Show<select className="crm-show-select" aria-label="Show del abono" value={selected?.id??''} required onChange={e=>onChange(upcoming.find(s=>s.id===e.target.value)??null)}>
        <option value="">Selecciona un show</option>{upcoming.map(s=><option key={s.id} value={s.id} disabled={s.sale===null}>{s.showDate} · {s.title}{s.sale===null?' · Falta registrar precio':''}</option>)}
      </select></label>}
  </fieldset>;
}
