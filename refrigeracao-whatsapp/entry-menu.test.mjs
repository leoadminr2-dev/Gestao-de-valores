import test from "node:test";
import assert from "node:assert/strict";
import {advance} from "./bot.mjs";
import {OPTIONS,outboundBody,HANDOFF,inboundButtonText} from "./entry-menu.mjs";
import {relevantYCloudEvent} from "./ycloud.mjs";
const empty={stage:"menu",mode:"bot",data:{}};
test("two choices and local time with no repeated greeting",()=>{
 for(const [receivedAt,greet] of [["2026-12-14T11:00:00Z","Bom dia"],["2026-12-14T16:00:00Z","Boa tarde"],["2026-12-14T23:00:00Z","Boa noite"]]){
  const first=advance(empty,{text:"Olá",receivedAt});
  assert.match(first.reply,new RegExp("^"+greet+"!"));assert.ok(first.reply.includes(OPTIONS));assert.match(first.reply,/Aqui é o atendimento virtual do Leonardo Moreira/);assert.match(first.reply,/Em que posso ajudar\?\s+Aguarde um momento que eu já vou te responder\./);
  const payload=outboundBody(first.reply);assert.equal(payload.type,"interactive");assert.match(payload.interactive.body.text,/Aguarde um momento que eu já vou te responder/);
  assert.deepEqual(payload.interactive.action.buttons.map(x=>x.reply.title),["Refrigeração","Outros assuntos"]);
  for(const text of ["1","Refrigeração"]){
   const next=advance(first,{text,type:"interactive"});assert.equal(next.stage,"menu");assert.equal(next.mode,"bot");assert.doesNotMatch(next.reply,/^Bom dia|^Boa tarde|^Boa noite/);
   const service=advance(next,{text:"Preciso instalar um split"});assert.equal(service.stage,"nome");
  }
 }
});
test("other topics stop automatic flow",()=>{
 const first=advance(empty,{text:"Oi"});
 for(const text of ["2","Outros assuntos","OUTRO ASSUNTO"]){
  const next=advance(first,{text,type:"interactive"});
  assert.equal(next.mode,"human");assert.equal(next.stage,"outro_assunto");assert.equal(next.reply,HANDOFF);assert.equal(next.order,undefined);
  assert.equal(advance(next,{text:"Quero falar com Leonardo"}).reply,null);
 }
});
test("YCloud delivers button identifiers",()=>{
 for(const [id,title] of [["romeu_refrigeracao","Refrigeração"],["romeu_outros","Outros assuntos"]]){
  const message={id:"message_test",to:"+5521000000000",from:"+5521000000001",type:"interactive",interactive:{type:"button_reply",button_reply:{id,title}}};
  assert.equal(inboundButtonText(message),title);
  const event=relevantYCloudEvent({id:"evt_button_123",type:"whatsapp.inbound_message.received",whatsappInboundMessage:message},"+5521000000000");
  assert.equal(event.text,title);
 }
 assert.equal(outboundBody("Preço da limpeza").type,"text");
});
