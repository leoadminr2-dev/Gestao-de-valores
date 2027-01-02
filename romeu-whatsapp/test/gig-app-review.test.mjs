import test from 'node:test';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {setup,tokenN,tokenV,tokenC} from './panel-fixture.mjs';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const dayReport='INFORMATIVO OPERACIONAL – TURNO DIURNO\nDATA: 31/12/2026\nPLANTÃO ÍMPAR\nFALTAS: 1\nANA TESTE ALVES\nFOLGAS: 0';
const nightReport=dayReport.replace('DIURNO','NOTURNO').replace('ANA TESTE ALVES','MARIA TESTE COSTA');
const post=(call,text,month='2026-12',token=tokenV)=>call('submitReport',{month,text,requestId:crypto.randomUUID()},token);
test('January not imported blocks submissions without touching December archive or data',async()=>{
 const archive={month:'2026-12',rows:[{id:21,days:['P','FO']}],done:{'31-MANHA':{map:{21:'P'}}}};
 const {call,state}=setup({override:{month:'2027-01',roll:true,archives:{'2026-12':archive}}});
 const before=JSON.stringify(state());
 const r=await post(call,dayReport.replace('31/12/2026','02/01/2027').replace('ÍMPAR','PAR'),'2027-01');
 assert.equal(r.status,400);assert.equal(JSON.stringify(state()),before);
});
test('night supervisor posts and resolves only own physical shift',async()=>{
 const {call,state}=setup();const r=await post(call,nightReport,'2026-12',tokenN);
 assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.submission.guide.status.complete,true);
 assert.equal(state().done['31-NOITE'].map[23],'FN');assert.equal(state().done['31-MANHA'],undefined);
 const own=await call('read',{},tokenN);assert.equal(own.body.myReceipts.length,1);assert.equal(own.body.myReceipts[0].scope,'NOITE');
 const day=await call('read',{},tokenV);assert.equal(day.body.myReceipts.length,0);
});
test('expired and revoked session cannot write attendance',async()=>{
 for(const mode of ['expired','revoked']){
  const {call,state}=setup();const before=JSON.stringify(state().done);
  if(mode==='revoked')assert.equal((await call('panelLogout',{},tokenV)).status,200);
  else state().sessions[hash(tokenV)].exp=1;
  const r=await post(call,dayReport);assert.equal(r.status,400);assert.equal(JSON.stringify(state().done),before);
 }
});
test('one-time leadership invite points to app, redemption cannot be reused',async()=>{
 const {call}=setup();const x=await call('panelInvite',{id:hash('supervisor-night')},tokenC);assert.equal(x.status,200);
 const u=new URL(x.body.invite.url);assert.equal(u.searchParams.get('app'),'1');const ticket=new URLSearchParams(u.hash.slice(1)).get('acesso');
 assert.equal((await call('panelRedeem',{ticket},null)).status,200);assert.equal((await call('panelRedeem',{ticket},null)).status,400);
});
