import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {setup,tokenV,tokenN,tokenC,tokenG} from './panel-fixture.mjs';
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const n=hash('supervisor-night'),guest=hash('guest');
const report='INFORMATIVO OPERACIONAL – TURNO DIURNO\nDATA: 31/12/2026\nPLANTÃO ÍMPAR\nFALTAS: 1\nANA TESTE ALVES\nFOLGAS: 0';
const submit=(call,text=report,requestId=crypto.randomUUID(),session=tokenV)=>call('submitReport',{month:'2026-12',text,requestId},session);
test('authenticated submission returns real counts and complete status, no outbound and no other shift',async()=>{
 const {call,state}=setup(),x=await submit(call);assert.equal(x.status,200,JSON.stringify(x.body));
 const s=x.body.submission;assert.equal(s.counts.FN,1);assert.equal(s.counts.P,1);assert.equal(s.guide.status.complete,true,JSON.stringify(s.guide));
 assert.equal(state().done['31-MANHA'].map[21],'FN');assert.equal(state().done['31-TARDE'].map[22],'P');assert.equal(state().done['31-NOITE'],undefined);assert.equal(state().done['31-MANHA'].source,'site');assert.deepEqual(state().freqChannels,{});
});
test('unknown name leaves real guided question and can be resolved on site',async()=>{
 const {call,state}=setup(),x=await submit(call,report.replace('ANA TESTE ALVES','ANA DESCONHECIDA'));
 assert.equal(x.status,200,JSON.stringify(x.body));const s=x.body.submission;assert.equal(s.guide.status.complete,false);assert.ok(s.guide.binding,JSON.stringify(s.guide));assert.ok(s.guide.options.length);
 const r=await call('guideOpen',{month:'2026-12',id:s.case.id,key:s.case.key});assert.equal(r.status,200,JSON.stringify(r.body));
 const g=r.body.guide;assert.ok(g.binding);
 const wrong=await call('guideReply',{month:'2026-12',id:s.case.id,key:s.case.key,binding:'stale',answer:g.options[0][0]});assert.equal(wrong.status,400);
 const answer=g.stage==='name'?'NOME: ANA TESTE ALVES':g.options[0][0];
 const next=await call('guideReply',{month:'2026-12',id:s.case.id,key:s.case.key,binding:g.binding,answer});assert.equal(next.status,200,JSON.stringify(next.body));assert.equal(next.body.guide.status.complete,true,JSON.stringify(next.body.guide));assert.equal(next.body.guide.status.open,0);assert.equal(state().done['31-MANHA'].map[21],'FN');assert.deepEqual(state().freqChannels,{});
});
test('request retry is idempotent and changed contents cannot reuse request ID',async()=>{
 const {call,state}=setup(),key=crypto.randomUUID();const a=await submit(call,report,key);assert.equal(a.status,200);
 const before=JSON.stringify(state());const b=await submit(call,report,key);assert.equal(b.status,200,JSON.stringify(b.body));assert.equal(b.body.submission.duplicate,true);assert.equal(JSON.stringify(state()),before);
 const c=await submit(call,report+'\nExtra',key);assert.equal(c.status,400);assert.equal(JSON.stringify(state()),before)
});
test('reject visitors, invalid session, no session, wrong shift and invalid month without mutating records',async()=>{
 const {call,state}=setup(),before=JSON.stringify(state().done);
 for(const t of [tokenG,'e'.repeat(64),null,tokenN]){const r=await submit(call,report,crypto.randomUUID(),t);assert.equal(r.status,400,JSON.stringify(r.body));}
 const wrong=await call('submitReport',{month:'2026-11',text:report,requestId:crypto.randomUUID()});assert.equal(wrong.status,400);
 assert.equal(JSON.stringify(state().done),before);
});
test('coordination-only invitation for registered people, single use and correct role',async()=>{
 const {call,state}=setup();
 assert.equal((await call('panelInvite',{id:n},tokenV)).status,400);assert.equal((await call('panelInvite',{id:guest},tokenC)).status,400);
 const a=await call('panelInvite',{id:n},tokenC);assert.equal(a.status,200,JSON.stringify(a.body));const ticket=a.body.invite.url.split('#acesso=')[1];assert.equal(state().codes[hash(ticket)].who,n);assert.ok(!JSON.stringify(state()).includes(ticket));
 const b=await call('panelRedeem',{ticket},null);assert.equal(b.status,200);assert.equal(state().sessions[hash(b.body.token)].who,n);
 const profile=await call('panelCheck',{},b.body.token);assert.equal(profile.body.role,'SUPERVISAO');assert.equal((await call('panelRedeem',{ticket},null)).status,400);
});
test('Victor-type registered day supervisor opens previous WhatsApp receipt and resolves without resending; night isolated',async()=>{
 const from='15550000011',night='15550000012',day=hash(from),nightId=hash(night),{call,runtime,state}=setup({dayNumber:from,dayName:'Victor Galeão',nightNumber:night,nightName:'Socorro Teste'});
 const unknown=report.replace('ANA TESTE ALVES','ANA DESCONHECIDA');const stamp=Date.now()/1000|0;
 const reply=await runtime.message(from,'wa-demo-1',unknown,stamp,null,'official');assert.match(reply,/Registros seguros lançados/);
 const nightReport=report.replace('DIURNO','NOTURNO').replace('ANA TESTE ALVES','MARIA DESCONHECIDA');
 await runtime.message(night,'wa-demo-2',nightReport,stamp,null,'official');
 const before=JSON.stringify(state().done),d=await call('read',{},tokenV),n=await call('read',{},tokenN),c=await call('read',{},tokenC);
 assert.equal(d.body.myReceipts.length,1);assert.equal(d.body.myReceipts[0].case.id,day);assert.equal(n.body.myReceipts.length,1);assert.equal(n.body.myReceipts[0].case.id,nightId);
 assert.equal(d.body.guideCases.every(g=>g.id===day),true);assert.equal(n.body.guideCases.every(g=>g.id===nightId),true);assert.equal(c.body.guideCases.length,2);assert.equal(JSON.stringify(state().done),before);
 assert.equal((await call('guideOpen',{month:'2026-12',id:nightId,key:'31|NOITE'},tokenV)).status,400);
 const a=await call('guideOpen',{month:'2026-12',id:day,key:'31|DIA'},tokenV);assert.equal(a.status,200,JSON.stringify(a.body));
 const result=await call('guideReply',{month:'2026-12',id:day,key:'31|DIA',binding:a.body.guide.binding,answer:'NOME: ANA TESTE ALVES'},tokenV);assert.equal(result.status,200);assert.equal(result.body.guide.status.complete,true);assert.equal(state().done['31-MANHA'].map[21],'FN');
});
test('cross-channel identical report has one audit receipt; a genuine complement is processed',async()=>{
 const from='15550000011',stamp=Date.now()/1000|0;
 for(const first of ['site','whatsapp']){
  const {runtime,call,state}=setup({dayNumber:from,dayName:'Victor Galeão'});
  if(first==='site')assert.equal((await submit(call)).status,200);else assert.match(await runtime.message(from,'test-1',report,stamp,null,'official'),/Registros seguros/);
  const before=JSON.stringify(state().done);
  if(first==='site')assert.match(await runtime.message(from,'test-2',report,stamp,null,'official'),/Registros seguros/);else assert.equal((await submit(call)).body.submission.duplicate,true);
  assert.equal(JSON.stringify(state().done),before);assert.equal(state().audit.filter(x=>x.action==='Informativo automático').length,1);
  const complement=report.replace('FOLGAS: 0','FOLGAS: 1\nJOAO TESTE LIMA');assert.equal((await submit(call,complement)).status,200);assert.equal(state().done['31-TARDE'].map[22],'FO');assert.equal(state().audit.filter(x=>x.action==='Informativo automático').length,2);
 }
});
