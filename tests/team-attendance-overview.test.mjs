import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { startAttendancePilot } from '../scripts/attendance-pilot.mjs';

test('el resumen empareja movimientos efectivos por persona, incluso fuera de la primera página y al cruzar medianoche', async t => {
  const f = await startAttendancePilot({enabled:false});
  t.after(() => f.close());
  const admin = randomUUID(), token = randomBytes(32).toString('base64url');
  const session = createHash('sha256').update(token).digest('hex');
  await f.db.prepare("INSERT INTO payroll_users(id,username,email,name,password_hash,permissions,created_at,updated_at) VALUES(?,?,?,'Test','fixture','[\"administrator\"]','','')")
    .bind(admin,admin,admin+'@example.invalid').run();
  await f.db.prepare("INSERT INTO payroll_sessions(id,user_id,user_version,expires_at,persistent) VALUES(?,?,1,'',1)").bind(session,admin).run();
  const read = (query, headers={Authorization:'Bearer '+token}) => fetch(f.origin+'/api/team-attendance/admin?'+query,{headers});
  assert.equal((await read('view=overview',{})).status,401);
  const initial = await read('view=overview');
  assert.match(initial.headers.get('cache-control'), /no-store/);
  const empty = await initial.json();
  assert.deepEqual(empty.people,[]);
  const midnight = Date.parse(empty.day+'T00:00:00-05:00');
  const minute = 60000, hour = 60*minute;
  const at = (days, mins) => new Date(midnight+days*24*hour+mins*minute).toISOString();
  const [open,closed,orphan,busy,unused,retired] = Array.from({length:6},()=>randomUUID());
  const people = [open,closed,orphan,busy,unused,retired];
  await f.db.batch(people.map((id,i)=>f.db.prepare('INSERT INTO jac_attendance_people(id,code,name,created_by) VALUES(?,?,?,?)')
    .bind(id,'T-'+i,'Persona de prueba '+i,admin)));
  const device = randomUUID(), enrollment = randomUUID();
  await f.db.prepare("INSERT INTO jac_attendance_devices(id,name,secret_hash,created_by) VALUES(?,'Test','fixture',?)").bind(device,admin).run();
  await f.db.prepare("INSERT INTO jac_attendance_enrollments(id,employee,device,revision,enrolled_by,public_key,created_at) VALUES(?,?,?,1,?,'fixture',?)").bind(enrollment,open,device,admin,at(-12,0)).run();
  const entries = [];
  const mark = (employee,move,time,photo=false) => {
    const id = randomUUID();
    entries.push(f.db.prepare('INSERT INTO jac_attendance_records(id,employee,movement,occurred_at,received_at,device,enrollment,photo_jpeg,supervisor,reason) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .bind(id,employee,move,time,empty.asOf,photo?device:null,photo?enrollment:null,photo?new Uint8Array([255,216,255,217]).buffer:null,photo?null:admin,photo?null:'Prueba'));
    return id;
  };
  mark(open,'entry',at(-8,12*60));
  const portrait=mark(open,'entry',at(-1,18*60),true);
  mark(open,'exit',at(1,0));
  mark(closed,'entry',at(-7,22*60)); mark(closed,'exit',at(-6,2*60)); // 4 h, closed inside range
  mark(closed,'entry',at(-4,8*60)); mark(closed,'entry',at(-4,8*60+2));
  const corrected=mark(closed,'exit',at(-4,17*60)); mark(closed,'exit',at(-4,17*60+1));
  mark(closed,'entry',at(-1,22*60));
  const todayEnd = Math.min(12,Math.floor((Date.parse(empty.asOf)-midnight)/minute));
  mark(closed,'exit',at(0,todayEnd));
  mark(orphan,'exit',at(0,0));
  for(let i=0;i<30;i++){mark(busy,'entry',at(-1,2*i));mark(busy,'exit',at(-1,2*i+1));}
  mark(retired,'entry',at(-1,0));
  await f.db.batch(entries.reverse()); // receipt order differs from the effective timeline
  await f.db.prepare('UPDATE jac_attendance_people SET removed_code=code,code=id,active=0 WHERE id=?').bind(retired).run();
  for(const [revision,mins] of [[1,16*60],[2,15*60]]){
    await f.db.prepare("INSERT INTO jac_attendance_reviews(id,record,revision,movement,occurred_at,reason,supervisor,reviewed_at) VALUES(?,?,?,'exit',?,'Prueba',?,?)")
      .bind(randomUUID(),corrected,revision,at(-4,mins),admin,empty.asOf).run();
  }
  const snapshot=await (await read('view=overview')).json();
  const get=id=>snapshot.people.find(p=>p.id===id);
  assert.equal(get(retired),undefined);
  assert.deepEqual(get(open).shifts,[{entryAt:at(-8,12*60),exitAt:null}]);
  assert.equal(get(open).photoVersion,0);
  assert.equal(get(open).closedCount,0);
  assert.equal(get(open).lastAt,at(-1,18*60));
  assert.equal(get(closed).closedCount,3);
  assert.equal(get(closed).totalMs,13*hour+todayEnd*minute);
  assert.equal(get(closed).todayMs,todayEnd*minute);
  assert.equal(get(closed).closedToday,1);
  assert.equal(get(closed).shifts[1].exitAt,at(-4,15*60));
  assert.equal(get(orphan).lastAt,at(0,0));
  assert.equal(get(orphan).closedCount,0);
  assert.equal(get(busy).closedCount,30);
  assert.equal(get(busy).totalMs,30*minute);
  assert.equal(get(busy).shifts.length,12);
  assert.deepEqual(get(unused).shifts,[]);
  assert.equal(get(unused).photoVersion,0);
  assert.equal(snapshot.devices[0].lastAt,at(-1,18*60));
  assert.equal((await (await read('employee='+busy)).json()).records.length,50);
  await t.test('la foto de perfil se elige al crear o editar y cada marcación conserva su propia imagen', async () => {
    const fixture = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z';
    const edit = (payload, headers={Authorization:'Bearer '+token}) => fetch(f.origin+'/api/team-attendance/admin', {
      method:'POST', headers:{...headers,'Content-Type':'application/json'}, body:JSON.stringify(payload)
    });
    const profile = (id, version) => read('profilePhoto='+id+'&version='+version);
    const observed = async key => (await (await read(key)).json()).jpeg;
    const verification = await observed('photo='+portrait);
    const person = {action:'person',name:'Nueva persona',code:'FOTO',id:randomUUID(),portrait:fixture};
    assert.equal((await edit({...person,portrait:'invalidjpeg'})).status,400);
    assert.equal((await edit(person)).status,200);
    assert.equal((await edit(person)).status,200);
    assert.equal((await (await profile(person.id,1)).json()).jpeg,fixture);
    assert.equal((await profile(open,1)).status,404);
    const update = {action:'setProfilePhoto',employee:open,version:0,portrait:fixture};
    assert.equal((await edit(update,{})).status,401);
    assert.equal((await edit(update)).status,200);
    assert.equal((await edit(update)).status,200);
    const replacement = Buffer.concat([Buffer.from([255,216,255,254,0,3,65]),Buffer.from(fixture,'base64').subarray(2)]).toString('base64');
    assert.equal((await edit({...update,portrait:replacement})).status,409);
    assert.equal((await edit({...update,version:1,portrait:replacement})).status,200);
    assert.equal((await profile(open,1)).status,404);
    assert.equal((await (await profile(open,2)).json()).jpeg,replacement);
    assert.equal(await observed('photo='+portrait),verification);
    assert.notEqual(verification,replacement);
    assert.equal((await (await read('view=overview')).json()).people.find(p=>p.id===open).photoVersion,2);
    assert.equal((await edit({action:'removePerson',employee:open,revision:1})).status,200);
    assert.equal((await profile(open,2)).status,404);
    assert.equal(await observed('photo='+portrait),verification);
    assert.equal((await read('profilePhoto='+person.id+'&version=1',{})).status,401);
    await f.db.prepare("UPDATE payroll_users SET permissions='[]' WHERE id=?").bind(admin).run();
    assert.equal((await profile(person.id,1)).status,403);
  });
  assert.equal((await read('view=overview')).status,403);
  assert.equal((await read('photo='+portrait)).status,403);
});
