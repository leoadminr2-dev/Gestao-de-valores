import test from "node:test";
import assert from "node:assert/strict";
import {routeRomeu,messagesForRomeu,generateRomeu} from "./romeu-unified.mjs";
const config={ownerPhones:["5521000000001"],botPhones:["5521000000002"],protectedPhones:["5521000000003"]};
const event={verified:true,kind:"incoming",commercialEligible:true,channel:"commercial",phone:"5521000000004"};
test("routes customer and authenticated owner; prevents cross-channel escalation",()=>{
 const c=routeRomeu(event,config);assert.equal(c.role,"customer");
 assert.equal(routeRomeu({...event,channel:"private"},config),null);
 assert.equal(routeRomeu({...event,phone:config.ownerPhones[0]},config),null);
 assert.equal(routeRomeu({...event,channel:"private",phone:config.ownerPhones[0]},config).role,"owner");
});
test("ignores bot, protected contact, paused conversation and unverified event",()=>{
 for(const change of [{phone:config.botPhones[0]},{phone:config.protectedPhones[0]},{humanPaused:true},{verified:false},{fromMe:true},{kind:"manual_reply"}]) assert.equal(routeRomeu({...event,...change},config),null);
});
test("history cannot mix customers or private owner data",()=>{
 const route=routeRomeu(event,config);
 const messages=messagesForRomeu(route,"E o valor?",[{memoryKey:route.memoryKey,prompt:"Limpeza de split",answer:"Qual capacidade?"},{memoryKey:"owner:5521000000001",prompt:"PRIVATE_MARKER"},{memoryKey:"customer:5521000000005",prompt:"OTHER_CUSTOMER"}]);
 const serialized=JSON.stringify(messages);
 assert.match(serialized,/Limpeza de split/);
 assert.doesNotMatch(serialized,/PRIVATE_MARKER|OTHER_CUSTOMER/);
});
test("feature disabled by default and uses same model when enabled",async()=>{
 const route=routeRomeu(event,config);
 assert.equal(await generateRomeu({route,input:"Oi",env:{},fetcher:()=>{throw Error("unexpected")}}),null);
 const result=await generateRomeu({route,input:"Oi",env:{GROQ_API_KEY:"mock",ROMEU_UNIFIED_AI_ENABLED:"true"},fetcher:async(url,req)=>{
 assert.equal(JSON.parse(req.body).model,"openai/gpt-oss-120b");return {ok:true,json:async()=>({choices:[{message:{content:"Olá!"}}]})};
 }});assert.equal(result,"Olá!");
});
