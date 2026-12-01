'use client';
import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from '@/components/ui/dialog';

type Link={id:string;url:string;createdAt:string;expiresAt:string};
type Target={id:string;name:string;kind?:string;modifiedAt?:string};
class ShareRequestError extends Error {
 constructor(message:string,readonly status:number){super(message);}
}

export default function MediaSharing({folder:target,onClose}:{folder:Target|null;onClose:()=>void}){
 const photo=target?.kind==='image', endpoint=photo?'/api/media/photo-shares':'/api/media/shares';
 const [links,setLinks]=useState<Link[]>([]),[days,setDays]=useState(30),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const attempt=useRef<{id:string;days:number}|null>(null),generation=useRef(0);

 async function request(body?:Record<string,unknown>,signal?:AbortSignal){
  const subject:Record<string,string>=photo?{photoId:target!.id,revision:target!.modifiedAt!}:{folderId:target!.id};
  const query=photo?subject:{folder:target!.id};
  const response=await fetch(endpoint+(body?'':'?'+new URLSearchParams(query)),{
   method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,
   body:body?JSON.stringify({...subject,...body}):undefined,credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer',signal
  });
  const data=await response.json() as {error?:string;links:Link[];link:Link};
  if(!response.ok)throw new ShareRequestError(data.error||'No pudimos preparar el enlace.',response.status);
  return data;
 }
 useEffect(()=>{
  generation.current++;setBusy(false);setLinks([]);setError('');setNotice('');attempt.current=null;
  if(!target){setLoading(false);return;}
  const controller=new AbortController();setLoading(true);
  void request(undefined,controller.signal).then(data=>{if(!controller.signal.aborted)setLinks(data.links);})
   .catch(e=>{if(!controller.signal.aborted)setError(e.message);})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>{controller.abort();generation.current++;};
 },[target?.id,target?.modifiedAt,photo]);
 async function create(){
  if(!target||loading||busy)return;
  setBusy(true);setError('');setNotice('');
  const current=generation.current;
  attempt.current??={id:crypto.randomUUID(),days};
  try{
   const {link}=await request({action:'create',...attempt.current});
   if(current!==generation.current)return;
   setLinks(previous=>[link,...previous.filter(item=>item.id!==link.id)]);
   attempt.current=null;setNotice('Enlace listo para compartir.');
  }catch(e){
   if(current!==generation.current)return;
   if(e instanceof ShareRequestError&&[409,410].includes(e.status))attempt.current=null;
   setError((e as Error).message);
  }finally{if(current===generation.current)setBusy(false);}
 }
 async function revoke(link:Link){
  if(!target||busy||!window.confirm('¿Revocar este enlace? Las personas que lo recibieron perderán el acceso por ese enlace.'))return;
  const current=generation.current;setBusy(true);setError('');setNotice('');
  try{
   await request({action:'revoke',id:link.id});
   if(current===generation.current){setLinks(previous=>previous.filter(item=>item.id!==link.id));setNotice('Enlace revocado.');}
  }catch(e){if(current===generation.current)setError((e as Error).message);}
  finally{if(current===generation.current)setBusy(false);}
 }
 async function copy(input:HTMLInputElement){
  try{await navigator.clipboard.writeText(input.value);setError('');setNotice('Enlace copiado.');}
  catch{input.focus();input.select();setNotice('El enlace está seleccionado. Puedes copiarlo manualmente.');}
 }
 return <Dialog open={!!target} onOpenChange={open=>{if(!open&&!busy)onClose();}}>
  <DialogContent className="media-sharing-dialog" overlayClassName="media-sharing-backdrop">
   <DialogTitle>Compartir {target?.name}</DialogTitle>
   <DialogDescription>{photo?'Cualquier persona con el enlace podrá descargar el original de esta foto. Puedes revocarlo aquí.':'Cualquier persona con el enlace podrá ver y descargar esta carpeta y sus subcarpetas sin una cuenta de JAC. Puedes revocarlo aquí.'}</DialogDescription>
   <div className="media-sharing-controls">
    <label>Vencimiento <select value={days} disabled={busy||!!attempt.current} onChange={event=>setDays(Number(event.target.value))}>{[7,30,90].map(value=><option key={value} value={value}>{value} días</option>)}</select></label>
    <button className="media-sharing-create" disabled={loading||busy} onClick={()=>void create()}>{busy?'Preparando…':'Crear enlace'}</button>
   </div>
   {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
   {links.map(link=><div className="media-sharing-link" key={link.id}>
    <p>Vence {new Date(link.expiresAt).toLocaleDateString('es-CO')}</p>
    <input aria-label="Enlace para compartir" readOnly onFocus={event=>event.currentTarget.select()} value={new URL(link.url,location.origin).href}/>
    <div className="media-sharing-actions">
     <button disabled={busy} onClick={event=>{const input=event.currentTarget.closest('.media-sharing-link')?.querySelector('input');if(input)void copy(input);}}>Copiar enlace</button>
     <button className="media-sharing-revoke" disabled={busy} onClick={()=>void revoke(link)}>Revocar enlace</button>
    </div>
   </div>)}
  </DialogContent>
 </Dialog>;
}
