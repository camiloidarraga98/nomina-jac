import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {startAttendancePilot} from '../scripts/attendance-pilot.mjs';
import {agendaDate} from '../lib/calendar-core.ts';

test('historial CRM opcional, paginado y separado de las cuentas vigentes',async()=>{
  const f=await startAttendancePilot({enabled:false});
  try{
    const {db,origin}=f,token=randomBytes(32).toString('base64url');
    const headers={Cookie:'jac_session='+token};
    await db.prepare("INSERT INTO payroll_users(id,username,email,name,password_hash,permissions,created_at,updated_at) VALUES('crmtest','crmtest','crm@example.invalid','CRM','x','[\"administrator\"]','','')").run();
    await db.prepare("INSERT INTO payroll_sessions(id,user_id,user_version,expires_at,persistent) VALUES(?,'crmtest',1,'',1)").bind(createHash('sha256').update(token).digest('hex')).run();
    const today=agendaDate(),day=offset=>{const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);};
    async function insert(title,date,{state='present',status='active',city='Cali',promoter='Organizador',paid=2000}={}){
      const id=randomUUID();
      await db.prepare('INSERT INTO jac_crm_shows(id,calendar_id,event_id,title,municipality,entrepreneur,show_date,source_state,status,sale_cents,paid_cents,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,10000,?,?,?)')
        .bind(id,'c',id,title,city,promoter,date,state,status,paid,'','').run();
      return id;
    }
    const todayId=await insert('Hoy',today), future=await insert('Futuro',day(1)), past=await insert('Concierto Único',day(-1),{city:'Bogotá',promoter:'Muñoz',paid:3000});
    await insert('Omitido',day(-1),{status:'ignored'});
    await insert('Eliminado',day(-1),{state:'deleted'});
    for(let i=0;i<26;i++)await insert('Anterior '+i,day(-400));
    const api=origin+'/api/crm/history';
    const lookup=(params={},opts={})=>fetch(api+'?'+new URLSearchParams(params),{headers,...opts});
    const current=async()=>(await (await fetch(origin+'/api/crm?month='+today.slice(0,7),{headers})).json()).shows;
    const before=await current();
    assert.deepEqual(new Set(before.map(s=>s.id)),new Set([todayId,future]));
    assert.equal((await lookup({},{headers:{}})).status,401);
    assert.equal((await lookup({},{method:'POST'})).status,405);
    assert.equal((await lookup({cursor:'bad'})).status,400);
    const response=await lookup();
    assert.equal(response.status,200);assert.match(response.headers.get('Cache-Control'),/no-store/);
    const first=await response.json();
    assert.equal(first.shows[0].id,past);assert.equal(first.shows[0].paid,30);assert.equal(first.shows[0].balance,70);
    assert.equal(first.shows.length,25);
    const second=await (await lookup({cursor:first.next})).json();
    assert.equal(second.next,null);assert.equal(second.shows.length,2);
    const all=[...first.shows,...second.shows];
    assert.equal(new Set(all.map(s=>s.id)).size,27);
    assert.ok(all.every(s=>s.showDate<today&&s.status==='active'&&s.sourceState!=='deleted'));
    for(const q of ['bogota','muñoz','unico']){
      assert.deepEqual((await (await lookup({q})).json()).shows.map(s=>s.id),[past]);
    }
    assert.deepEqual((await (await lookup({q:'%'})).json()).shows,[]);
    assert.equal((await (await lookup({q:'omitido',ignored:'1'})).json()).shows.length,1);
    assert.deepEqual(await current(),before);

    const finished=await insert('Gira anterior',day(-52),{paid:0});
    await db.prepare('UPDATE jac_crm_shows SET sale_cents=6000000000 WHERE id=?').bind(finished).run();
    await insert('Gira cancelada',day(-52),{status:'cancelled'});
    const unpriced=await insert('Gira sin precio',day(-52));
    await db.prepare('UPDATE jac_crm_shows SET sale_cents=NULL WHERE id=?').bind(unpriced).run();
    await insert('Gira eliminándose',day(-52),{state:'deleting'});
    const findPayable=()=>lookup({q:'gira',payable:'1'}).then(r=>r.json());
    assert.deepEqual((await findPayable()).shows.map(s=>s.id),[finished]);
    assert.equal((await lookup({payable:'x'})).status,400);
    const pdf=Buffer.from('%PDF-1.4\nComprobante ficticio\n%%EOF');
    const record={id:randomUUID(),showId:finished,amount:20_000_000,paymentDate:today,note:'',files:[{filename:'Prueba.pdf',data:pdf.toString('base64')}]};
    const pay=()=>fetch(origin+'/api/crm',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({action:'addPayment',record})});
    for(let i=0;i<2;i++){
      const posted=await pay();assert.equal(posted.status,200,await posted.text());
    }
    const account=await (await fetch(origin+'/api/crm?id='+finished,{headers})).json();
    assert.equal(account.show.showDate,day(-52));assert.equal(account.show.paid,20_000_000);assert.equal(account.show.balance,40_000_000);
    assert.equal(account.payments.length,1);assert.equal(account.payments[0].paymentDate,today);
    const receipt=await fetch(origin+'/api/crm/file?id='+record.id+'&file='+account.payments[0].files[0].id,{headers});
    assert.equal(receipt.status,200);assert.deepEqual(Buffer.from(await receipt.arrayBuffer()),pdf);
    assert.equal((await findPayable()).shows[0].balance,account.show.balance);
    assert.deepEqual(await current(),before);
    await db.prepare("UPDATE payroll_users SET permissions='[]' WHERE id='crmtest'").run();
    assert.equal((await lookup()).status,403);
  } finally {await f.close();}
});
