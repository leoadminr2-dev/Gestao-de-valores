import test from "node:test";
import assert from "node:assert/strict";
import {centralAuthorized,commercialMessages,commercialAnswer} from "../central.mjs";
test("central authentication fails closed",()=>{
 const s="a".repeat(64);assert.equal(centralAuthorized("Bearer "+s,s),true);assert.equal(centralAuthorized("Bearer bad",s),false);assert.equal(centralAuthorized("Bearer short","short"),false);
});
test("commercial context excludes supplied private fields and masks identifiers",()=>{
 const messages=commercialMessages({input:"Como funciona a limpeza?",history:[{prompt:"split",answer:"teste 123456789",private:"SEGREDO"}],ownerMemory:"PRIVADO"});
 const text=JSON.stringify(messages);assert.match(text,/split/);assert.doesNotMatch(text,/SEGREDO|PRIVADO|123456789/);
});
test("uses same model and rejects invented amounts and confirmation",async()=>{
 const env={GROQ_API_KEY:"mock",ROMEU_AI_ENABLED:"true"},body={input:"Como funciona?",history:[]};
 const fake=answer=>async(url,req)=>{assert.equal(JSON.parse(req.body).model,"openai/gpt-oss-120b");return {ok:true,json:async()=>({choices:[{message:{content:answer}}]})}};
 assert.equal(await commercialAnswer(env,body,fake("Fazemos limpeza técnica das serpentinas.")),"Fazemos limpeza técnica das serpentinas.");
 for(const answer of ["R$ 250","Seu horário está confirmado","ENCAMINHAR"])assert.equal(await commercialAnswer(env,body,fake(answer)),null);
 assert.equal(await commercialAnswer({},body,()=>{throw Error("unexpected")}),null);
});
