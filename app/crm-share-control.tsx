'use client';

import {useEffect, useId, useRef, useState} from 'react';
import {Check, ChevronDown, Copy, ExternalLink, Link2, Paperclip, Share, X} from 'lucide-react';
import {Dialog, DialogContent, DialogTitle} from '@/components/ui/dialog';
import {crmMoney} from '@/lib/crm-show';
import type {RecordKind} from '@/lib/crm-shared-record';

type LinkInfo = {id:string; url:string; expiresAt:string; receipts:number; published?:boolean; days?:number; files?:string[]};
type FileInfo = {id:string; name:string; event:string; date:string; amount:number; preview:string};
type Settings = {links:LinkInfo[]; files:FileInfo[]; address?:string};
type Scope = {kind:RecordKind; id:string};

async function shareRequest<T>({kind, id}:Scope, body?:Record<string,unknown>):Promise<T> {
  const path = '/api/crm/compartir';
  const response = await fetch(body ? path : path + '?' + new URLSearchParams({kind,id}), {
    credentials:'same-origin', cache:'no-store', method:body ? 'POST' : 'GET',
    ...(body ? {headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,id,...body})} : {})
  });
  const result = await response.json() as T & {error?:string};
  if (!response.ok) throw Error(result.error || 'No se pudo consultar el enlace.');
  return result;
}

const localDate = new Intl.DateTimeFormat('es-CO',{day:'numeric', month:'short', year:'numeric', timeZone:'America/Bogota'});
const receiptCount = (n:number) => n === 0 ? 'Sin comprobantes' : n === 1 ? '1 comprobante' : n + ' comprobantes';

