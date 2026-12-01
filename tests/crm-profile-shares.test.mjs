import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {startAttendancePilot} from '../scripts/attendance-pilot.mjs';

test('Fichas externas por evento y empresario con comprobantes optativos y revocación',async()=>{
 const {db,mf,origin,close}=await startAttendancePilot({enabled:false,notificationTransport:()=>new Response(null,{status:503})});
 try{
  const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
  const owner=randomUUID(),cookie=randomBytes(32).toString('base64url'),tokenHash=createHash('sha256').update(cookie).digest('hex');
  await run(`INSERT INTO payroll_users(id,username,email,name,password_hash,active,permissions,created_at,updated_at)
   VALUES(?,'gestora','pruebas@example.invalid','Gestora','fixture',1,'["administrator"]','','')`,owner);
  await run("INSERT INTO payroll_sessions(id,user_id,user_version,expires_at,persistent) VALUES(?,?,1,'',1)",tokenHash,owner);
  const client={'Cookie':'jac_session='+cookie,Origin:origin,'Content-Type':'application/json'};
  const read=(path,opts)=>fetch(origin+path,opts);
  const attachment=(link,id)=>link.url.replace(/\/$/,'')+'/comprobante/'+id;
  const manage=async(kind,id,body)=>read('/api/crm/compartir?'+new URLSearchParams({kind,id}),body?{method:'POST',headers:client,body:JSON.stringify({kind,id,...body})}:{headers:client});
  const create=async(kind,id,files=[])=>{
   const action={action:'create',linkId:randomUUID(),days:7,files};
   const r=await manage(kind,id,action),data=await r.json();assert.equal(r.status,200,data.error);
   assert.equal((await (await manage(kind,id,action)).json()).link.url,data.link.url);
   return data.link;
  };
  const ac=randomUUID(),bc=randomUUID(),a=randomUUID(),b=randomUUID(),h='historical-'+randomUUID();
  for(const [id,name] of [[ac,'Empresario A'],[bc,'Empresario B']])await run("INSERT INTO jac_crm_contacts(id,name,email,note,created_at,updated_at) VALUES(?,?,'contacto@example.invalid','NOTA RESERVADA','','')",id,name);
  for(const [id,c,title,holder] of [[a,ac,'Fiesta A','Empresario A'],[b,bc,'Fiesta B','Empresario B']])await run(`INSERT INTO jac_crm_shows(id,calendar_id,event_id,title,municipality,contact_id,entrepreneur,show_date,sale_cents,paid_cents,note,created_at,updated_at)
    VALUES(?,'fixture',?,?,'Cali',?,?,'2099-05-01',50000000,15000000,'INTERNO','','')`,id,id,title,c,holder);
  await run("INSERT INTO jac_reconciliation_shows(id,data,created_by,created_at) VALUES(?,?,?,'')",h,JSON.stringify({name:'Histórico A',date:'2020-04-05',entrepreneur:'Empresario A'}),owner);
  const bucket=await mf.getR2Bucket('BUCKET');
  const crmFile=async(show)=>{
   const p=randomUUID(),f=randomUUID();
   await run("INSERT INTO jac_crm_payments(id,show_id,amount_cents,payment_date,hash,actor_id,upload_token,created_at) VALUES(?,?,15000000,'2026-11-01','fixture',?,'','')",p,show,owner);
   await run("INSERT INTO jac_notice_attachments(id,notice_id,file_key,filename,mime_type,size,state,expires_at) VALUES(?,?,?,'factura.pdf','application/pdf',9,'ready','')",f,'crm-payment:'+p,f);
   await bucket.put(f,'evidencia');return 'c-'+f;
  };
  const fa=await crmFile(a),fb=await crmFile(b);
  const movement=async(show,name,amount,individual)=>{
   const p=randomUUID(),f=randomUUID();
   await run("INSERT INTO jac_reconciliation_payments(id,import_id,source_key,original,annotation,created_at,updated_at) VALUES(?,'fixture',?,?,?,'','')",p,p,JSON.stringify({amount,date:'2026-10-01'}),JSON.stringify({showId:show,entrepreneur:name}));
   await run("INSERT INTO jac_reconciliation_attachments(id,payment_id,object_key,hash,name,type,size,state,created_by,created_at) VALUES(?,?,?,?,'recibo.pdf','application/pdf',6,'ready',?,'')",f,p,f,f,owner);
   await run("INSERT INTO jac_reconciliation_audit(id,payment_id,actor_id,action,data,created_at) VALUES(?,?,?,?,?,'')",randomUUID(),p,owner,individual?'attach':'identify-receipt-batch',JSON.stringify(individual?{id:f}:{parts:[{fileId:f}]}));
   await bucket.put(f,'recibo');return {p,file:'r-'+f};
  };
  const own=await movement(a,'Empresario A',135001,true),other=await movement(a,'Empresario B',246002,true),batch=await movement(h,'Empresario A',357003,false);
  assert.equal((await read('/api/crm/compartir?kind=evento&id='+a)).status,401);
  assert.equal((await read('/api/crm/compartir',{method:'POST',headers:{...client,Origin:'https://example.invalid'},body:'{}'})).status,403);
  const options=await(await manage('empresario',ac)).json();assert.deepEqual(options.files.map(f=>f.id).sort(),[fa,own.file].sort());
  assert.equal(options.address,'/empresario/empresario-a/');assert.equal((await read(options.address)).status,410);
  for(const id of [fb,other.file,batch.file])assert.equal((await manage('empresario',ac,{action:'create',linkId:randomUUID(),days:7,files:[id]})).status,409);
  const contact=await create('empresario',ac,[fa,own.file]),event=await create('evento',a),history=await create('evento',h);
  assert.equal(contact.url,'/empresario/empresario-a/');assert.ok(contact.published);
  const canonical=await read('/empresario/empresario-a',{redirect:'manual'});assert.equal(canonical.status,308);assert.ok(canonical.headers.get('location').endsWith(contact.url));
  const publicContact=await read(contact.url),html=await publicContact.text();
  assert.equal(publicContact.status,200);assert.match(publicContact.headers.get('cache-control'),/no-store/);assert.equal(publicContact.headers.get('referrer-policy'),'no-referrer');
  for(const text of ['Fiesta A','Histórico A','135.001','357.003']) assert.ok(html.includes(text),text);
  for(const text of ['Fiesta B','Empresario B','246.002','NOTA RESERVADA','INTERNO','contacto@example.invalid','/api/','/crm/']) assert.ok(!html.includes(text),text);
  const activeHtml=await(await read(contact.url+'?vista=activos')).text();
  assert.ok(activeHtml.includes('Venta total'));assert.ok(activeHtml.includes('Fiesta A'));assert.ok(!activeHtml.includes('Histórico A'));
  const eventPage=await(await read(event.url+'?kind=empresario&id='+bc)).text();
  for(const text of ['Fiesta A','135.001','246.002'])assert.ok(eventPage.includes(text));
  assert.doesNotMatch(eventPage,/Fiesta B|Histórico A|comprobante\//);
  assert.ok((await(await read(history.url)).text()).includes('357.003'));
  assert.equal((await read(attachment(contact,fa))).status,200);
  assert.equal(await(await read(attachment(contact,own.file))).text(),'recibo');
  for(const [l,f] of [[event,fa],[contact,fb],[contact,other.file],[history,batch.file]])assert.equal((await read(attachment(l,f))).status,410);
  assert.equal((await read(event.url,{method:'POST'})).status,405);
  await run("UPDATE jac_reconciliation_payments SET annotation=json_set(annotation,'$.entrepreneur','Empresario B') WHERE id=?",own.p);
  assert.equal((await read(attachment(contact,own.file))).status,410);
  assert.ok(!(await(await read(contact.url)).text()).includes('135.001'));
  await manage('evento',b,{action:'revoke',linkId:contact.id});assert.equal((await read(contact.url)).status,200);
  await manage('empresario',ac,{action:'revoke',linkId:contact.id});
  assert.equal((await read(contact.url)).status,410);assert.equal((await read(attachment(contact,fa))).status,410);
  assert.equal((await read(event.url)).status,200);
  await run("UPDATE jac_crm_profile_shares SET expires_at='2000-01-01' WHERE id=?",event.id);assert.equal((await read(event.url)).status,410);
  // A contact can have more receipts across its events than a single show normally does.
  await run(`WITH RECURSIVE numbers(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM numbers WHERE n<160)
    INSERT INTO jac_notice_attachments(id,notice_id,file_key,filename,mime_type,size,state,expires_at)
    SELECT 'bulk-'||n,original.notice_id,'fixture/'||n,'recibo-'||n||'.pdf','application/pdf',9,'ready',''
    FROM numbers CROSS JOIN jac_notice_attachments original WHERE original.id=?`,fa.slice(2));
  const many=(await (await manage('empresario',ac)).json()).files.map(file=>file.id);
  assert.ok(many.length>150);
  const large=await create('empresario',ac,many);
  assert.equal(large.receipts,many.length);
  assert.equal((await read(large.url)).status,200);
  assert.equal((await read(attachment(large,other.file))).status,410);
  // Earlier invitations keep their own receipts and expiry. A bare name serves only its current publication.
  const legacy=await create('evento',a,[fa]);
  await run("UPDATE jac_crm_profile_shares SET kind='empresario',record_id=? WHERE id=?",ac,legacy.id);
  assert.equal((await read(legacy.url)).status,200);
  const publish={action:'create',linkId:randomUUID(),days:30,files:[],replaces:large.id};
  const update=await manage('empresario',ac,publish);assert.equal(update.status,200);
  const current=(await update.json()).link;
  assert.equal(current.url,large.url);assert.equal(current.days,30);
  assert.equal((await read(attachment(large,fa))).status,410);
  assert.equal((await read(attachment(legacy,fa))).status,200);
  const stale=await manage('empresario',ac,{...publish,linkId:randomUUID(),files:[fa]});assert.equal(stale.status,409);
  assert.equal((await manage('empresario',ac,{action:'create',linkId:large.id,days:7,files:many})).status,409);
  assert.equal((await read(attachment(current,fa))).status,410);
  assert.deepEqual((await (await manage('empresario',ac)).json()).links.map(l=>l.id).sort(),[current.id,legacy.id].sort());
  await run("UPDATE jac_crm_contacts SET name='Cambia de nombre' WHERE id=?",ac);
  assert.equal((await (await manage('empresario',ac)).json()).address,contact.url);
  assert.match(await(await read(contact.url)).text(),/Cambia de nombre/);
  await run("UPDATE jac_crm_profile_shares SET expires_at='2000-01-01' WHERE id=?",current.id);
  assert.equal((await read(contact.url)).status,410);assert.equal((await read(legacy.url)).status,200);
  const duplicates=[randomUUID(),randomUUID()];
  for(const id of duplicates)await run("INSERT INTO jac_crm_contacts(id,name,created_at,updated_at) VALUES(?,'  Pípe  Ácosta!  ','','')",id);
  const distinct=await Promise.all(duplicates.map(id=>create('empresario',id)));
  assert.deepEqual(distinct.map(l=>l.url).sort(),['/empresario/pipe-acosta-2/','/empresario/pipe-acosta/']);
  await manage('empresario',duplicates[0],{action:'revoke',linkId:distinct[0].id});
  assert.equal((await read(distinct[0].url)).status,410);assert.equal((await read(distinct[1].url)).status,200);
  assert.equal((await read(attachment(distinct[1],fa))).status,410);
  await run('UPDATE payroll_users SET active=0 WHERE id=?',owner);assert.equal((await read(history.url)).status,410);assert.equal((await read(distinct[1].url)).status,410);
 }finally{await close();}
});
