// Bridge the already published gallery to the same dialog used by MediaPanel in new builds.
(()=>{
 const selector='details[open]>.media-photo-menu, .media-preview-footer .media-photo-actions';
 const allowed=()=>!!document.querySelector('.media-toolbar .media-options')&&document.querySelector('.media-sync')?.textContent.includes('R2');
 function original(menu){
  const a=menu.querySelector('a[download]');
  if(!a)return null;
  const url=new URL(a.href,location.href);
  if(url.origin!==location.origin||url.pathname!=='/api/media/file')return null;
  const id=url.searchParams.get('id'),modifiedAt=url.searchParams.get('revision');
  return id&&modifiedAt?{id,modifiedAt,name:a.download}:null;
 }
 let scheduled=false;
 function sync(){
  scheduled=false;
  if(!allowed()){
   document.querySelectorAll('[data-jac-photo-share-bridge]').forEach(b=>b.remove());
   if(document.querySelector('.media-sharing-dialog'))window.dispatchEvent(new Event('jac-close-photo-share'));
   return;
  }
  for(const menu of document.querySelectorAll(selector)){
   if(menu.querySelector('[data-jac-photo-share-bridge], [data-jac-share-photo]')||!original(menu))continue;
   const button=document.createElement('button');
   button.type='button';button.dataset.jacPhotoShareBridge='';button.textContent='Compartir foto';
   const icon=document.querySelector('.media-share-folder svg')?.cloneNode(true);
   if(icon){icon.setAttribute('width','16');icon.setAttribute('height','16');button.prepend(icon);}
   button.onclick=async()=>{
    const photo=original(menu);
    if(!photo||!allowed())return;
    button.disabled=true;
    try{
     const {showPhotoShare}=await import('/assets/jac-foto-dialogo-v1.js');
     if(!allowed()||!menu.isConnected||original(menu)?.id!==photo.id)return;
     const details=menu.closest('details');
     const focus=details?.querySelector('summary')||document.activeElement;
     if(details)details.open=false;
     menu.closest('.media-preview')?.querySelector('[data-slot="dialog-close"]')?.click();
     showPhotoShare(photo,focus);
    }catch{
     const error=document.createElement('span');error.setAttribute('role','alert');
     error.textContent='No se pudo abrir el enlace. Vuelve a intentarlo.';menu.append(error);
    }finally{button.disabled=false;}
   };
   menu.prepend(button);
  }
 }
 function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(sync);}}
 new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});
 document.addEventListener('toggle',schedule,true);schedule();
})();
