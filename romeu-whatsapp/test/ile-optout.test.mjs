import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cancelIleMember} from '../app.mjs';
const env={ILE_WIX_API_KEY:'mock'};
const own='5511912345678';
const other='5511987654321';
const record=(id,telefone,extra={})=>({id,data:{title:id,telefone,ativo:true,consentimento:true,registroConsentimento:'test',dataConsentimento:'2026-12-01',...extra}});
const mock=(items,fail=false)=>{
 const calls=[];
 return {calls,fetch:async(url,options)=>{
   const body=JSON.parse(options.body);calls.push({url,body});
   const value=url.endsWith('/items/query')?{dataItems:items}:{bulkActionMetadata:{totalSuccesses:fail?0:body.dataItems.length,totalFailures:fail?1:0}};
   return {ok:true,json:async()=>value};
 }};
};
test('Ilê cancellation targets only matching number, preserves consent record',async()=>{
 const m=mock([record('a',own),record('b',other)]);
 assert.equal(await cancelIleMember(env,own,m.fetch),1);
 assert.equal(m.calls.length,2);
 const [updated]=m.calls[1].body.dataItems;
 assert.equal(updated.id,'a');assert.equal(updated.data.ativo,false);assert.equal(updated.data.consentimento,false);
 assert.equal(updated.data.registroConsentimento,'test');assert.match(updated.data.cancelamento,/^\d{4}-\d{2}-\d{2}$/);
});
test('Ilê cancellation accepts local formatting and cancels duplicates',async()=>{
 const m=mock([record('a','(11) 91234-5678'),record('b','+55 11 91234-5678')]);
 assert.equal(await cancelIleMember(env,own,m.fetch),2);
});
test('Ilê cancellation is idempotent and ignores unrelated number',async()=>{
 const m=mock([record('a',own,{ativo:false,consentimento:false,cancelamento:'2026-12-01'}),record('b',other)]);
 assert.equal(await cancelIleMember(env,own,m.fetch),0);
 assert.equal(m.calls.length,1);
});
test('Ilê cancellation fails closed on unsuccessful write',async()=>{
 const m=mock([record('a',own)],true);
 await assert.rejects(cancelIleMember(env,own,m.fetch),/ILE_CANCEL_WRITE_FAILED/);
});