function ShareForm({kind,id}:Scope) {
  const [data,setData] = useState<Settings|null>(null);
  const [attempt,setAttempt] = useState(0);
  const [days,setDays] = useState(7);
  const [excluded,setExcluded] = useState(new Set<string>());
  const [filesOpen,setFilesOpen] = useState(false);
  const [linksOpen,setLinksOpen] = useState(false);
  const [created,setCreated] = useState<LinkInfo|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [status,setStatus] = useState('');
  const [manualURL,setManualURL] = useState('');
  const requestID = useRef('');
  const copyButton = useRef<HTMLButtonElement>(null);
  const fieldID = useId();
  const files = data?.files ?? [];
  const included = files.filter(file => !excluded.has(file.id));

  useEffect(() => {
    let current = true;
    setError('');
    shareRequest<Settings>({kind,id}).then(settings => {
      if (!current) return;
      setData(settings);
      const publication=settings.links.find(l=>l.published);
      setCreated(publication??null);
      if (publication) {
        const saved=new Set(publication.files);
        setExcluded(new Set(settings.files.filter(f=>!saved.has(f.id)).map(f=>f.id)));
        setDays(publication.days??7);
      }
    }).catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  },[kind,id,attempt]);
  useEffect(() => { if (created) copyButton.current?.focus(); },[created]);

  async function copy(link:LinkInfo) {
    const url = new URL(link.url,window.location.origin).href;
    setManualURL('');
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Enlace copiado.');
    } catch {
      setManualURL(url);
      setStatus('Selecciona y copia el enlace.');
    }
  }

  async function change(revoke?:string) {
    if (busy || !data) return;
    setBusy(true); setError(''); setStatus(''); setManualURL('');
    try {
      if (revoke) {
        await shareRequest({kind,id},{action:'revoke',linkId:revoke});
        setData({...data,links:data.links.filter(link=>link.id!==revoke)});
        if (created?.id===revoke) {setCreated(null);setExcluded(new Set());setDays(7);}
        setStatus('Enlace revocado.');
      } else {
        requestID.current ||= crypto.randomUUID();
        const {link} = await shareRequest<{link:LinkInfo}>({kind,id},{
          action:'create',linkId:requestID.current,days,files:included.map(f=>f.id),
          ...(data.address?{replaces:data.links.find(l=>l.published)?.id??''}:{})
        });
        requestID.current = '';
        setData({...data,links:[link,...data.links.filter(l=>l.id!==link.id && !l.published)]});
        setLinksOpen(false); setCreated(link);
        if(data.address) await copy(link);
      }
    } catch(e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el enlace.');
    } finally { setBusy(false); }
  }

  function toggleFile(id:string) {
    requestID.current='';
    setExcluded(previous=>{
      const next=new Set(previous);
      if(next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return <div className="crm-share-form">
    {!data && !error && <p className="crm-share-notice" role="status">Cargando opciones…</p>}
    {error && <div className="crm-share-error" role="alert">{error} {!data && <button type="button" onClick={()=>setAttempt(n=>n+1)}>Reintentar</button>}</div>}
    {data && <>
      {data.address && <p className="crm-share-address">{window.location.host}{data.address}</p>}
      {created ? <div className="crm-share-result">
        <span className="crm-share-success-icon"><Check size={19} aria-hidden="true"/></span>
        <div><h3>Enlace listo</h3><p>Vence el {localDate.format(new Date(created.expiresAt))} · {receiptCount(created.receipts)}</p></div>
      </div> : <>
        <fieldset className="crm-share-period" disabled={busy}>
          <legend>Vencimiento</legend>
          <div>{[7,30,90].map(value=><label key={value}>
            <input type="radio" name={fieldID+'-days'} value={value} checked={days===value}
              onChange={()=>{setDays(value);requestID.current='';}}/>
            <span>{value} días</span>
          </label>)}</div>
        </fieldset>
        {files.length > 0 ? <section className="crm-share-attachments">
          <button type="button" className="crm-share-disclosure" aria-expanded={filesOpen} aria-controls={fieldID+'-files'} onClick={()=>setFilesOpen(open=>!open)}>
            <Paperclip size={18} aria-hidden="true"/><span>Comprobantes</span><small>{included.length} de {files.length}</small><ChevronDown size={16} aria-hidden="true"/>
          </button>
          <div id={fieldID+'-files'} hidden={!filesOpen}>
            {filesOpen && <>
              <button type="button" className="crm-share-text-action" disabled={busy} onClick={()=>{
                requestID.current='';setExcluded(included.length===files.length ? new Set(files.map(f=>f.id)) : new Set());
              }}>{included.length===files.length ? 'Desmarcar todos' : 'Seleccionar todos'}</button>
              <ul className="crm-share-file-list">{files.map(file=><li key={file.id}>
                <label><input type="checkbox" checked={!excluded.has(file.id)} disabled={busy} onChange={()=>toggleFile(file.id)}/>
                  <span><strong>{file.name}</strong><small>{kind==='empresario' && file.event ? file.event+' · ' : ''}{file.date} · {crmMoney(file.amount)}</small></span>
                </label>
                <a href={file.preview} target="_blank" rel="noopener noreferrer" aria-label={'Revisar '+file.name} title={'Revisar '+file.name}><ExternalLink size={16} aria-hidden="true"/></a>
              </li>)}</ul>
            </>}
          </div>
        </section> : <p className="crm-share-empty"><Paperclip size={16} aria-hidden="true"/>Sin comprobantes</p>}
      </>}
      <div className="crm-share-primary-row">
        {created ? <button ref={copyButton} type="button" className="crm-share-primary" onClick={()=>void copy(created)}><Copy size={17} aria-hidden="true"/>Copiar enlace</button>
          : <button type="button" className="crm-share-primary" disabled={busy} onClick={()=>void change()}><Link2 size={17} aria-hidden="true"/>{busy?'Guardando…':data.address?'Copiar enlace':'Crear enlace'}</button>}
        {created && <button type="button" className="crm-share-text-action" onClick={()=>{setCreated(null);setStatus('');setManualURL('');}}>{data.address?'Cambiar vencimiento o archivos':'Crear otro enlace'}</button>}
      </div>
      {data.links.length > 0 && <section className="crm-share-history">
        <button type="button" className="crm-share-disclosure" aria-expanded={linksOpen} aria-controls={fieldID+'-links'} onClick={()=>setLinksOpen(open=>!open)}>
          <Link2 size={16} aria-hidden="true"/><span>Enlaces activos</span><small>{data.links.length}</small><ChevronDown size={16} aria-hidden="true"/>
        </button>
        <div id={fieldID+'-links'} hidden={!linksOpen}>{linksOpen && <ul>{data.links.map(link=><li key={link.id}>
          <span>Vence el {localDate.format(new Date(link.expiresAt))}<small>{receiptCount(link.receipts)}</small></span>
          {(!data.address||link.published) && <button type="button" className="crm-share-text-action" onClick={()=>void copy(link)}>Copiar</button>}
          <button type="button" className="crm-share-text-action" disabled={busy} onClick={()=>void change(link.id)}>Revocar</button>
        </li>)}</ul>}</div>
      </section>}
    </>}
    {status && <p className="crm-share-notice" role="status">{status}</p>}
    {manualURL && <label className="crm-share-manual">Enlace para compartir<input readOnly value={manualURL} onFocus={e=>e.target.select()}/></label>}
  </div>;
}

export function ShareRecord({kind,id,name}:{name?:string}&Scope) {
  const [open,setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleID = useId();
  return <>
    <button ref={trigger} type="button" className="crm-share-trigger" aria-label="Compartir ficha" title="Compartir ficha"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open?titleID:undefined} onClick={()=>setOpen(true)}>
      <Share size={19} strokeWidth={1.8} aria-hidden="true"/>
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      {open && <DialogContent id={titleID} className="crm-share-dialog" showCloseButton={false} aria-describedby={undefined}
        onCloseAutoFocus={e=>{e.preventDefault();trigger.current?.focus();}}>
        <header className="crm-share-heading">
          <div><DialogTitle>Compartir ficha</DialogTitle>{name && <p>{name}</p>}</div>
          <button type="button" className="crm-share-dismiss" aria-label="Cerrar opciones de compartir" title="Cerrar" onClick={()=>setOpen(false)}><X size={18} aria-hidden="true"/></button>
        </header>
        <ShareForm key={kind+id} kind={kind} id={id}/>
      </DialogContent>}
    </Dialog>
  </>;
}
