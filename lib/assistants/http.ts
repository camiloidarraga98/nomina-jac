import { AccessError, authenticate, authorizePath, base, commonHeaders, json, originFor, portal, registerPath, smallBody, tokenPath, type Access } from './access';
import { cancellationScope, resources } from './catalog';
import { cancellationTools, handleCancellation, isCancellationTool } from './cancellation';
import { exchange, authorize, metadata } from './oauth';
import { register, signingReady, oauthCors } from './registration';
import { back, escapeHtml, management, page } from './portal';
import { consult, inputSchema, restInput } from './queries';

const versions=['2025-11-25','2025-06-18','2025-03-26'];
const resourceMetadata='/.well-known/oauth-protected-resource';
const authorizationMetadata='/.well-known/oauth-authorization-server';
const resourceFor=(name:string)=>Object.hasOwn(resources,name)?resources[name]:undefined;
const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object' && v!==null && !Array.isArray(v);
const allowed=(allow:string)=>new Response(null,{status:405,headers:{...commonHeaders,Allow:allow}});
function publicPreflight(method:string) {
  return new Response(null,{status:204,headers:{...commonHeaders,...oauthCors,'Access-Control-Allow-Methods':method+', OPTIONS',
    'Access-Control-Allow-Headers':'Content-Type, Authorization, Accept, MCP-Protocol-Version'}});
}
function browserOrigin(request:Request) {
  const origin=request.headers.get('Origin');
  if(origin===null)return '';
  let url:URL;
  try{url=new URL(origin);}catch{throw new AccessError(403,'Origen no autorizado.');}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.origin!==origin||!(url.protocol==='https:'||(local&&url.protocol==='http:')))throw new AccessError(403,'Origen no autorizado.');
  return origin;
}
function cors(response:Response,origin:string) {
  if(origin){response.headers.set('Access-Control-Allow-Origin',origin);response.headers.set('Vary','Origin');
    response.headers.set('Access-Control-Expose-Headers','WWW-Authenticate, Retry-After, MCP-Protocol-Version');}
  return response;
}
function openapi(origin:string) {
  const rows={type:'object',required:['datos','next_offset'],properties:{
    datos:{type:'array',items:{type:'object',properties:{id:{type:'string'}},additionalProperties:true}},
    next_offset:{type:['integer','null'],description:'Desplazamiento para la próxima página. null indica el final.'}}};
  const paths=Object.fromEntries(Object.entries(resources).map(([key,r])=>['/'+key,{get:{
    operationId:'jac_'+key,summary:r.title,description:r.description,parameters:Object.entries(inputSchema(r).properties).map(([name,schema])=>({
      name,in:'query',required:false,schema})),responses:{200:{description:'Página de resultados',content:{'application/json':{schema:rows}}},
      400:{description:'Parámetros inválidos'},401:{description:'Credencial vencida o ausente'},403:{description:'Área no autorizada'},
      503:{description:'Fuente temporalmente no disponible'}}}}]));
  return json({openapi:'3.1.0',info:{title:'Consultas de JAC App',version:'1.0.0',
    description:'Lectura de las áreas autorizadas por el administrador. Los importes están en pesos colombianos.'},
    servers:[{url:origin+base}],security:[{jacBearer:[]}],components:{securitySchemes:{jacBearer:{
      type:'http',scheme:'bearer',description:'Clave privada emitida en JAC o token de acceso OAuth de JAC.'}}},paths},
    200,{'Access-Control-Allow-Origin':'*'});
}
async function mcp(request:Request,db:D1Database,access:Access,key?:string) {
  if(request.method!=='POST')return allowed('POST');
  const rpc=(id:unknown,result:unknown)=>json({jsonrpc:'2.0',id,result});
  const error=(id:unknown,code:number,message:string,status=200)=>json({jsonrpc:'2.0',id,error:{code,message}},status);
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json') return error(null,-32600,'Envía application/json.',415);
  const anyMedia='*'+'/'+'*';
  const accept=request.headers.get('Accept')?.toLowerCase()??anyMedia;
  if(!accept.includes(anyMedia)&&!(accept.includes('application/json')&&accept.includes('text/event-stream')))return error(null,-32600,'Acepta application/json y text/event-stream.',406);
  const version=request.headers.get('MCP-Protocol-Version');
  if(version&&!versions.includes(version))return error(null,-32600,'Versión MCP no admitida.',400);
  const raw=await smallBody(request);let msg:unknown;
  try{msg=JSON.parse(raw);}catch{return error(null,-32700,'JSON inválido.',400);}
  if(!record(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string'||(msg.params!==undefined&&!record(msg.params))||
      ('id' in msg && !(typeof msg.id==='string'||(typeof msg.id==='number'&&Number.isSafeInteger(msg.id)))))
    return error(null,-32600,'Solicitud JSON-RPC inválida.',400);
  if(!('id' in msg))return new Response(null,{status:202,headers:commonHeaders});
  const p=(msg.params??{}) as Record<string,unknown>;
  switch(msg.method){
    case 'initialize': {
      if(typeof p.protocolVersion!=='string'||!record(p.clientInfo)||!record(p.capabilities))return error(msg.id,-32602,'Inicialización MCP incompleta.');
      return rpc(msg.id,{protocolVersion:versions.includes(p.protocolVersion)?p.protocolVersion:versions[0],
        capabilities:{tools:{}},serverInfo:{name:'jac-app',version:'1.1.0'},instructions:'Consulta las áreas autorizadas de JAC. Usa next_offset para otras páginas y explica si los datos proceden de CRM, conciliación o nómina.'});
    }
    case 'ping':return rpc(msg.id,{});
    case 'tools/list':
      if(p.cursor!==undefined)return error(msg.id,-32602,'El catálogo de herramientas cabe en una sola página.');
      return rpc(msg.id,{tools:[...Object.entries(resources).filter(([,r])=>access.scopes.includes(r.scope)).map(([key,r])=>({
        name:'jac_'+key,title:r.title,description:r.description,inputSchema:inputSchema(r),
        annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:r.scope==='agenda'}})),...(access.scopes.includes(cancellationScope)?cancellationTools:[])]});
    case 'tools/call': {
      const r=typeof p.name==='string'&&p.name.startsWith('jac_')?resourceFor(p.name.slice(4)):undefined;
      const cancel=typeof p.name==='string' && isCancellationTool(p.name) && access.scopes.includes(cancellationScope);
      if(!cancel && (!r||!access.scopes.includes(r.scope)))return error(msg.id,-32602,'Herramienta desconocida para esta conexión.');
      if(p.arguments!==undefined&&!record(p.arguments))return error(msg.id,-32602,'Argumentos inválidos.');
      try{
        const args=(p.arguments??{}) as Record<string,unknown>;
        const result=cancel?await handleCancellation(db,access,String(p.name),args,key):await consult(db,access,r!,args);
        return rpc(msg.id,{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
      }catch(e){
        if(e instanceof AccessError && (e.status===401||e.status===403))throw e;
        return rpc(msg.id,{isError:true,content:[{type:'text',text:e instanceof AccessError?e.message:cancel?'Consulta el estado del evento antes de volver a confirmar.':'JAC no pudo completar la consulta.'}]});
      }
    }
    default:return error(msg.id,-32601,'Método MCP desconocido.');
  }
}
export function assistantPath(path:string) {
  return path==='/mcp'||path===portal||path===authorizePath||path===tokenPath||path===registerPath||path===base||path.startsWith(base+'/')||
    path===authorizationMetadata||path===resourceMetadata||path===resourceMetadata+'/mcp';
}
export async function assistantHttp(request:Request,env:{DB:D1Database;PAYROLL_AUTH_KEY?:string}):Promise<Response|null> {
  const url=new URL(request.url),path=url.pathname;
  if(!assistantPath(path))return null;
  const origin=originFor(url),ui=path===portal||path===authorizePath;
  let browser='';
  try{
    if(path===resourceMetadata||path===resourceMetadata+'/mcp'||path===authorizationMetadata){
      if(request.method==='OPTIONS')return publicPreflight('GET');
      return request.method==='GET'?metadata(origin,path===authorizationMetadata,signingReady(env.PAYROLL_AUTH_KEY)):allowed('GET, OPTIONS');
    }
    if(path===base+'/openapi.json')return request.method==='GET'?openapi(origin):allowed('GET');
    if(path===portal)return await management(request,env.DB,url);
    if(path===authorizePath)return await authorize(request,env.DB,url,env.PAYROLL_AUTH_KEY);
    if(path===registerPath||path===tokenPath){
      if(request.method==='OPTIONS')return publicPreflight('POST');
      if(request.method!=='POST')return allowed('POST, OPTIONS');
      return path===registerPath ? await register(request,env.PAYROLL_AUTH_KEY) : await exchange(request,env.DB,url,env.PAYROLL_AUTH_KEY);
    }
    browser=browserOrigin(request);
    if(browser && request.method==='OPTIONS')return cors(new Response(null,{status:204,headers:{...commonHeaders,
      'Access-Control-Allow-Methods':path==='/mcp'?'POST, GET, OPTIONS':'GET, OPTIONS',
      'Access-Control-Allow-Headers':'Authorization, Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID'}}),browser);
    const access=await authenticate(env.DB,request);
    if(browser && browser!==origin && browser!==access.browserOrigin){browser='';throw new AccessError(403,'Esta conexión no autoriza ese origen web.');}
    if(path==='/mcp')return cors(await mcp(request,env.DB,access,env.PAYROLL_AUTH_KEY),browser);
    if(request.method!=='GET')return cors(allowed('GET'),browser);
    if(path===base)return cors(json({consultas:Object.keys(resources).filter(k=>access.scopes.includes(resources[k].scope)),openapi:origin+base+'/openapi.json'}),browser);
    const r=resourceFor(path.slice(base.length+1));if(!r)throw new AccessError(404,'Consulta desconocida.');
    return cors(json(await consult(env.DB,access,r,restInput(url.searchParams))),browser);
  }catch(e){
    const status=e instanceof AccessError?e.status:503;
    const message=e instanceof AccessError?e.message:'JAC no pudo completar la solicitud. Vuelve a intentarlo.';
    if(ui){
      const login=status===403?`<p><a href="/acceso?returnTo=${encodeURIComponent(path+url.search)}">Entrar con otra cuenta de JAC</a></p>`:'';
      return page('Conexiones de JAC',`<p>${escapeHtml(message)}</p>${login}${back}`,status);
    }
    if(path===tokenPath||path===registerPath)return json({error:'invalid_request',error_description:message},status,oauthCors);
    const headers:Record<string,string>={};
    if(status===401)headers['WWW-Authenticate']=`Bearer realm="JAC", resource_metadata="${origin}${resourceMetadata}/mcp"`;
    if(status===429)headers['Retry-After']='60';
    return cors(json({error:message},status,headers),browser);
  }
}
