import test from "node:test";
import assert from "node:assert/strict";
import {advance} from "./bot.mjs";
import {OPTIONS,outboundBody,HANDOFF,inboundButtonText} from "./entry-menu.mjs";
import {relevantYCloudEvent} from "./ycloud.mjs";
const empty={stage:"menu",mode:"bot",data:{}};
test("neutral greeting at local time without menus or business topic",()=>{
 for(const [receivedAt,greet] of [["2026-12-14T11:00:00Z","Bom dia"],["2026-12-14T16:00:00Z","Boa tarde"],["2026-12-14T23:00:00Z","Boa noite"]]){
  const first=advance(empty,{text:"Olá",receivedAt});
  assert.match(first.reply,new RegExp("^"+greet+"!"));assert.ok(first.reply.includes(OPTIONS));
  assert.match(first.reply,/Atendimento virtual do Leonardo Moreira/);
  assert.match(first.reply,/Em que posso ajudar\?\s+Aguarde só um momento, que já vou te responder\.\s+_Atendimento virtual do Leonardo Moreira\._$/);
  assert.doesNotMatch(first.reply,/refrigeração|outros assuntos|1️⃣|2️⃣/i);
  assert.equal(outboundBody(first.reply).type,"text");
  const direct=advance(empty,{text:"Preciso instalar um split",receivedAt});assert.equal(direct.stage,"nome");
  const next=advance(first,{text:"Preciso instalar um split"});assert.equal(next.stage,"nome");assert.equal(next.mode,"bot");
  assert.doesNotMatch(next.reply,/^Bom dia|^Boa tarde|^Boa noite/);
 }
});
test("personal or ambiguous followups do not trigger commercial menus or orders",()=>{
 const first=advance(empty,{text:"Oi"});
 for(const text of ["Quero conversar sobre trabalho","Quero consertar meu carro","Quero comprar um carro","Outros assuntos","2"]){
  const next=advance(first,{text});
  assert.equal(next.mode,"human");assert.equal(next.stage,"outro_assunto");assert.equal(next.reply,null);assert.equal(next.order,undefined);
  assert.equal(advance(next,{text:"Quero falar com Leonardo"}).reply,null);
 }
 const ack=advance(first,{text:"Sim"});assert.equal(ack.reply,null);
 assert.equal(advance(ack,{text:"Minha geladeira não está gelando"}).mode,"bot");
});
test("legacy buttons remain readable, but all new replies are text",()=>{
 for(const [id,title] of [["romeu_refrigeracao","Refrigeração"],["romeu_outros","Outros assuntos"]]){
  const message={id:"message_test",to:"+5521000000000",from:"+5521000000001",type:"interactive",interactive:{type:"button_reply",button_reply:{id,title}}};
  assert.equal(inboundButtonText(message),title);
  const event=relevantYCloudEvent({id:"evt_button_123",type:"whatsapp.inbound_message.received",whatsappInboundMessage:message},"+5521000000000");
  assert.equal(event.text,title);
 }
});

test("repeated greeting and acknowledgements remain silent after neutral welcome",()=>{
 const first=advance(empty,{text:"Oi"});
 for(const text of ["Oi","Boa tarde","Tudo bem","Ok","Sim"]){
  const next=advance(first,{text});assert.equal(next.reply,null);assert.equal(next.mode,"bot");
 }
 const handoff=advance(first,{text:"Preciso conversar sobre trabalho"});
 assert.equal(handoff.mode,"human");assert.equal(handoff.reply,null);
 assert.equal(advance(handoff,{text:"Mais uma pergunta"}).reply,null);
});

test("regression: customer requests visit and then describes split and window drain separately",()=>{
 const greeting=advance(empty,{text:"Olá"});
 const first=advance(greeting,{text:"Gostaria de informações sobre possibilidade de visita e reparos em dois aparelhos..."});
 assert.equal(first.mode,"bot");assert.equal(first.stage,"assunto");assert.equal(first.reply,null);assert.equal(first.data.awaitingTopic,true);
 const detail=advance(first,{text:"Um Split (Vazamento de gás) e um Consul Janela (ajuste de dreno)."});
 assert.equal(detail.mode,"bot");assert.equal(detail.stage,"multiplos_servicos");assert.equal(detail.order,undefined);
 assert.match(detail.reply,/split/i);assert.match(detail.reply,/dreno/i);assert.match(detail.reply,/bairro/i);assert.match(detail.reply,/desligado/i);
 assert.match(detail.data.relato,/visita e reparos/);
 const next=advance(detail,{text:"Irajá, no mesmo endereço"});
 assert.equal(next.mode,"human");assert.equal(next.order,undefined);
});
test("unclear request never turns personal topics into refrigeration",()=>{
 const greeting=advance(empty,{text:"Oi"});
 for(const text of ["Preciso de reparos no carro","Gostaria de conversar sobre trabalho","Preciso consertar meu celular"]){
  const r=advance(greeting,{text});assert.equal(r.mode,"human");assert.equal(r.reply,null);
 }
});
