import test from 'node:test';import assert from 'node:assert/strict';import crypto from 'node:crypto';import {setup,tokenV,tokenN,tokenC,tokenG} from './panel-fixture.mjs';
const day='INFORMATIVO OPERACIONAL – TURNO DIURNO\nDATA: 31/12/2026\nPLANTÃO ÍMPAR\nFALTAS: 1\nANA TESTE ALVES\nFOLGAS: 0';
const night=day.replace('DIURNO','NOTURNO').replace('ANA TESTE ALVES','MARIA TESTE COSTA');
const send=(f,text,scope,tok,id=crypto.randomUUID())=>f.call('submitReport',{month:'2026-12',text,scope,requestId:id},tok);
test('owner and registered coordination can forward with the shift inferred from the report; receipts are explicitly attributable',async()=>{
 for(const token of [null,tokenC]){
  const f=setup();const role=await f.call('read',{},token);assert.ok(role.body.profile.permissions.includes('submitReport'));
  const r=await send(f,day,undefined,token);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.submission.guide.status.complete,true);
  assert.equal(f.state().done['31-MANHA'].map[21],'FN');assert.equal(f.state().done['31-NOITE'],undefined);
  assert.match(f.state().done['31-MANHA'].by,/Coordenação/);
  const entries=f.state().audit.filter(x=>x.action==='Informativo automático');assert.equal(entries.length,1);assert.equal(entries[0].forwardedByCoord,true);assert.equal(entries[0].actorRole,'COORDENACAO');
  const own=await f.call('read',{},token);assert.equal(own.body.myReceipts.length,1);assert.equal(own.body.myReceipts[0].scope,'DIA');
  assert.equal((await f.call('read',{},tokenV)).body.myReceipts.length,0);
 }
});
test('coordination can forward night but cannot use a contradictory physical shift; visitors denied',async()=>{
 const f=setup();
 assert.equal((await send(f,night,'DIA',null)).status,400);assert.equal((await send(f,day.replace(' – TURNO DIURNO',''),undefined,tokenC)).status,400);assert.equal((await send(f,day,'DIA',tokenG)).status,400);assert.deepEqual(f.state().done,{});
 const r=await send(f,night,undefined,tokenC);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(f.state().done['31-NOITE'].map[23],'FN');assert.equal(f.state().done['31-MANHA'],undefined);
});
test('coordination forwards an already received report without doubling attendance or impersonating sender, repeat remains idempotent',async()=>{
 const f=setup();const a=await send(f,day,undefined,tokenV);assert.equal(a.status,200);const before=JSON.stringify(f.state().done),id=crypto.randomUUID();
 const b=await send(f,day,'DIA',null,id);assert.equal(b.status,200,JSON.stringify(b.body));assert.equal(b.body.submission.duplicate,true);assert.equal(b.body.submission.case.id,a.body.submission.case.id);assert.equal(JSON.stringify(f.state().done),before);
 const retry=await send(f,day,'DIA',null,id);assert.equal(retry.body.submission.case.id,a.body.submission.case.id);assert.equal(f.state().audit.filter(x=>x.action==='Informativo automático').length,1);
});
test('owner forwarding cannot bypass missing monthly base, no frequency/archive writes',async()=>{
 const f=setup({override:{month:'2027-01',roll:true,archives:{'2026-12':{rows:[],done:{}}}}});const before=JSON.stringify(f.state());
 const r=await f.call('submitReport',{month:'2027-01',text:day.replace('31/12/2026','01/01/2027'),scope:'DIA',requestId:crypto.randomUUID()},null);
 assert.equal(r.status,400);assert.equal(JSON.stringify(f.state()),before);
});
test('coordination resolves forwarded real divergence in its own case without assigning it to named supervisor',async()=>{
 const f=setup(),a=await send(f,day.replace('ANA TESTE ALVES','ANA DESCONHECIDA'),'DIA',tokenC);
 assert.equal(a.status,200);const c=a.body.submission.case;assert.equal(a.body.submission.guide.status.complete,false);
 const g=await f.call('guideOpen',{month:'2026-12',id:c.id,key:c.key},tokenC);assert.equal(g.status,200);
 const reply=await f.call('guideReply',{month:'2026-12',id:c.id,key:c.key,binding:g.body.guide.binding,answer:'NOME: ANA TESTE ALVES'},tokenC);
 assert.equal(reply.status,200);assert.equal(reply.body.guide.status.complete,true);assert.equal(f.state().done['31-MANHA'].map[21],'FN');
 assert.equal((await f.call('guideOpen',{month:'2026-12',id:c.id,key:c.key},tokenV)).status,400);
});

test('recognizes real-world headings with TURNO DA NOITE and shift hours, rejects mixed or missing evidence without writes',async()=>{
 for(const heading of ['INFORMATIVO OPERACIONAL – TURNO DA NOITE','INFORMATIVO OPERACIONAL – 18:00 às 06:00','INFORMATIVO OPERACIONAL\nHORÁRIO: 18h às 06h','INFORMATIVO OPERACIONAL\nSUPERVISORA: Supervisor Noturno']){
  const f=setup(),raw=night.replace('INFORMATIVO OPERACIONAL – TURNO NOTURNO',heading);
  const r=await send(f,raw,undefined,tokenC);assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.submission.case.scope,'NOITE');
 }
 const f=setup(),before=JSON.stringify(f.state());
 for(const raw of [day+'\n'+night,day.replace(' – TURNO DIURNO','')+'\nOBS: apoio 06:00 às 18:00',day+'\nSUPERVISORA: Supervisor Noturno']){
  const r=await send(f,raw,undefined,tokenC);assert.equal(r.status,400,JSON.stringify(r.body));assert.equal(JSON.stringify(f.state()),before);
 }
});
test('supervisor still cannot submit an opposite shift even with colloquial heading',async()=>{
 const f=setup(),before=JSON.stringify(f.state());const r=await send(f,night.replace('TURNO NOTURNO','TURNO DA NOITE'),undefined,tokenV);assert.equal(r.status,400);assert.equal(JSON.stringify(f.state()),before);
});
