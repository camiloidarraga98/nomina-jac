import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { startAttendancePilot } from '../scripts/attendance-pilot.mjs';

const base='/api/asistentes/v1',portal='/integraciones/asistentes',consent=portal+'/autorizar',tokenUrl='/api/asistentes/oauth/token';
const hash=s=>createHash('sha256').update(s).digest('hex');
const random=()=>randomBytes(32).toString('base64url');

test('the published JAC entry point serves independent REST, MCP and OAuth clients',async t=>{
  const f=await startAttendancePilot({enabled:false});
  t.after(()=>f.close());
  const request=(path,options={})=>fetch(f.origin+path,{redirect:'manual',...options});
  const submit=(path,params,cookie)=>request(path,{method:'POST',body:new URLSearchParams(params),headers:cookie?{Cookie:cookie,Origin:f.origin}:{}});
  async function user(id,admin){
    const session=random();
    await f.db.prepare(`INSERT INTO payroll_users(id,username,email,name,password_hash,permissions,created_at,updated_at)
      VALUES(?,?,?,'Persona ficticia','test',?,'','')`).bind(id,id,id+'@example.invalid',JSON.stringify(admin?['administrator']:[])).run();
    await f.db.prepare("INSERT INTO payroll_sessions(id,user_id,user_version,expires_at,persistent) VALUES(?,?,1,'',1)").bind(hash(session),id).run();
    return 'jac_session='+session;
  }
  const owner=await user('a',true),staff=await user('b',false),second=await user('c',true);
  const grant=async(fields,cookie=owner)=>{
    const res=await submit(portal,{action:'create',name:'Asistente de prueba',kind:'key',access:'selected',scope:'abonos',days:'7',...fields},cookie);
    assert.equal(res.status,201,await res.clone().text());
    const html=await res.text();
    return html.match(/<code class="credential">([^<]+)<\/code>/)[1];
  };
  const headers=token=>({Authorization:'Bearer '+token});
  const rest=(token,path)=>request(base+path,{headers:headers(token)});
  const rpc=(token,method,params,id=1)=>request('/mcp',{method:'POST',headers:{...headers(token),
    Accept:'application/json, text/event-stream','Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
  await f.db.prepare(`INSERT INTO jac_crm_shows(id,calendar_id,event_id,title,municipality,show_date,sale_cents,paid_cents,created_at,updated_at)
    VALUES('show-1','c','e','Concierto ficticio','Cali','2026-01-02',1000000,400000,'','')`).run();
  for(const [id,bill] of [['1','FV-900'],['2','FV-901']]){
    const orig={date:'2026-01-02',amount:4000,reference:'FICTICIA',receipt:'RC-F',invoice:bill,thirdParty:'Empresa Ficticia',original:{privateFile:'never-return'}};
    await f.db.prepare(`INSERT INTO jac_reconciliation_payments(id,import_id,source_key,original,annotation,created_at,updated_at)
      VALUES(?,'manual_savings',?,?,?,'','')`).bind(id,id,JSON.stringify(orig),JSON.stringify({showId:'show-1',notes:'never-return',status:'pending'})).run();
  }
  await t.test('anonymous discovery and admin-only management',async()=>{
    const spec=await (await request(base+'/openapi.json')).json();
    assert.equal(spec.openapi,'3.1.0');assert.ok(spec.paths['/abonos'].get.operationId);
    const response=await request('/mcp');assert.equal(response.status,401);assert.match(response.headers.get('WWW-Authenticate'),/oauth-protected-resource\/mcp/);
    assert.equal((await request(portal)).status,303);
    assert.equal((await request(portal,{headers:{cookie:staff}})).status,403);
    const management=await request(portal,{headers:{cookie:owner}});
    assert.equal(management.status,200);assert.equal(management.headers.get('Referrer-Policy'),'same-origin');
    assert.equal((await request(portal,{method:'POST',headers:{cookie:owner},body:new URLSearchParams({action:'create'})})).status,403);
    assert.equal((await request(base+'/abonos',{headers:{cookie:owner}})).status,401);
  });
  await t.test('scoped matching, pagination, invoice and independent revocation',async()=>{
    const web='https://assistant.example.invalid';
    const token=await grant({browser_origin:web}),other=await grant({});
    const grantRow=await f.db.prepare('SELECT id,token_hash FROM jac_assistant_connections WHERE token_hash=?').bind(hash(token)).first();
    assert.ok(grantRow);assert.notEqual(grantRow.token_hash,token);
    const endpoint='/abonos?evento_id=show-1&desde=2026-01-02&hasta=2026-01-02&valor=4000&limit=1';
    const first=await (await rest(token,endpoint)).json();
    assert.equal(first.datos.length,1);assert.equal(first.datos[0].evento,'Concierto ficticio');
    assert.equal(first.datos[0].factura,'FV-900');assert.equal(first.datos[0].identificado,true);assert.equal(first.datos[0].ahorros,true);
    assert.equal(first.next_offset,1);assert.ok(!JSON.stringify(first).includes('never-return'));
    const next=await (await rest(token,endpoint+'&offset=1')).json();assert.equal(next.datos[0].id,'2');assert.equal(next.next_offset,null);
    const match=await (await rest(token,'/abonos?q=FV-901')).json();assert.deepEqual(match.datos.map(r=>r.id),['2']);
    assert.equal((await rest(token,'/marcaciones')).status,403);
    for(const invalid of ['limit=51','offset=-1','desde=2026-02-31','q=A&q=B','desconocido=1'])assert.equal((await rest(token,'/abonos?'+invalid)).status,400);
    const list=await (await rpc(token,'tools/list',{})).json();assert.deepEqual(list.result.tools.map(r=>r.name),['jac_abonos']);
    const call=await (await rpc(token,'tools/call',{name:'jac_abonos',arguments:{q:'FV-901'}})).json();
    assert.deepEqual(call.result.structuredContent,match);
    const cross=await request(base+'/abonos',{headers:{...headers(token),Origin:web}});
    assert.equal(cross.headers.get('Access-Control-Allow-Origin'),web);assert.equal(cross.status,200);
    const forbidden=await request(base+'/abonos',{headers:{...headers(other),Origin:web}});
    assert.equal(forbidden.status,403);assert.equal(forbidden.headers.get('Access-Control-Allow-Origin'),null);
    assert.equal((await (await rpc(token,'tools/call',{name:'jac_quincenas'})).json()).error.code,-32602);
    await submit(portal,{action:'revoke',id:grantRow.id},second);assert.equal((await rest(token,'/abonos')).status,200);
    await submit(portal,{action:'revoke',id:grantRow.id},owner);assert.equal((await rest(token,'/abonos')).status,401);
    assert.equal((await rest(other,'/abonos')).status,200);
    await f.db.prepare('UPDATE jac_assistant_connections SET usage_minute=unixepoch()/60,usage_count=120 WHERE token_hash=?').bind(hash(other)).run();
    assert.equal((await rest(other,'/abonos')).status,429);
  });
  await t.test('automatic registration, individual consent, renewal and revocation using just the MCP URL',async()=>{
    const metadataPath='/.well-known/oauth-authorization-server';
    const meta=await (await request(metadataPath)).json();
    const registrar=new URL(meta.registration_endpoint).pathname;
    assert.equal(meta.registration_endpoint,f.origin+'/api/asistentes/oauth/registrar');
    assert.deepEqual(meta.code_challenge_methods_supported,['S256']);
    for(const path of [registrar,tokenUrl,metadataPath,'/.well-known/oauth-protected-resource/mcp']){
      const preflight=await request(path,{method:'OPTIONS',headers:{Origin:'https://chat.example.invalid','Access-Control-Request-Headers':'MCP-Protocol-Version'}});
      assert.equal(preflight.status,204);assert.match(preflight.headers.get('Access-Control-Allow-Headers'),/MCP-Protocol-Version/i);
    }
    const redirect='https://chat.example.invalid/return',client={client_name:'Chat de prueba',redirect_uris:[redirect],
      grant_types:['authorization_code','refresh_token'],response_types:['code'],token_endpoint_auth_method:'none',scope:'abonos shows offline_access'};
    const register=metadata=>request(registrar,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(metadata)});
    const count=()=>f.db.prepare("SELECT count(*) AS n FROM jac_assistant_connections WHERE kind='automatic'").first('n');
    for(const change of [{redirect_uris:[]},{redirect_uris:['http://chat.example.invalid/return']},{redirect_uris:[redirect+'#x']},
      {token_endpoint_auth_method:'password'},{grant_types:['client_credentials']},{scope:'unknown'}]){
      assert.equal((await register({...client,...change})).status,400);
    }
    const registration=await register(client);assert.equal(registration.status,201);
    const {client_id:id,client_secret:secret}=await registration.json();assert.ok(id);assert.equal(secret,undefined);
    const other=(await (await register(client)).json()).client_id;
    assert.notEqual(id,other);assert.equal(await count(),0);
    assert.equal((await rest(id,'/abonos')).status,401);
    const verifier=random(),challenge=createHash('sha256').update(verifier).digest('base64url');
    const params={client_id:id,redirect_uri:redirect,response_type:'code',state:'prueba',code_challenge:challenge,code_challenge_method:'S256',resource:f.origin+'/mcp'};
    const auth=(extra={})=>consent+'?'+new URLSearchParams({...params,...extra});
    assert.equal((await request(auth({redirect_uri:'https://otro.example.invalid/return'}))).status,400);
    const login=await request(auth());assert.equal(login.status,303);
    assert.equal(new URL(login.headers.get('Location'),f.origin).searchParams.get('returnTo'),auth());
    assert.equal((await request(auth(),{headers:{cookie:staff}})).status,403);
    const prompt=await (await request(auth(),{headers:{cookie:owner}})).text();
    assert.match(prompt,/chat\.example\.invalid/);assert.match(prompt,/Conciliación bancaria/);assert.doesNotMatch(prompt,/Nómina y cierres/);
    const deny=await submit(auth(),{decision:'deny'},owner);
    assert.equal(new URL(deny.headers.get('Location')).searchParams.get('error'),'access_denied');
    assert.equal((await submit(auth(),{decision:'allow'},owner)).status,400);
    assert.equal((await submit(auth(),{decision:'allow',scope:'nomina'},owner)).status,400);
    assert.equal(await count(),0);
    const allow=async(path,area,actor=owner)=>{
      const r=await submit(path,{decision:'allow',scope:area,days:'7'},actor);assert.equal(r.status,303);
      const callback=new URL(r.headers.get('Location'));assert.equal(callback.searchParams.get('state'),'prueba');
      const code=callback.searchParams.get('code');assert.ok(code);return code;
    };
    const redeem=(code,extra={})=>submit(tokenUrl,{grant_type:'authorization_code',client_id:id,redirect_uri:redirect,code_verifier:verifier,code,...extra});
    const code=await allow(auth(),'abonos');
    for(const change of [{client_id:other},{redirect_uri:redirect+'/extra'},{code_verifier:random()}])assert.equal((await redeem(code,change)).status,400);
    const issued=await redeem(code);assert.equal(issued.status,200);
    const first=await issued.json();assert.equal(first.scope,'abonos');assert.ok(first.refresh_token);assert.equal((await redeem(code)).status,400);
    assert.equal((await rest(first.access_token,'/abonos')).status,200);assert.equal((await rest(first.access_token,'/shows')).status,403);
    const renew=(token,extra={})=>submit(tokenUrl,{grant_type:'refresh_token',client_id:id,refresh_token:token,...extra});
    assert.equal((await renew(first.refresh_token,{client_id:other})).status,400);
    assert.equal((await renew(first.refresh_token,{scope:'nomina'})).status,400);
    const rotated=await (await renew(first.refresh_token)).json();assert.ok(rotated.access_token);
    assert.equal((await renew(first.refresh_token)).status,400);
    const unused=await allow(auth(),'abonos');
    const replacement=await allow(auth(),'shows');
    assert.equal((await redeem(unused)).status,400);assert.equal((await rest(rotated.access_token,'/abonos')).status,401);
    const mine=await (await redeem(replacement)).json();assert.equal(mine.scope,'shows');
    const theirs=await (await redeem(await allow(auth(),'abonos',second))).json();
    assert.equal(await count(),2);
    const grantId=await f.db.prepare("SELECT id FROM jac_assistant_connections WHERE user_id='a' AND kind='automatic'").first('id');
    await submit(portal,{action:'revoke',id:grantId},second);assert.equal((await rest(mine.access_token,'/shows')).status,200);
    await submit(portal,{action:'revoke',id:grantId},owner);assert.equal((await rest(mine.access_token,'/shows')).status,401);
    assert.equal((await renew(mine.refresh_token)).status,400);assert.equal((await rest(theirs.access_token,'/abonos')).status,200);
    for(const method of ['client_secret_basic','client_secret_post']){
      const metadata={...client,grant_types:['authorization_code'],scope:'shows'};
      if(method==='client_secret_basic')delete metadata.token_endpoint_auth_method;
      else metadata.token_endpoint_auth_method=method;
      const credentials=await (await register(metadata)).json();assert.ok(credentials.client_secret);
      const code=await allow(auth({client_id:credentials.client_id}),'shows');
      const issue=secret=>{
        const form={grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:redirect},headers={};
        if(method==='client_secret_basic')headers.Authorization='Basic '+Buffer.from(credentials.client_id+':'+secret).toString('base64');
        else Object.assign(form,{client_id:credentials.client_id,client_secret:secret});
        return request(tokenUrl,{method:'POST',headers,body:new URLSearchParams(form)});
      };
      assert.equal((await issue('incorrect')).status,401);
      const result=await issue(credentials.client_secret);assert.equal(result.status,200);
      const tokens=await result.json();assert.equal(tokens.scope,'shows'); assert.equal(tokens.refresh_token,undefined);
    }
    const writeClient=await (await register({...client,scope:'shows cancelar_eventos offline_access'})).json();
    const writeURL=auth({client_id:writeClient.client_id,scope:'shows cancelar_eventos offline_access'});
    const screen=await (await request(writeURL,{headers:{cookie:owner}})).text();
    assert.match(screen,/name="cancel_events" value="yes"> Cancelar eventos del CRM/);
    for(const enable of [false,true]){
      const body={decision:'allow',scope:'shows',days:'7',...(enable?{cancel_events:'yes'}:{})};
      const response=await submit(writeURL,body,owner);
      const code=new URL(response.headers.get('location')).searchParams.get('code');
      const token=await submit(tokenUrl,{grant_type:'authorization_code',client_id:writeClient.client_id,code,redirect_uri:redirect,code_verifier:verifier});
      assert.equal(token.status,200);
      const data=await token.json();assert.equal(data.scope.split(' ').includes('cancelar_eventos'),enable);
      const listed=await(await rpc(data.access_token,'tools/list',{})).json();
      assert.equal(listed.result.tools.some(t=>t.name==='jac_cancelar_evento'),enable);
    }
    const loopback='http://127.0.0.1/callback';
    const native=await (await register({...client,redirect_uris:[loopback]})).json();
    const localAuth=uri=>request(auth({client_id:native.client_id,redirect_uri:uri}),{headers:{cookie:owner}});
    assert.equal((await localAuth('http://127.0.0.1:51632/callback')).status,200);
    assert.equal((await localAuth('http://127.0.0.1:51632/otro')).status,400);
    assert.equal((await localAuth('http://localhost:51632/callback')).status,400);
  });
  await t.test('all selected modules project bounded records and preserve private recipients',async()=>{
    const token=await grant({access:'all'});
    for(const [id,uid] of [['mine','a'],['private','c']]){
      await f.db.prepare("INSERT INTO jac_notices(id,kind,title,created_at,travel_date) VALUES(?,'boarding_pass',?,'2026-01-01','2099-01-01')").bind(id,id).run();
      await f.db.prepare('INSERT INTO jac_notice_recipients(id,notice_id,user_id) VALUES(?,?,?)').bind(id,id,uid).run();
    }
    await f.db.prepare("INSERT INTO jac_attendance_people(id,code,name,created_by) VALUES('emp','F1','Persona ficticia','a')").run();
    for(const [key,move,stamp] of [['m1','entry','2025-01-01T13:00:00.000Z'],['m2','entry','2025-01-01T13:04:00.000Z'],['m3','exit','2025-01-01T14:00:00.000Z']]){
      await f.db.prepare("INSERT INTO jac_attendance_records(id,employee,movement,occurred_at,received_at,supervisor,reason) VALUES(?,'emp',?,?,?,'a','fixture')")
        .bind(key,move,stamp,stamp).run();
    }
    await f.db.prepare("INSERT INTO jac_attendance_reviews VALUES('v','m3',1,'entry','2025-01-01T14:00:00.000Z','fixture','a','')").run();
    const {consultas}=await (await rest(token,'')).json();assert.equal(consultas.length,18);
    for(const name of consultas){
      const res=await rest(token,'/'+name);
      assert.equal(res.status,name==='agenda'?503:200,name);
      if(name==='pases')assert.deepEqual((await res.json()).datos.map(p=>p.id),['mine']);
      if(name==='presencia'){const item=(await res.json()).datos[0];assert.equal(item.estado,'laborando');assert.equal(item.entrada,'2025-01-01T13:00:00.000Z');}
      if(name==='marcaciones'){const item=(await res.json()).datos[0];assert.equal(item.movimiento,'entry');assert.equal(item.revision,1);assert.equal(Object.hasOwn(item,'photo_jpeg'),false);}
    }
    const show=(await (await rest(token,'/shows')).json()).datos[0];
    assert.equal(show.venta_cop,10000);assert.equal(show.abonado_cop,4000);assert.equal(show.saldo_cop,6000);
    await f.db.prepare('UPDATE payroll_users SET version=version+1 WHERE id=?').bind('c').run();
    assert.equal((await request(portal,{headers:{cookie:second}})).status,303);
  });
  await t.test('cancelar un evento requiere permiso explícito y la vista previa vigente de la misma conexión',async()=>{
    const id=crypto.randomUUID(), stamp=new Date().toISOString();
    await f.db.prepare("INSERT INTO jac_crm_shows(id,calendar_id,event_id,title,municipality,show_date,created_at,updated_at) VALUES(?,'cal',?,'Festival de prueba','Cali','2030-01-10',?,?)").bind(id,id,stamp,stamp).run();
    const reader=await grant({access:'all'}),writer=await grant({access:'all',cancel_events:'yes'}),other=await grant({access:'all',cancel_events:'yes'});
    const list=async token=>(await(await rpc(token,'tools/list',{})).json()).result.tools;
    const call=async(token,name,args)=>(await(await rpc(token,'tools/call',{name,arguments:args})).json());
    assert.ok(!(await list(reader)).some(t=>t.name==='jac_cancelar_evento'));
    const confirm=(token,receipt)=>call(token,'jac_cancelar_evento',{confirmacion:receipt});
    assert.ok((await call(reader,'jac_preparar_cancelacion',{evento_id:id})).error);
    assert.equal((await list(writer)).find(t=>t.name==='jac_cancelar_evento').annotations.readOnlyHint,false);
    const prepare=async()=>(await call(writer,'jac_preparar_cancelacion',{evento_id:id})).result.structuredContent;
    const preview=await prepare();
    assert.equal(preview.nombre,'Festival de prueba');assert.equal(preview.fecha,'2030-01-10');
    assert.equal((await confirm(other,preview.confirmacion)).result.isError,true);
    assert.equal((await f.db.prepare('SELECT status FROM jac_crm_shows WHERE id=?').bind(id).first()).status,'active');
    await f.db.prepare("UPDATE jac_crm_shows SET title='Nuevo festival',version=version+1 WHERE id=?").bind(id).run();
    assert.equal((await confirm(writer,preview.confirmacion)).result.isError,true);
    const current=await prepare();assert.equal(current.nombre,'Nuevo festival');
    for(let i=0;i<2;i++)assert.equal((await confirm(writer,current.confirmacion)).result.structuredContent.estado,'cancelado');
    assert.equal((await prepare()).estado,'cancelado');
    const audits=await f.db.prepare("SELECT actor_id,data FROM jac_crm_audit WHERE show_id=? AND action='show-cancelled'").bind(id).all();
    assert.equal(audits.results.length,1);assert.equal(audits.results[0].actor_id,'a');assert.equal(JSON.parse(audits.results[0].data).source,'MCP');
  });
  await t.test('public OAuth client consents, exchanges once, refreshes and narrows its scopes',async()=>{
    const redirect='https://chat.example.invalid/callback';
    const id=await grant({kind:'oauth',access:'all',redirect});
    const verifier=random(),challenge=createHash('sha256').update(verifier).digest('base64url');
    const params=new URLSearchParams({client_id:id,redirect_uri:redirect,scope:'abonos shows',state:'estado',
      response_type:'code',code_challenge:challenge,code_challenge_method:'S256',resource:f.origin+'/mcp'});
    const url=consent+'?'+params;
    assert.equal((await request(url)).status,303);
    assert.equal((await request(url,{headers:{cookie:second}})).status,303);
    assert.equal((await request(url,{headers:{cookie:owner}})).status,200);
    const deny=await submit(url,{decision:'deny'},owner);assert.equal(new URL(deny.headers.get('Location')).searchParams.get('error'),'access_denied');
    const invalid=new URLSearchParams(params);invalid.set('redirect_uri','https://other.example.invalid/callback');
    assert.equal((await request(consent+'?'+invalid,{headers:{cookie:owner}})).status,400);
    const allow=await submit(url,{decision:'allow'},owner),back=new URL(allow.headers.get('Location'));
    assert.equal(back.origin,new URL(redirect).origin);assert.equal(back.searchParams.get('state'),'estado');
    const exchange={grant_type:'authorization_code',client_id:id,redirect_uri:redirect,code:back.searchParams.get('code'),code_verifier:verifier};
    assert.equal((await submit(tokenUrl,{...exchange,code_verifier:random()})).status,400);
    const attempts=await Promise.all([submit(tokenUrl,exchange),submit(tokenUrl,exchange)]);
    assert.deepEqual(attempts.map(x=>x.status).sort(),[200,400]);
    const tokens=await attempts.find(x=>x.status===200).json();
    assert.equal((await rest(tokens.access_token,'/abonos')).status,200);
    assert.equal((await rest(tokens.access_token,'/marcaciones')).status,403);
    const renew={grant_type:'refresh_token',client_id:id,refresh_token:tokens.refresh_token,scope:'shows'};
    const update=await submit(tokenUrl,renew);assert.equal(update.status,200);const refreshed=await update.json();
    assert.equal((await submit(tokenUrl,renew)).status,400);
    assert.equal((await rest(tokens.access_token,'/abonos')).status,401);
    assert.equal((await rest(refreshed.access_token,'/abonos')).status,403);
    assert.equal((await rest(refreshed.access_token,'/shows')).status,200);
    await f.db.prepare("UPDATE payroll_users SET permissions='[]' WHERE id='a'").run();
    assert.equal((await rest(refreshed.access_token,'/shows')).status,401);
  });
});
