// This adapter keeps the existing CRM and its other deployed sections in place
// until that client is rebuilt with the integrated history control.
import {useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {CrmHistory} from '../../../app/crm-shows';
import {crmSearchKey,crmMoney,type CrmShow} from '../../../lib/crm-show';

type Payment={id:string;amount:number;paymentDate:string;status:string;note:string;files:{id:string;filename:string}[]};
function HistoricalAccount({show,close}:{show:CrmShow;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [account,setAccount]=useState<{show:CrmShow;payments:Payment[]}|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const controller=new AbortController();
    async function read(){
      try{
        const response=await fetch('/api/crm?id='+encodeURIComponent(show.id),{cache:'no-store',signal:controller.signal});
        const data=await response.json() as {show:CrmShow;payments:Payment[];error?:string};
        if(!response.ok)throw Error(data.error||'No pudimos abrir la cuenta del show.');
        if(!controller.signal.aborted)setAccount(data);
      }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'No pudimos abrir la cuenta del show.');}
    }
    void read();
    return ()=>{controller.abort();el.close();};
  },[show.id]);
  return <dialog ref={dialog} aria-labelledby="jac-history-show" onCancel={close} style={{margin:'auto',padding:'1.5rem',width:'min(44rem,94vw)',maxHeight:'85dvh',border:'1px solid var(--jac-line)',borderRadius:14,color:'var(--jac-ink)',background:'white'}}>
    <div className="crm-payment-heading"><h2 id="jac-history-show">{show.title}</h2><button className="btn" type="button" onClick={close} autoFocus>Cerrar</button></div>
    <p className="muted">{show.showDate} · {show.municipality}{show.entrepreneur?' · '+show.entrepreneur:''}</p>
    {error?<p role="alert">{error}</p>:!account?<p role="status">Cargando la cuenta del show…</p>:<>
      <div className="crm-account-totals">
        <div><small>Valor de venta</small><strong>{account.show.sale===null?'Pendiente de precio':crmMoney(account.show.sale)}</strong></div>
        <div><small>Abonos registrados</small><strong>{crmMoney(account.show.paid)}</strong></div>
        <div><small>{(account.show.balance??0)<0?'Saldo a favor':'Saldo pendiente'}</small><strong>{account.show.balance===null?'—':crmMoney(Math.abs(account.show.balance))}</strong></div>
      </div>
      <a className="crm-siigo-link" href={'/crm/siigo?show='+encodeURIComponent(show.id)} target="_blank" rel="noopener">Facturas y recibos de Siigo</a>
      <h3 className="crm-payment-heading">Abonos del show</h3>
      {!account.payments.length&&<p>No hay abonos registrados.</p>}
      {account.payments.map(p=><article className="crm-payment" key={p.id}>
        <strong>{crmMoney(p.amount)}</strong> · {p.paymentDate}{p.status==='voided'?' · Anulado':''}
        {p.note&&<p>{p.note}</p>}
        {p.files.map(f=><a className="crm-receipt" key={f.id} href={'/api/crm/file?id='+encodeURIComponent(p.id)+'&file='+encodeURIComponent(f.id)} target="_blank" rel="noreferrer">{f.filename}</a>)}
      </article>)}
    </>}
  </dialog>;
}

function HistoryControl({filters,slot}:{filters:HTMLElement;slot:HTMLElement}) {
  const [enabled,setEnabled]=useState(false);
  const [query,setQuery]=useState('');
  const [ignored,setIgnored]=useState(false);
  const [noMatches,setNoMatches]=useState(false);
  const [selected,setSelected]=useState<CrmShow|null>(null);
  const clearSelection=useCallback(()=>setSelected(null),[]);
  const panel=filters.parentElement!;
  useEffect(()=>{
    const original=filters.querySelector<HTMLInputElement>('input[placeholder]')!;
    const check=filters.querySelector<HTMLInputElement>('label input[type=checkbox]')!;
    // Filtering displayed rows instead of the accounting feed also keeps the
    // legacy KPI cards accurate while a search is active.
    const input=original.cloneNode(false) as HTMLInputElement;
    input.removeAttribute('id');input.maxLength=200;
    const previousDisplay=original.style.display;
    original.style.display='none';
    filters.insertBefore(input,original);
    function update() {
      const term=crmSearchKey(input.value);
      const rows=panel.querySelectorAll<HTMLElement>(':scope > .crm-show-list > .crm-show-row');
      let matches=0;
      for(const row of rows) {
        const title=row.querySelector('.crm-show-title');
        const value=[title?.querySelector('strong')?.textContent,title?.querySelector('small')?.textContent].join(' ');
        const visible=crmSearchKey(value).includes(term);
        row.style.display=visible?'':'none';
        if(visible)matches++;
      }
      setNoMatches(rows.length>0&&matches===0);
      setQuery(input.value);
      setIgnored(check.checked);
    }
    input.addEventListener('input',update);
    check.addEventListener('change',update);
    const observer=new MutationObserver(changes=>{if(changes.some(c=>!slot.contains(c.target)))update();});
    observer.observe(panel,{subtree:true,childList:true,characterData:true});
    update();
    return ()=>{observer.disconnect();input.removeEventListener('input',update);check.removeEventListener('change',update);input.remove();original.style.display=previousDisplay;
      for(const row of panel.querySelectorAll<HTMLElement>(':scope > .crm-show-list > .crm-show-row'))row.style.display='';};
  },[filters,panel,slot]);
  return <>
    <label><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);setSelected(null);}}/>Mostrar eventos anteriores</label>
    {createPortal(<>
      {enabled&&<><CrmHistory query={query} ignored={ignored} key={JSON.stringify([query,ignored])} onOpen={setSelected} onAccessLost={clearSelection}/><h3 className="panel-note">Próximos eventos</h3></>}
      {noMatches&&<p className="panel-note">No hay próximos eventos con estos filtros.</p>}
      {enabled&&selected&&<HistoricalAccount show={selected} close={()=>setSelected(null)} key={selected.id}/>}
    </>,slot)}
  </>;
}

let current:{filters:HTMLElement;dispose:()=>void}|undefined;
function attach(){
  const filters=document.querySelector<HTMLElement>('.crm .crm-filters');
  if(current?.filters===filters)return;
  current?.dispose();current=undefined;
  if(!filters?.querySelector('input[placeholder]')||!filters.querySelector('label input[type=checkbox]')||filters.querySelector('[data-jac-history]'))return;
  const holder=document.createElement('span'),slot=document.createElement('div');
  // Insert after the native controls so their indices remain stable in React.
  holder.dataset.jacHistory='legacy';filters.appendChild(holder);filters.parentElement!.insertBefore(slot,filters.nextSibling);
  const root=createRoot(holder);
  root.render(<HistoryControl filters={filters} slot={slot}/>);
  current={filters,dispose(){root.unmount();holder.remove();slot.remove();}};
}
let scheduled=false;
new MutationObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;attach();});}}).observe(document.body,{subtree:true,childList:true});
attach();
