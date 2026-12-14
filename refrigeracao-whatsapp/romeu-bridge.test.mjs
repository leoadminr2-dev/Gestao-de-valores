import test from "node:test";
import assert from "node:assert/strict";
import {allowsAI,safeAudioLink,contextualAnswer,commercialAudio} from "./romeu-bridge.mjs";
const current={data:{saudacaoEnviada:true},stage:"necessidade",mode:"bot"},move={...current,reply:"Como posso ajudar?"};
const env={ROMEU_UNIFIED_AI_ENABLED:"true",ROMEU_INTERNAL_SECRET:"x".repeat(64),YCLOUD_API_KEY:"mock"};
test("context only supplements safe unchanged stages",()=>{
 assert.equal(allowsAI({type:"text",text:"E nesse caso, como funciona?"},current,move),true);
 for(const text of ["quanto custa?","como confirmar?","como reparar o vazamento?","como fica o preço?","como faço pix?"])assert.equal(allowsAI({type:"text",text},current,move),false);
 assert.equal(allowsAI({type:"text",text:"como funciona?"},current,{...move,order:{}}),false);
 assert.equal(allowsAI({type:"text",text:"como funciona?"},current,{...move,mode:"human"}),false);
});
test("bounded model call and graceful fallback",async()=>{
 const fake=async(url,opts)=>{assert.match(url,/\/internal\/romeu\/commercial$/);assert.equal(JSON.parse(opts.body).history.length,6);return {ok:true,json:async()=>({answer:"Fazemos higienização técnica."})}};
 assert.equal(await contextualAnswer(env,"como funciona?",Array(10).fill({prompt:"limpeza",answer:"split"}),fake),"Fazemos higienização técnica.");
 assert.equal(await contextualAnswer({},"como funciona?",[],()=>{throw Error("unexpected")}),null);
});
test("audio links are restricted and audio bytes use the shared speech engine",async()=>{
 const media={provider:"ycloud",type:"audio",mimeType:"audio/ogg",link:"https://api.ycloud.com/v2/whatsapp/media/download/123?sig=x"};
 assert.ok(safeAudioLink(media));
 for(const link of ["https://evil.example/v2/whatsapp/media/download/123","https://api.ycloud.com.evil.example/v2/whatsapp/media/download/123","http://api.ycloud.com/v2/whatsapp/media/download/123","https://api.ycloud.com:8080/v2/whatsapp/media/download/123"])assert.equal(safeAudioLink({...media,link}),null);
 let calls=0;
 const result=await commercialAudio(env,media,async(url,opts)=>{calls++;if(calls===1){assert.equal(opts.headers["X-API-Key"],"mock");return new Response(new Uint8Array([1,2,3]),{headers:{"content-type":"audio/ogg"}})}assert.match(url,/\/internal\/romeu\/audio$/);assert.equal(opts.headers["content-type"],"application/octet-stream");assert.deepEqual([...opts.body],[1,2,3]);return {ok:true,json:async()=>({transcript:"Quero uma limpeza"})}});
 assert.equal(result,"Quero uma limpeza");assert.equal(calls,2);
});
