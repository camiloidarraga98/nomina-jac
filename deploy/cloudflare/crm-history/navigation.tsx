// This adapter keeps the existing CRM and its other deployed sections in place
// until that client is rebuilt with the integrated history control.
import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal} from 'react-dom';
import {CrmHistory} from '../../../app/crm-shows';
import {crmSearchKey,type CrmShow} from '../../../lib/crm-show';

function openHistoricalAccount(show:CrmShow) {
  location.assign('/crm?'+new URLSearchParams({evento:show.id}));
}

function HistoryControl({filters,slot}:{filters:HTMLElement;slot:HTMLElement}) {
  const [enabled,setEnabled]=useState(false);
  const [query,setQuery]=useState('');
  const [ignored,setIgnored]=useState(false);
  const [noMatches,setNoMatches]=useState(false);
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
    <label><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Mostrar eventos anteriores</label>
    {createPortal(<>
      {enabled&&<><CrmHistory query={query} ignored={ignored} key={JSON.stringify([query,ignored])} onOpen={openHistoricalAccount}/><h3 className="panel-note">Próximos eventos</h3></>}
      {noMatches&&<p className="panel-note">No hay próximos eventos con estos filtros.</p>}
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
