import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {setup,tokenV,tokenN} from './panel-fixture.mjs';
const report='INFORMATIVO OPERACIONAL – TURNO DIURNO\nDATA: 31/12/2026\nPLANTÃO ÍMPAR\nFALTAS: 1\nANA DESCONHECIDA\nFOLGAS: 0';
const post=(f)=>f.call('submitReport',{month:'2026-12',text:report,requestId:crypto.randomUUID()});
const ref=(active=true)=>({month:'2026-12',statusDate:'2026-12-31',rows:[{name:'ANA DESCONHECIDA',mat:'123456',job:'ASG',scale:'12X36',turn:'MANHA',status:active?'NORMAL':'DESLIGADO',active,admitted:'2026-11-01'}]});
test('SRA alias with stable registration links the existing worker automatically, preserving supervisor absence',async()=>{
 const f=setup();f.state().rows[0].mat='123456';f.state().referencePeople=ref();
 const r=await post(f);assert.equal(r.status,200);assert.equal(r.body.submission.guide.status.complete,true,JSON.stringify(r.body.submission.guide));
 assert.equal(f.state().done['31-MANHA'].map[21],'FN');assert.equal(f.state().done['31-NOITE'],undefined);
});
test('prior effective identity linked by stable registration resolves name before asking',async()=>{
 const f=setup();f.state().rows[0].mat='123456';f.state().archives['2026-11']={rows:[{id:19,mat:'123456',name:'ANA DESCONHECIDA'}],aliases:{}};
 const r=await post(f);assert.equal(r.status,200);assert.equal(r.body.submission.guide.status.complete,true,JSON.stringify(r.body.submission.guide));
 assert.equal(f.state().done['31-MANHA'].map[21],'FN');
});
test('late SRA import resolves an open identity before displaying a question',async()=>{
 const f=setup();f.state().rows[0].mat='123456';
 const r=await post(f);assert.equal(r.body.submission.guide.status.complete,false);
 f.state().referencePeople=ref();const c=r.body.submission.case;
 const o=await f.call('guideOpen',{month:'2026-12',id:c.id,key:c.key});assert.equal(o.status,200);assert.equal(o.body.guide.status.complete,true,JSON.stringify(o.body.guide));assert.equal(f.state().done['31-MANHA'].map[21],'FN');
});
test('inactive SRA does not auto-link, lookup suggestions exclude the opposite shift and expose only safe display fields',async()=>{
 const f=setup();f.state().rows[0].mat='123456';f.state().rows[0].job='ASG';f.state().rows[2].name='ANA NOTURNA COSTA';f.state().referencePeople=ref(false);
 const r=await post(f);assert.equal(r.status,200);const g=r.body.submission.guide;
 assert.equal(g.status.complete,false);assert.equal(g.lookup.reported,'ANA DESCONHECIDA');assert.equal(g.lookup.occurrence,'falta');assert.equal(g.lookup.suggestions.length,1);assert.equal(g.lookup.suggestions[0].name,'ANA TESTE ALVES');assert.equal(g.lookup.suggestions[0].job,'ASG');assert.equal('mat' in g.lookup.suggestions[0],false);
 assert.deepEqual(g.lookup.turns,['MANHA','TARDE']);assert.equal(f.state().done['31-NOITE'],undefined);
 const c=r.body.submission.case;assert.equal((await f.call('guideOpen',{month:'2026-12',id:c.id,key:c.key},tokenN)).status,400);
});
test('cross-source disagreement remains a real question rather than selecting a homonym',async()=>{
 const f=setup();f.state().rows[0].mat='123456';f.state().rows[1].mat='987654';f.state().referencePeople=ref();f.state().archives['2026-11']={rows:[{id:19,mat:'987654',name:'ANA DESCONHECIDA'}],aliases:{}};
 const r=await post(f);assert.equal(r.body.submission.guide.status.complete,false);assert.equal(f.state().done['31-MANHA'],undefined);assert.equal(f.state().done['31-TARDE'],undefined);
});
