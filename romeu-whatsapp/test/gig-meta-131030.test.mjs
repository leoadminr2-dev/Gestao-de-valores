import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {createHandler,sendToMeta} from '../app.mjs';

const phone='5511999999999',hash=s=>createHash('sha256').update(s).digest('hex');
const env={META_PHONE_NUMBER_ID:'legacy-test-id',META_APP_SECRET:'mock-secret',META_VERIFY_TOKEN:'mock-verify',META_ACCESS_TOKEN:'mock-token',GIG_AWARD_PROD_TOKEN:'mock-official-token',GIG_FREQ_OFFICIAL_MODE:'live',OUTBOUND_ENABLED:'true',AUTHORIZED_NUMBERS:phone,GIG_ADMIN:phone,DATABASE_URL:'mock-only'};
const official='1390847710783957',waba='2206425310278451';
function harness(){
 let state={month:new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).format(new Date()),roll:true,rows:[{id:1,name:'Synthetic',days:Array(31).fill('')}],archives:{'2026-12':{rows:[{id:1,days:['P','FO','FN']}]}}};
 const query=async(sql,args)=>{
  if(sql.startsWith('SELECT state'))return {rows:[{state:structuredClone(state)}],rowCount:1};
  if(sql.startsWith('UPDATE romeu_gig_v3')){state=JSON.parse(args[0]);return {rowCount:1,rows:[]}}
  return {rowCount:0,rows:[]};
 };
 const pool={query,connect:async()=>({query,release(){}})};
 let attempts=[], mode='blocked';
 const send=(e,to,body,id)=>sendToMeta(e,to,body,id,async(url,options)=>{
  attempts.push({url,payload:JSON.parse(options.body)});
  if(mode==='blocked')return new Response(JSON.stringify({error:{code:131030}}),{status:400});
  if(mode==='temporary')return new Response(JSON.stringify({error:{code:2}}),{status:503});
  return new Response(JSON.stringify({messages:[{id:'mock-provider-id'}]}),{status:200});
 });
 const handler=createHandler(env,{store:{gigPool:pool},send});
 async function receive(id,sender=env.META_PHONE_NUMBER_ID,body='INFORMATIVO OPERACIONAL 01/01/2027 TURNO MANHA FALTAS: 0 FOLGAS: 0'){
  const timestamp=String(Math.floor(Date.now()/1000));
  const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:sender===official?waba:'legacy-waba',changes:[{value:{metadata:{phone_number_id:sender},messages:[{id,from:phone,timestamp,type:'text',text:{body}}]}}]}]});
  return handler(new Request('http://localhost/webhook',{method:'POST',body:raw,headers:{'x-hub-signature-256':'sha256='+createHmac('sha256',env.META_APP_SECRET).update(raw).digest('hex')}}));
 }
 async function receipt(status,errors){
  const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:waba,changes:[{value:{metadata:{phone_number_id:official},statuses:[{id:'mock-provider-id',status,errors}]}}]}]});
  return handler(new Request('http://localhost/webhook',{method:'POST',body:raw,headers:{'x-hub-signature-256':'sha256='+createHmac('sha256',env.META_APP_SECRET).update(raw).digest('hex')}}));
 }
 return {get state(){return state},attempts,receive,receipt,setMode(m){mode=m}};
}
test('131030 is acknowledged as blocked, audited without sending again or changing attendance',async()=>{
 const h=harness(),before=structuredClone({rows:h.state.rows,archives:h.state.archives});
 let r=await h.receive('blocked-1');assert.equal(r.status,200);assert.equal(h.state.seen[hash('blocked-1')].delivery.code,131030);assert.notEqual(h.state.seen[hash('blocked-1')].sent,true);
 assert.equal(h.state.freqChannels[hash(phone)].blocked,true);
 assert.equal(h.state.audit.filter(a=>a.action==='Devolutiva WhatsApp bloqueada').length,1);
 r=await h.receive('blocked-1');assert.equal(r.status,200);assert.equal(h.attempts.length,1);
 assert.deepEqual({rows:h.state.rows,archives:h.state.archives},before);
});
test('new official conversation uses official sender and returns accepted response, never old context',async()=>{
 const h=harness();await h.receive('old');h.setMode('success');
 const r=await h.receive('new',official,'RESUMO GIG');assert.equal(r.status,200);
 assert.equal(h.attempts.length,2);assert.ok(h.attempts[1].url.includes('/'+official+'/messages'));assert.equal(h.attempts[1].payload.context.message_id,'new');
 assert.equal(h.state.seen[hash('new')].sent,true);assert.equal(h.state.freqChannels[hash(phone)].channel,'official');assert.equal(h.state.freqChannels[hash(phone)].blocked,undefined);
});
test('temporary errors still signal retry and do not mark sent',async()=>{
 const h=harness();h.setMode('temporary');let r=await h.receive('retry');assert.equal(r.status,500);assert.notEqual(h.state.seen[hash('retry')].sent,true);
 h.setMode('success');r=await h.receive('retry');assert.equal(r.status,200);assert.equal(h.state.seen[hash('retry')].sent,true);assert.equal(h.attempts.length,2);
});
test('outbound disabled does not make network request',async()=>{
 const result=await sendToMeta({...env,OUTBOUND_ENABLED:'false'},phone,'test','id',()=>{throw Error('network not allowed')});
 assert.equal(result.skipped,'disabled');
});

test('provider acceptance is not delivery; signed receipts establish delivered and read',async()=>{
 const h=harness();h.setMode('success');await h.receive('receipt-1',official,'RESUMO GIG');
 const get=()=>h.state.seen[hash('receipt-1')].delivery;
 assert.equal(get().status,'accepted');
 assert.equal((await h.receipt('delivered')).status,200);assert.equal(get().status,'delivered');
 await h.receipt('read');assert.equal(get().status,'read');
 await h.receipt('failed',[{code:131030}]);assert.equal(get().status,'read');
});
test('failed receipt is kept as a failed delivery, not a successful delivery',async()=>{
 const h=harness();h.setMode('success');await h.receive('receipt-fail',official,'RESUMO GIG');
 await h.receipt('failed',[{code:131030}]);
 assert.equal(h.state.seen[hash('receipt-fail')].delivery.status,'failed');
 assert.equal(h.state.seen[hash('receipt-fail')].delivery.code,131030);
});
