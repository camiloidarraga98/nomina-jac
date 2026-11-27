import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {startAttendancePilot} from '../scripts/attendance-pilot.mjs';

test('Siigo links invoices, voucher allocations and existing bank payments through the event page',async t=>{
  const first=randomUUID(),second=randomUUID(),bank=randomUUID(),payment=randomUUID();
  const customer={id:randomUUID(),identification:'900000000',branch_office:0};
  const date=new Date(Date.now()-5*3600000).toISOString().slice(0,10);
  const invoice={id:randomUUID(),name:'FV-1-51',prefix:'FE',number:51,date,customer,total:1000,balance:300};
  const invoice2={...invoice,id:randomUUID(),name:'FV-1-52',number:52};
  const receipt={id:randomUUID(),name:'RC-1-75',date,type:'DebtPayment',customer,payment:{value:950},
    items:[{due:{prefix:'FV-1',consecutive:51,quote:1},value:700},{due:{prefix:'FV-1',consecutive:52,quote:1},value:250}]};
  const advance={...receipt,id:randomUUID(),name:'RC-1-76',type:'AdvancePayment',items:[]};
  const missingAmount={...receipt,id:randomUUID(),name:'RC-1-77',items:[{due:{prefix:'FE',consecutive:51,quote:2}}]};
  const otherCustomer={...receipt,id:randomUUID(),name:'RC-1-90',customer:{id:randomUUID(),identification:'111111',branch_office:0}};
  const calls=[];
  let deny=false,onRead,invalidDocument=false,offline=false,splitSearch=false;
  const mock=async request=>{
    const u=new URL(request.url),path=u.pathname;
    assert.equal(u.origin,'https://api.siigo.com');assert.equal(request.headers.get('Partner-Id'),'JACApp');
    calls.push([request.method,path,u.searchParams.get('page')]);
    if(path==='/auth'){
      assert.equal(request.method,'POST');assert.deepEqual(await request.json(),{username:'fixture@example.invalid',access_key:'synthetic-siigo-key'});
      return Response.json({access_token:'synthetic-bearer',expires_in:86400});
    }
    assert.equal(request.method,'GET');assert.equal(request.headers.get('Authorization'),'Bearer synthetic-bearer');
    if(onRead){const run=onRead;onRead=null;await run();}
    if(deny)return Response.json({error:'private provider message'}, {status:403});
    if(offline)return new Response('unavailable',{status:503});
    const docs=path.startsWith('/v1/invoices')?[invoice,invoice2]:[receipt,advance,otherCustomer,missingAmount];
    if(path.split('/').length===4){
      const doc=docs.find(d=>d.id===path.split('/').at(-1));
      return doc?Response.json(invalidDocument?{...doc,id:randomUUID()}:doc):new Response(null,{status:404});
    }
    if(splitSearch&&path==='/v1/vouchers'&&Number(u.searchParams.get('page'))<=3){
      return Response.json({results:[],pagination:{total_results:100}});
    }
    const results=docs.filter(d=>!u.searchParams.has('name')||u.searchParams.get('name')===d.name);
    return Response.json({results,pagination:{total_results:results.length}});
  };
  const f=await startAttendancePilot({enabled:false,siigoFixture:true,notificationTransport:mock});
  t.after(()=>f.close());
  const {db}=f, route='/crm/siigo';
  const cookie=async(id,admin)=>{
    const token=randomBytes(32).toString('base64url');
    await db.prepare("INSERT INTO payroll_users(id,username,email,name,password_hash,permissions,created_at,updated_at) VALUES(?,?,?,'Ficticio','x',?,'','')")
      .bind(id,id,id+'@example.invalid',JSON.stringify(admin?['administrator']:[])).run();
    await db.prepare("INSERT INTO payroll_sessions(id,user_id,user_version,expires_at,persistent) VALUES(?,?,1,'',1)").bind(createHash('sha256').update(token).digest('hex'),id).run();
    return 'jac_session='+token;
  };
  const owner=await cookie('accounting',true),staff=await cookie('readonly-staff',false);
  for(const id of [first,second]){
    await db.prepare("INSERT INTO jac_crm_shows(id,calendar_id,event_id,title,municipality,show_date,sale_cents,paid_cents,created_at,updated_at) VALUES(?,'c',?,'Evento ficticio','Test',?,100000,70000,'','')").bind(id,id,date).run();
  }
  const original=JSON.stringify({date,amount:700,receipt:receipt.name,invoice:invoice.name,reference:'Referencia del banco',thirdParty:'Cliente de prueba'});
  const annotation=JSON.stringify({showId:first,status:'identified',nit:customer.identification});
  await db.prepare("INSERT INTO jac_reconciliation_payments(id,import_id,source_key,original,annotation,created_at,updated_at) VALUES(?,'import','fila',?,?,'','')").bind(bank,original,annotation).run();
  const get=(params,auth=owner)=>fetch(f.origin+route+'?'+new URLSearchParams(params),{redirect:'manual',headers:auth?{Cookie:auth}:{}});
  const post=(params,auth=owner,origin=f.origin)=>fetch(f.origin+route,{method:'POST',redirect:'manual',headers:{Cookie:auth,Origin:origin},body:new URLSearchParams(params)});
  const attach=(show,kind,doc,parent='')=>post({show,kind,document:doc.id,parent,action:'attach'});
  const rows=()=>db.prepare('SELECT * FROM jac_siigo_links WHERE removed=0 ORDER BY linked_at,id').all().then(d=>d.results);
  const search={show:first,vista:'facturas',buscar:'1',q:invoice.name};
  assert.equal((await get(search,'')).status,303);assert.equal((await get(search,staff)).status,403);
  assert.equal((await post({show:first,action:'attach'},owner,'https://another.invalid')).status,403);
  assert.equal(calls.length,0);
  const exact=await get({q:'Evento ficticio',date,exact:'1'});
  assert.equal(exact.status,200);assert.match(await exact.text(),/Abrir evento/);
  const results=await get(search);assert.equal(results.status,200,((await results.clone().text()).match(/<p role="alert">([^<]*)/)??[])[1]+" "+JSON.stringify(calls));assert.match(await results.text(),/FV-1-51/);
  assert.equal((await get({...search,q:'',nit:'',desde:'',hasta:''})).status,400);
  assert.equal((await get({...search,q:'',desde:'2026-02-30',hasta:'2026-03-01'})).status,400);
  invalidDocument=true;assert.equal((await attach(first,'invoice',invoice)).status,502);invalidDocument=false;
  const saved=await Promise.all([attach(first,'invoice',invoice),attach(first,'invoice',invoice)]);
  assert.deepEqual(saved.map(r=>r.status),[303,303]);assert.equal((await rows()).length,1);
  assert.equal((await attach(second,'invoice',invoice)).status,409);
  const bill=(await rows())[0];
  const suggestions=await get({show:first,vista:'aplicados',id:bill.id});
  const html=await suggestions.text();assert.equal(suggestions.status,200);assert.match(html,/RC-1-75/);assert.doesNotMatch(html,/RC-1-90|RC-1-76/);
  splitSearch=true;assert.match(await (await get({show:first,vista:'aplicados',id:bill.id})).text(),/Continuar búsqueda en Siigo/);splitSearch=false;
  assert.equal((await attach(first,'voucher',receipt)).status,409);
  assert.equal((await attach(first,'voucher',otherCustomer,invoice.id)).status,409);
  assert.equal((await attach(first,'voucher',receipt,invoice.id)).status,303);
  const voucher=(await rows()).find(r=>r.kind==='voucher');
  assert.equal(JSON.parse(voucher.snapshot).applied,700);assert.equal(JSON.parse(voucher.snapshot).total,950);
  assert.equal((await attach(first,'voucher',missingAmount,invoice.id)).status,303);
  assert.equal(JSON.parse((await rows()).find(r=>r.document_id===missingAmount.id).snapshot).applied,null);
  await attach(second,'invoice',invoice2);await attach(second,'voucher',receipt,invoice2.id);
  assert.equal(JSON.parse((await rows()).find(r=>r.kind==='voucher'&&r.show_id===second).snapshot).applied,250);
  await attach(first,'voucher',advance);assert.equal((await attach(second,'voucher',advance)).status,409);
  const candidates=await get({show:first,vista:'banco',id:voucher.id});
  assert.match(await candidates.text(),/Referencia del banco/);
  const link= {action:'bank',show:first,id:voucher.id,version:String(voucher.version),bank,bankVersion:'1'};
  assert.equal((await post({...link,bank:payment})).status,409);
  assert.equal((await post(link)).status,303);assert.equal((await post(link)).status,409);
  assert.equal((await db.prepare('SELECT annotation,original,version FROM jac_reconciliation_payments WHERE id=?').bind(bank).first()).original,original);
  assert.deepEqual(await db.prepare('SELECT annotation,version FROM jac_reconciliation_payments WHERE id=?').bind(bank).first(),{annotation,version:1});
  assert.equal(await db.prepare('SELECT paid_cents FROM jac_crm_shows WHERE id=?').bind(first).first('paid_cents'),70000);
  assert.equal((await post({action:'unlink',show:first,id:bill.id,version:'1'})).status,409);
  const current=(await rows()).find(r=>r.id===voucher.id);
  assert.equal((await post({action:'unlink',show:first,id:voucher.id,version:String(current.version)})).status,303);
  assert.equal(await db.prepare('SELECT removed FROM jac_siigo_links WHERE id=?').bind(voucher.id).first('removed'),1);
  invoice.balance=200;
  assert.equal((await post({action:'refresh',show:first,id:bill.id,version:'1'})).status,303);
  assert.equal(JSON.parse((await rows()).find(r=>r.id===bill.id).snapshot).balance,200);
  deny=true;const denied=await get(search);assert.equal(denied.status,502);assert.doesNotMatch(await denied.text(),/private provider message|synthetic-bearer/);deny=false;
  offline=true;assert.equal((await get(search)).status,502);assert.equal((await get({show:first})).status,200);offline=false;
  onRead=()=>db.prepare("UPDATE payroll_users SET version=2 WHERE id='accounting'").run();
  assert.equal((await attach(first,'invoice',{id:invoice2.id})).status,409);
  assert.equal((await get(search)).status,303);
});
