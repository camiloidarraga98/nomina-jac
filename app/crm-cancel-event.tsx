'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {Ellipsis} from 'lucide-react';
import type {CrmShow} from '@/lib/crm-show';
import type {CrmRequest} from './crm-workspace';

type Props = {
  show: CrmShow;
  api: CrmRequest;
  refresh: () => Promise<void>;
  busy: boolean;
  setBusy: (value:boolean) => void;
};

export function CancelEvent({show,api,refresh,busy,setBusy}:Props) {
  const [open,setOpen]=useState(false);
  const [error,setError]=useState('');
  const group=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const item=useRef<HTMLButtonElement>(null);
  const menuId=useId();
  const available=show.status==='active'&&!['deleted','deleting'].includes(show.sourceState);

  useEffect(()=>{
    if(!open || !available)return;
    item.current?.focus();
    function outside(event:PointerEvent) {
      if(event.target instanceof Node&&!group.current?.contains(event.target))setOpen(false);
    }
    // Escape closes the menu before the containing event dialog handles it.
    function escape(event:KeyboardEvent) {
      if(event.key!=='Escape')return;
      event.preventDefault();event.stopPropagation();
      setOpen(false);trigger.current?.focus();
    }
    document.addEventListener('pointerdown',outside,true);
    window.addEventListener('keydown',escape,true);
    return ()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape,true);};
  },[open,available]);

  if (!available) return null;
  async function cancel() {
    if (busy) return;
    if (!window.confirm(`¿Cancelar «${show.title}» del ${show.showDate}? Saldrá de los eventos activos de JAC. Podrás consultar sus abonos y comprobantes en la ficha.`)) {
      setOpen(false);trigger.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/api/crm',{action:'cancelShow',record:{id:show.id,version:show.version}});
      setOpen(false);
      group.current?.closest<HTMLElement>('.crm-event-heading')?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos confirmar la cancelación.');
      setOpen(true);
    } finally {
      await refresh().finally(()=>setBusy(false));
    }
  }
  return <div className="crm-event-options" ref={group}
    onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
    <button type="button" ref={trigger} className="crm-share-trigger" aria-label="Más opciones del evento" title="Más opciones del evento"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open?menuId:undefined} disabled={busy}
      onClick={()=>setOpen(v=>!v)} onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);item.current?.focus();}}}>
      <Ellipsis size={20} aria-hidden="true"/>
    </button>
    {open&&<div className="crm-event-options-panel">
      <div role="menu" aria-label="Opciones del evento" id={menuId}>
        <button type="button" ref={item} role="menuitem" tabIndex={-1} disabled={busy} onClick={()=>void cancel()}
          onKeyDown={e=>{
            if(e.key==='Tab'){setOpen(false);trigger.current?.focus();}
            if(['ArrowDown','ArrowUp','Home','End'].includes(e.key))e.preventDefault();
          }}>
          Cancelar evento
        </button>
      </div>
      {error&&<p className="message error" role="alert">{error}</p>}
    </div>}
  </div>;
}
