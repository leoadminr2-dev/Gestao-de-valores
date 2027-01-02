import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setup,tokenV,tokenN,tokenC,origin} from './panel-fixture.mjs';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const day=86400000;
const fixed=Date.parse('2026-12-31T14:00:00Z');
const night=hash('supervisor-night');
async function invite(f){const r=await f.call('panelInvite',{id:night},tokenC);assert.equal(r.status,200);return new URL(r.body.invite.url)}
async function activate(f){const ticket=new URLSearchParams((await invite(f)).hash.slice(1)).get('acesso');const r=await f.call('panelRedeem',{ticket},null);assert.equal(r.status,200);return {token:r.body.token,age:r.body.maxAge,ticket}}
test('individual invitation persists 24h and cannot be used twice; session is an opaque 30-day device token',async()=>{
 const f=setup(),u=await invite(f),ticket=new URLSearchParams(u.hash.slice(1)).get('acesso');
 assert.equal(u.pathname,'/ativar');assert.equal(f.state().codes[hash(ticket)].exp,fixed+day);
 const r=await f.call('panelRedeem',{ticket},null);assert.equal(r.status,200);assert.equal(r.body.maxAge,30*86400);
 assert.equal(f.state().sessions[hash(r.body.token)].absoluteExp,fixed+90*day);assert.ok(!JSON.stringify(f.state()).includes(r.body.token));
 assert.equal((await f.call('panelRedeem',{ticket},null)).status,400);
});
test('active device renews after use, never past 90-day absolute limit, legacy sessions unchanged',async()=>{
 const f=setup(),{token}=await activate(f);const key=hash(token);
 f.state().sessions[key].exp=fixed+5*day;
 assert.equal((await f.call('panelCheck',{},token)).body.maxAge,30*86400);
 assert.equal(f.state().sessions[key].exp,fixed+30*day);
 f.state().sessions[key].exp=fixed+3*day;f.state().sessions[key].absoluteExp=fixed+10*day;
 assert.equal((await f.call('panelCheck',{},token)).body.maxAge,10*86400);
 f.state().sessions[key].absoluteExp=fixed-1;assert.equal((await f.call('panelCheck',{},token)).body.ok,false);
 const before=f.state().sessions[hash(tokenV)].exp;await f.call('panelCheck',{},tokenV);assert.equal(f.state().sessions[hash(tokenV)].exp,before);
});
test('coordination revokes device and unused invitations without deleting contact; supervisors cannot revoke',async()=>{
 const f=setup(),{token}=await activate(f),url=await invite(f),pending=new URLSearchParams(url.hash.slice(1)).get('acesso');
 assert.equal((await f.call('panelRevoke',{id:night},tokenV)).status,400);
 assert.equal((await f.call('panelRevoke',{id:night},tokenC)).status,200);
 assert.equal((await f.call('panelCheck',{},token)).body.ok,false);assert.equal((await f.call('panelRedeem',{ticket:pending},null)).status,400);assert.equal(f.state().people[night].name,'Supervisor Noturno');
 assert.equal((await f.call('read',{},tokenC)).body.accessDevices[night],undefined);
});
test('demotion to visitor revokes session and invite, restoring role does not resurrect credentials',async()=>{
 const f=setup(),{token}=await activate(f),url=await invite(f),pending=new URLSearchParams(url.hash.slice(1)).get('acesso');
 assert.equal((await f.call('panelRole',{id:night,role:'VISITANTE'},tokenC)).status,200);
 assert.equal((await f.call('panelRole',{id:night,role:'SUPERVISAO'},tokenC)).status,200);
 assert.equal((await f.call('panelCheck',{},token)).body.ok,false);assert.equal((await f.call('panelRedeem',{ticket:pending},null)).status,400);
});
