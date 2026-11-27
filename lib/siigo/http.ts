import {AccessError,checkOrigin,commonHeaders,formBody,manager,single} from '../assistants/access';
import {escapeHtml as e,go,signIn} from '../assistants/portal';
import {colombiaToday,isId,listDocuments,matchingDues,SiigoFailure,validDate,type Kind,type SiigoEnv} from './client';
import {attach,bankCandidates,getShow,links,refreshDocument,setBank,showChoices,unlink,type Link} from './store';
import {bankList,chooser,confirmUnlink,heading,nav,overview,page,route,searchForm,searchRows,url} from './view';
export {probeSiigo} from './client';
export {includeSiigoNavigation,siigoNavigationScript} from './navigation';

const bad=(message:string)=>new SiigoFailure(400,message);
function integer(input:string,initial:number,min:number,max:number) {
  if(input==='')return initial;
  if(!/^\d+$/.test(input)||Number(input)<min||Number(input)>max)throw bad('El número de página o la versión no es válida.');
  return Number(input);
}
function field(params:URLSearchParams,key:string,max=100){
  const s=single(params,key).trim();
  if(s.length>max)throw bad('El filtro es demasiado largo.');
  return s;
}
function dates(from:string,to:string){
  if(!validDate(from)||!validDate(to)||to<from)throw bad('Elige ambas fechas en orden cronológico.');
}
const nextDay=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const selected=(list:Link[],id:string,kind?:Kind)=>{
  const match=list.find(l=>l.id===id&&(!kind||l.kind===kind));
  if(!match)throw new SiigoFailure(404,'Este vínculo ya no está en el evento.');
  return match;
};
async function receiptSearch(env:SiigoEnv,show:string,invoice:Link,list:Link[],p:URLSearchParams){
  const today=colombiaToday(),end=field(p,'hasta')||today;
  let day=field(p,'desde')||invoice.doc.date;
  if(day>end && !p.has('desde'))return '<p>La factura tiene fecha posterior al periodo consultado. Puedes buscar un recibo por número.</p>';
  dates(day,end);
  let number=integer(field(p,'pagina'),1,1,100000),more=true;
  const hits=[];
  for(let reads=0;reads<3&&more;reads++){
    const windowEnd=nextDay(day,30)<end?nextDay(day,30):end;
    const result=await listDocuments(env,'voucher',new URLSearchParams({date_start:day,date_end:windowEnd}),number);
    hits.push(...result.documents.filter(d=>matchingDues(invoice.doc,d).length));
    if(result.more)number++;
    else if(windowEnd<end){day=nextDay(windowEnd,1);number=1;}
    else more=false;
  }
  return `<h2>Recibos aplicados a ${e(invoice.doc.name)}</h2>`+
    (searchRows(show,'voucher',hits,list,invoice)||'<p>Sin coincidencias en las páginas revisadas.</p>')+
    (more?nav({show,vista:'aplicados',id:invoice.id,desde:day,hasta:end,pagina:String(number)},'Continuar búsqueda en Siigo',true):'<p class="muted">Terminó la consulta del periodo.</p>');
}
export async function siigoHttp(request:Request,env:SiigoEnv):Promise<Response|null>{
  const address=new URL(request.url);
  if(address.pathname!==route)return null;
  let showId='';
  try{
    if(!['GET','POST'].includes(request.method))return new Response(null,{status:405,headers:{...commonHeaders,Allow:'GET, POST'}});
    if(request.method==='POST')checkOrigin(request,true);
    const actor=await manager(env.DB,request);
    if(!actor)return signIn(address);
    const verifyActor=async()=>{
      const current=await manager(env.DB,request);
      if(!current||current.id!==actor.id||current.version!==actor.version)throw new SiigoFailure(403,'Tu acceso al CRM cambió. Vuelve a iniciar sesión.');
    };
    const p=request.method==='POST'?await formBody(request):address.searchParams;
    showId=field(p,'show');
    if(!showId && request.method==='GET'){
      const title=field(p,'q',200),date=field(p,'date'),exact=field(p,'exact')==='1'&&!!date&&!!title;
      if(date&&!validDate(date))throw bad('Selecciona una fecha válida.');
      const offset=integer(field(p,'offset'),0,0,1000000);
      const choices=await showChoices(env.DB,actor,title,date,offset,exact);
      await verifyActor();
      if(exact&&choices.length===1)return go(url({show:choices[0].id}));
      return page('Facturas y recibos de Siigo',chooser(choices,title,date,offset));
    }
    if(!isId(showId))throw bad('Selecciona un evento válido.');
    const show=await getShow(env.DB,showId,actor);if(!show)throw new SiigoFailure(404,'No se encontró el evento.');
    const readonly=['deleted','deleting'].includes(show.source_state);
    const list=await links(env.DB,showId,actor),view=field(p,'vista');
    if(request.method==='POST'){
      if(readonly)throw new SiigoFailure(409,'El evento está cerrado para cambios.');
      const action=single(p,'action');
      let saved='';
      if(action==='attach'){
        const kind=single(p,'kind');
        if(kind!=='invoice'&&kind!=='voucher')throw bad('Elige un tipo de documento válido.');
        const doc=single(p,'document').toLowerCase(),parent=single(p,'parent').toLowerCase();
        await attach(env,actor,showId,kind,doc,parent);
        if(kind==='invoice'){
          const bill=(await links(env.DB,showId,actor)).find(l=>l.kind==='invoice'&&l.document_id===doc);
          if(bill)return go(url({show:showId,vista:'aplicados',id:bill.id,saved:'linked'}));
        }
        saved='linked';
      }else{
        const link=selected(list,single(p,'id'));
        const revision=integer(single(p,'version'),0,1,Number.MAX_SAFE_INTEGER);
        if(revision!==link.version)throw new SiigoFailure(409,'Otra persona actualizó este vínculo. Revisa la ficha antes de guardar.');
        if(action==='unlink'){await unlink(env.DB,actor,showId,link.id,revision);saved='removed';}
        else if(action==='refresh'){await refreshDocument(env,actor,showId,link);saved='updated';}
        else if(action==='bank'){
          const bank=field(p,'bank');
          await setBank(env.DB,actor,showId,link.id,revision,bank,integer(field(p,'bankVersion'),0,0,Number.MAX_SAFE_INTEGER));saved=bank?'matched':'cleared';
        } else throw bad('Operación desconocida.');
      }
      await verifyActor();return go(url({show:showId,saved}));
    }
    let body='';
    if(!view||readonly){
      body=overview(showId,list,readonly);
      const check=await env.DB.prepare("SELECT status,checked_at FROM jac_siigo_connection WHERE id='jac'").first<{status:string;checked_at:number}>();
      if(check?.checked_at){
        const time=new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'short'}).format(check.checked_at*1000);
        const label=check.status==='ready'?'Consulta de facturas y recibos disponible':check.status==='credentials'||check.status==='denied'?'Siigo rechazó el acceso configurado':'Consulta de Siigo pendiente de verificación';
        body+='<details><summary>Estado de la conexión</summary><p>'+label+' · '+e(time)+'</p></details>';
      }
    }
    else if(view==='facturas'||view==='recibos'){
      const kind:Kind=view==='facturas'?'invoice':'voucher';
      const q=field(p,'q'),nit=field(p,'nit',30),from=field(p,'desde'),to=field(p,'hasta');
      body=searchForm(showId,kind,q,nit,from,to);
      if(p.get('buscar')==='1'){
        if(!q&&!nit&&!from&&!to)throw bad('Escribe el número del documento, el NIT del cliente o un intervalo de fechas.');
        if(nit&&(kind==='voucher'||!/^[0-9A-Za-z.-]+$/.test(nit)))throw bad('Revisa la identificación del cliente.');
        if(from||to)dates(from,to);
        const pageNum=integer(field(p,'pagina'),1,1,100000);
        const filters=new URLSearchParams();
        if(q)filters.set('name',q);
        if(nit)filters.set('customer_identification',nit);
        if(from){filters.set('date_start',from);filters.set('date_end',to);}
        const result=await listDocuments(env,kind,filters,pageNum);
        body+=searchRows(showId,kind,result.documents,list)||'<p>Siigo no devolvió documentos para estos filtros.</p>';
        const args={show:showId,vista:view,buscar:'1',q,nit,desde:from,hasta:to};
        if(pageNum>1)body+=nav({...args,pagina:String(pageNum-1)},'Página anterior');
        if(result.more)body+=' '+nav({...args,pagina:String(pageNum+1)},'Página siguiente');
      }
    }else if(view==='aplicados'){
      const invoice=selected(list,single(p,'id'),'invoice');
      try { body=await receiptSearch(env,showId,invoice,list,p); }
      catch(err){
        if(!(err instanceof SiigoFailure)||field(p,'saved')!=='linked')throw err;
        await verifyActor();
        return page('Facturas y recibos de Siigo',heading(show,'linked',readonly)+'<p role="alert">'+e(err.message)+'</p>'+nav({show:showId,vista:'aplicados',id:invoice.id},'Reintentar búsqueda de recibos'),err.status);
      }
    }else if(view==='banco'){
      const link=selected(list,single(p,'id'),'voucher'),q=field(p,'q'),offset=integer(field(p,'offset'),0,0,1000000);
      body=bankList(showId,link,await bankCandidates(env.DB,actor,showId,link,q,offset),q,offset);
    }else if(view==='quitar')body=confirmUnlink(showId,selected(list,single(p,'id')));
    else throw new SiigoFailure(404,'Sección desconocida.');
    await verifyActor();
    return page('Facturas y recibos de Siigo',heading(show,field(p,'saved'),readonly)+body);
  }catch(err){
    const known=err instanceof SiigoFailure||err instanceof AccessError;
    const status=known?err.status:503;
    const message=status===403?'Se necesita una sesión de administrador del CRM de JAC.':known?err.message:'No se pudo completar la consulta. Vuelve a intentarlo.';
    return page('Facturas y recibos de Siigo',`<p role="alert">${e(message)}</p>`+(isId(showId)?nav({show:showId},'Volver a la ficha del evento'):nav({},'Buscar evento')),status);
  }
}
