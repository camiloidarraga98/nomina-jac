// The active gallery and full repository builds use the same sharing dialog.
import {useEffect,useState} from 'react';
import {hydrateRoot} from 'react-dom/client';
import MediaSharing from '../../../app/media-folder-sharing';

type Photo={id:string;name:string;modifiedAt:string};
function PhotoDialog({photo,close}:{photo:Photo;close:()=>void}){
 const [mounted,setMounted]=useState(false);
 useEffect(()=>setMounted(true),[]);
 return mounted?<MediaSharing folder={{...photo,kind:'image'}} onClose={close}/>:null;
}

export function showPhotoShare(photo:Photo,returnFocus:HTMLElement|null){
 window.dispatchEvent(new Event('jac-close-photo-share'));
 const host=document.createElement('div');
 document.body.appendChild(host);
 function close(){
  window.removeEventListener('jac-close-photo-share',close);
  root.unmount();host.remove();
  if(returnFocus?.isConnected)returnFocus.focus();
 }
 const root=hydrateRoot(host,<PhotoDialog photo={photo} close={close}/>);
 window.addEventListener('jac-close-photo-share',close,{once:true});
}
