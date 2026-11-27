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
    assert.equal((await request(portal,{headers:{cookie:second}})).status,403);
  });
  await t.test('public OAuth client consents, exchanges once, refreshes and narrows its scopes',async()=>{
    const redirect='https://chat.example.invalid/callback';
    const id=await grant({kind:'oauth',access:'all',redirect});
    const verifier=random(),challenge=createHash('sha256').update(verifier).digest('base64url');
    const params=new URLSearchParams({client_id:id,redirect_uri:redirect,scope:'abonos shows',state:'estado',
      response_type:'code',code_challenge:challenge,code_challenge_method:'S256',resource:f.origin+'/mcp'});
    const url=consent+'?'+params;
    assert.equal((await request(url)).status,303);
    assert.equal((await request(url,{headers:{cookie:second}})).status,403);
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
