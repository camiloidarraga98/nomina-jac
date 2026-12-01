'use client';
import {useEffect,useId,useRef,useState} from 'react';
import type {RecordKind} from '@/lib/crm-shared-record';
import {crmMoney} from '@/lib/crm-show';

type LinkInfo={id:string;url:string;expiresAt:string;receipts:number};
type FileInfo={id:string;name:string;event:string;date:string;amount:number;preview:string};
type Props={kind:RecordKind;id:string};
async function shareRequest<T>({kind,id}:Props,body?:Record<string,unknown>):Promise<T>{
 const url='/api/crm/compartir',q=new URLSearchParams({kind,id});
 const res=await fetch(body?url:url+'?'+q,{credentials:'same-origin',cache:'no-store',method:body?'POST':'GET',
  ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,id,...body})}:{})});
 const result=await res.json() as T & {error?:string};if(!res.ok)throw Error(result.error||'No se pudo consultar el enlace.');return result;
}
function expiry(date:string){return new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Bogota'}).format(new Date(date));}
function ShareForm(props:Props){
 const [data,setData]=useState<{links:LinkInfo[];files:FileInfo[]}|null>(null),[retry,setRetry]=useState(0);
 const [days,setDays]=useState(7),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[manual,setManual]=useState('');
 const requestID=useRef(''),scope=useId(),{kind,id}=props;
 useEffect(()=>{let current=true;setError('');shareRequest<{links:LinkInfo[];files:FileInfo[]}>({kind,id}).then(d=>{if(current)setData(d);}).catch(e=>{if(current)setError(e.message);});return()=>{current=false;};},[kind,id,retry]);
 const copy=async(link:LinkInfo)=>{
  const value=new URL(link.url,window.location.origin).href;setManual('');
  try{await navigator.clipboard.writeText(value);setMessage('Enlace copiado.');}catch{setManual(value);setMessage('Selecciona y copia el enlace.');}
 };
 async function change(revoke?:string){
  if(busy||!data)return;setBusy(true);setError('');setManual('');setMessage('');
  try{
   if(revoke){await shareRequest(props,{action:'revoke',linkId:revoke});setData({...data,links:data.links.filter(l=>l.id!==revoke)});setMessage('Enlace revocado.');}
   else {
    requestID.current ||= crypto.randomUUID();
    const {link}=await shareRequest<{link:LinkInfo}>(props,{action:'create',linkId:requestID.current,days,files:selected});
    requestID.current='';setData({...data,links:[link,...data.links.filter(l=>l.id!==link.id)]});setMessage('Enlace creado. Ya puedes copiarlo.');
   }
  }catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.');}finally{setBusy(false);}
 }
 return <div className="crm-share-form"><p>Quien tenga el enlace podrá consultar {kind==='empresario'?'los eventos actuales y anteriores de este empresario y sus abonos':'este evento y sus abonos'}.</p>
 {error&&<p role="alert">{error} {!data&&<button type="button" onClick={()=>setRetry(retry+1)}>Reintentar</button>}</p>}
 {!data&&!error&&<p role="status">Cargando enlaces…</p>}
 {data&&<><label>Vencimiento <select value={days} disabled={busy} onChange={e=>{setDays(Number(e.target.value));requestID.current='';}}>{[7,30,90].map(d=><option key={d} value={d}>{d} días</option>)}</select></label>
 {data.files.length>0&&<details><summary>Elegir comprobantes ({selected.length})</summary><small>Selecciona solo archivos que puedas mostrar completos a este destinatario.</small>
 <div className="crm-share-files">{data.files.map(f=><div key={f.id}><label><input type="checkbox" checked={selected.includes(f.id)} disabled={busy} onChange={e=>{requestID.current='';setSelected(e.target.checked?[...selected,f.id]:selected.filter(k=>k!==f.id));}}/><span>{f.name}<small>{f.event} · {f.date} · {crmMoney(f.amount)}</small></span></label><a href={f.preview} target="_blank" rel="noopener noreferrer">Revisar archivo</a></div>)}</div></details>}
 <button type="button" disabled={busy} onClick={()=>void change()}>Crear enlace</button>
 {data.links.length>0&&<ul>{data.links.map(l=><li key={l.id}><span>Hasta el {expiry(l.expiresAt)}<small>{l.receipts===0?'Sin comprobantes':l.receipts+' comprobante'+(l.receipts===1?'':'s')}</small></span>
 <button type="button" onClick={()=>void copy(l)}>Copiar enlace</button><button type="button" disabled={busy} onClick={()=>void change(l.id)}>Revocar</button></li>)}</ul>}</>}
 {message&&<p role="status">{message}</p>}{manual&&<label htmlFor={scope}>Enlace para compartir<input id={scope} readOnly value={manual} onFocus={e=>e.target.select()}/></label>}</div>;
}
export function ShareRecord({kind,id}:Props){
 const [open,setOpen]=useState(false),label=useId();
 return <div className="crm-share"><button type="button" aria-expanded={open} aria-controls={label} className="contact-link" onClick={()=>setOpen(!open)}>Compartir ficha</button>
 <div id={label}>{open&&<ShareForm key={kind+id} kind={kind} id={id}/>}</div></div>;
}
