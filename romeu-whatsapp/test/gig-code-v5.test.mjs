import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup,tokenV,tokenN,tokenC,origin} from './panel-fixture.mjs';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex'),day='5500000000001',night='5500000000002',fixed=Date.parse('2026-12-31T14:00:00Z');
const fsetup=()=>setup({dayNumber:day,nightNumber:night});
const issue=async(f,phone=day)=>{const r=await f.call('panelCodeCreate',{id:hash(phone)},tokenC);assert.equal(r.status,200);assert.match(r.body.deviceCode.code,/^[0-9]{6}$/);return r.body.deviceCode};
const redeem=(f,phone,code)=>f.call('panelCodeRedeem',{phone,code},null);
const wrong=code=>code==='000000'?'000001':'000000';
test('coordination generates individual codes, one common link, and no plaintext code in database or read payload',async()=>{
 const f=fsetup(),a=await issue(f,day),b=await issue(f,night);assert.equal(a.url,b.url);assert.notEqual(a.code,b.code);
 assert.equal(a.expires,fixed+86400000);assert.equal(f.state().deviceCodes[hash(day)].digest.length,64);assert.equal(f.state().deviceCodes[hash(day)].code,undefined);
 const read=await f.call('read',{},tokenC);assert.equal(read.body.accessCodes[hash(day)].locked,false);assert.deepEqual(Object.keys(read.body.accessCodes[hash(day)]).sort(),['expires','locked']);assert.equal(read.body.deviceCodes,undefined);
});
test('only coordination can issue codes for an authorized non-visitor',async()=>{
 const f=fsetup();assert.equal((await f.call('panelCodeCreate',{id:hash(day)},tokenV)).status,400);
 assert.equal((await f.call('panelCodeCreate',{id:hash('not-registered')},tokenC)).status,400);
 await f.call('panelRole',{id:hash(night),role:'VISITANTE'},tokenC);assert.equal((await f.call('panelCodeCreate',{id:hash(night)},tokenC)).status,400);
});
test('phone plus matching code activates only that contact; single use and old session revoked',async()=>{
 const f=fsetup(),a=await issue(f),b=await issue(f,night);
 const cross=await redeem(f,night,a.code);assert.equal(cross.body.ok,false);
 const r=await redeem(f,day.slice(2),a.code);assert.equal(r.body.ok,true);assert.equal(r.body.maxAge,30*86400);
 assert.equal((await f.call('panelCheck',{},r.body.token)).body.name,'Supervisora Teste');assert.equal((await f.call('panelCheck',{},tokenV)).body.ok,false);
 assert.equal((await redeem(f,day,a.code)).body.ok,false);assert.equal((await redeem(f,night,b.code)).body.ok,true);
});
test('five bad guesses lock the code; generating a new one clears the lock and replaces previous code',async()=>{
 const f=fsetup(),a=await issue(f);for(let i=0;i<5;i++)assert.equal((await redeem(f,day,wrong(a.code))).body.ok,false);
 assert.equal(f.state().deviceCodes[hash(day)].attempts,5);assert.equal((await redeem(f,day,a.code)).body.ok,false);
 const b=await issue(f);assert.notEqual(a.code,b.code);
 assert.equal((await redeem(f,day,a.code)).body.ok,false);assert.equal((await redeem(f,day,b.code)).body.ok,true);
});
test('expiry, visitor demotion and device revocation invalidate codes while preserving the roster',async()=>{
 const f=fsetup(),a=await issue(f);f.state().deviceCodes[hash(day)].exp=fixed-1;assert.equal((await redeem(f,day,a.code)).body.ok,false);
 const b=await issue(f);await f.call('panelRole',{id:hash(day),role:'VISITANTE'},tokenC);await f.call('panelRole',{id:hash(day),role:'SUPERVISAO'},tokenC);assert.equal((await redeem(f,day,b.code)).body.ok,false);
 const c=await issue(f);await f.call('panelRevoke',{id:hash(day)},tokenC);assert.equal((await redeem(f,day,c.code)).body.ok,false);assert.ok(f.state().people[hash(day)]);
});
test('individual supervisory device exposes only own shift and cannot invoke broad legacy editing tools',async()=>{
 const f=fsetup(),a=await issue(f),r=await redeem(f,day,a.code),token=r.body.token;
 const read=await f.call('read',{},token);assert.equal(read.status,200);assert.deepEqual(read.body.rows.map(x=>x.id),[21,22]);
 assert.deepEqual(read.body.profile.permissions.sort(),['guideOpen','guideReply','read','submitReport']);
 assert.deepEqual(Object.keys(read.body.people),[hash(day)]);assert.equal(read.body.audit.length,0);
 assert.equal((await f.call('edit',{id:23,turn:'MANHA',parity:'IMPAR'},token)).status,400);
 assert.equal(f.state().rows.find(x=>x.id===23).turn,'NOITE');
 const other=await issue(f,night),n=await redeem(f,night,other.code),nr=await f.call('read',{},n.body.token);assert.deepEqual(nr.body.rows.map(x=>x.id),[23]);
 assert.equal((await f.call('read',{},tokenC)).body.rows.length,3);
});
