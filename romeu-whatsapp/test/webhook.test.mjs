import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {parse,reply,equal,signed,createHandler,sendToMeta,startServer,personalMessages,personalConversationMode} from '../app.mjs';
const env={META_VERIFY_TOKEN:'test-verify',META_APP_SECRET:'test-secret',META_PHONE_NUMBER_ID:'1234',META_ACCESS_TOKEN:'fake-token',AUTHORIZED_NUMBERS:'5521999888777',DATABASE_URL:'test-database',OUTBOUND_ENABLED:'true',MAX_MONTHLY_REPLIES:'800'};
const url='https://example.test/webhook';
const data=(phone='1234',from='5521999888777',id='wamid.1')=>({object:'whatsapp_business_account',entry:[{changes:[{value:{metadata:{phone_number_id:phone},messages:[{from,id,type:'text',text:{body:'tarefa pagar conta'}}]}}]}]});
function request(payload=data(),setting=env){const raw=JSON.stringify(payload);return new Request(url,{method:'POST',body:raw,headers:{'x-hub-signature-256':'sha256='+crypto.createHmac('sha256',setting.META_APP_SECRET).update(raw).digest('hex')}});}
test('moeda',()=>{assert.equal(parse('gastei R$ 1.234,56 com gasolina').amount,1234.56);assert.equal(parse('recebi 120 de cliente').amount,120);});
test('comandos',()=>{assert.equal(parse('comprar arroz').kind,'shopping');assert.equal(parse('tarefa levar carro').kind,'task');assert.equal(parse('Romeu, anota que gastei R$ 80 com gasolina').kind,'expense');});
test('comandos desconhecidos',()=>assert.equal(parse('qual a previsão').action,'unknown'));
test('formatacao',()=>assert.match(reply(parse('tarefa pagar conta')),/salvo/));
test('comparacao segura',()=>{assert.equal(equal('a','a'),true);assert.equal(equal('a','b'),false);assert.equal(equal('a','aa'),false);assert.equal(equal('',''),false)});
test('assinatura HMAC',()=>{const sig='sha256='+crypto.createHmac('sha256','s').update('payload').digest('hex');assert.equal(signed('payload',sig,'s'),true);assert.equal(signed('other',sig,'s'),false);});
test('GET challenge valido',async()=>{const r=await createHandler(env)(new Request(url+'?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=OK'));assert.equal(r.status,200);assert.equal(await r.text(),'OK');});
test('GET challenge invalido',async()=>assert.equal((await createHandler(env)(new Request(url+'?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=OK'))).status,403));
test('POST assinatura invalida',async()=>assert.equal((await createHandler(env)(new Request(url,{method:'POST',body:'{}',headers:{'x-hub-signature-256':'sha256='+('0').repeat(64)}}))).status,401));
test('POST valido responde',async()=>{let p=0,s=0;const h=createHandler(env,{store:{process:async()=>{p++;return {data:{}};}},send:async()=>{s++;}});const r=await h(request());assert.equal(r.status,200);assert.equal((await r.json()).accepted,1);assert.equal(p,1);assert.equal(s,1);});
test('envio confirmado muda status para enviado',async()=>{
  let marked=0;let sent=0;
  const h=createHandler(env,{store:{process:async()=>({data:{}}),markSent:async(id)=>{assert.equal(id,'wamid.1');marked++;}},send:async()=>{sent++;}});
  const response=await h(request());assert.equal(response.status,200);assert.equal(sent,1);assert.equal(marked,1);
});
test('falha na Meta preserva mensagem pendente para nova tentativa',async()=>{
  let marked=0;
  const h=createHandler(env,{store:{process:async()=>({data:{}}),markSent:async()=>{marked++;}},send:async()=>{throw Error('Meta temporarily unavailable');}});
  const response=await h(request());assert.equal(response.status,500);assert.equal(marked,0);
});
test('falha ao confirmar entrega retorna 500 para permitir retry',async()=>{
  const h=createHandler(env,{store:{process:async()=>({data:{}}),markSent:async()=>{throw Error('db temporarily unavailable');}},send:async()=>({sent:true})});
  const response=await h(request());assert.equal(response.status,500);
});
test('telefone nao autorizado',async()=>{let p=0;const r=await createHandler(env,{store:{process:async()=>{p++;return {};}}})(request(data('1234','5521990000000')));assert.equal((await r.json()).ignored,1);assert.equal(p,0);});
test('id Meta diferente',async()=>{const r=await createHandler(env)(request(data('4321')));assert.equal((await r.json()).ignored,1);});
test('outbound bloqueado',async()=>{const off={...env,OUTBOUND_ENABLED:'false'};const r=await createHandler(off,{store:{process:async()=>{throw Error('must not call');}},send:async()=>{throw Error('must not send');}})(request(data(),off));assert.equal((await r.json()).accepted,0);});
test('sem token Meta nao aciona envio',async()=>{const off={...env,META_ACCESS_TOKEN:''};const r=await createHandler(off,{store:{process:async()=>{throw Error('must not call');}}})(request(data(),off));assert.equal((await r.json()).ignored,1);});
test('duplicada ignorada',async()=>{const r=await createHandler(env,{store:{process:async()=>({skip:'duplicate'})},send:async()=>{throw Error('must not send');}})(request());assert.equal((await r.json()).accepted,0);});
test('quota ignorada',async()=>{const r=await createHandler(env,{store:{process:async()=>({skip:'quota'})},send:async()=>{throw Error('must not send');}})(request());assert.equal((await r.json()).accepted,0);});
test('payload invalido',async()=>assert.equal((await createHandler(env)(request({object:'invalid',entry:[]}))).status,400));
test('segredo ausente falha fechado',async()=>assert.equal((await createHandler({...env,META_APP_SECRET:''})(new Request(url,{method:'POST',body:'{}'}))).status,503));
test('resposta WhatsApp bloqueada sem habilitar',async()=>assert.equal((await sendToMeta({...env,OUTBOUND_ENABLED:'false'},'5521999888777','teste','wamid.1',async()=>{throw Error('must not call')})).skipped,'disabled'));
test('Meta somente recebe texto de quem autorizado',async()=>{const r=await createHandler(env)(request({object:'whatsapp_business_account',entry:[{changes:[{value:{metadata:{phone_number_id:'1234'},statuses:[{id:'abc'}]}}]}]}));assert.equal((await r.json()).accepted,0);});
test('health sem segredos',async()=>{const r=await createHandler(env)(new Request('https://example.test/health'));const body=await r.text();assert.equal(r.status,200);assert.equal(body.includes('test-secret'),false);assert.equal(body.includes('fake-token'),false);});
test('erro processamento sinaliza retry HTTP 500',async()=>{const r=await createHandler(env,{store:{process:async()=>{throw Error('simulated');}}})(request());assert.equal(r.status,500);});
test('endpoint desconhecido',async()=>assert.equal((await createHandler(env)(new Request('https://example.test/other'))).status,404));
test('servidor HTTP real e limite POST',async()=>{const srv=startServer({...env,PORT:'0'});await new Promise(resolve=>srv.once('listening',resolve));try{const port=srv.address().port;const r=await fetch('http://127.0.0.1:'+port+'/health');assert.equal(r.status,200);const huge=await fetch('http://127.0.0.1:'+port+'/webhook',{method:'POST',body:'x'.repeat(129*1024)});assert.equal(huge.status,413);}finally{await new Promise(resolve=>srv.close(resolve));}});

test('orçamento particular passa pelo webhook e volta ao solicitante',async()=>{
  const payload=data();
  payload.entry[0].changes[0].value.messages[0].text.body='Romeu, faz um orçamento pra Carol. São dois splits de 9 mil BTU pra higienizar, R$ 280 cada.';
  let sends=0;
  const handler=createHandler(env,{store:{process:async({cmd})=>{assert.equal(cmd.action,'quote');return {data:{}};}},send:async(_,to,body)=>{
    sends++;
    assert.equal(to,'5521999888777');
    assert.match(body,/Carol/);
    assert.match(body,/Total: R\$\s560,00/);
  }});
  assert.equal((await handler(request(payload))).status,200);
  assert.equal(sends,1);
});
test('pedido incompleto não vira tarefa nem inventa preço',()=>{
  for(const text of ['preciso de um orçamento para Carol','Orçamento pra Carol: 2 splits, R$ 280','Orçamento pra Carol: 2 splits, R$ 280 cada e material R$ 50']){
    assert.equal(parse(text).action,'quoteGuide');
  }
});
test('vários itens e centavos',()=>{
  const cmd=parse('Orçamento para João Vicente\n2 x Limpeza | R$ 280,50 cada\n1 x Material | R$ 199,00');
  assert.match(reply(cmd),/Total: R\$\s760,00/);
});
test('referências de preço restritas ao serviço definido',()=>{
  assert.match(reply(parse('Orçamento pra Ana: duas higienizações de split de 9.000 BTUs na mesma residência')),/560,00/);
  assert.match(reply(parse('Orçamento para Ana: 1 limpeza de ar de janela')),/280,00/);
  assert.match(reply(parse('Orçamento para Ana: 2 higienizações de split de 24.000 BTUs')),/560,00/);
  assert.equal(parse('Orçamento para Ana: 3 higienizações de split de 24.000 BTUs').action,'cleaningLocationClarify');
  assert.match(reply(parse('Orçamento para Ana: 3 higienizações de split em residências diferentes')),/840,00/);
  assert.match(reply(parse('Orçamento para Ana: 2 higienizações de split de 24.000 BTUs em residências diferentes')),/560,00/);
  assert.match(reply(parse('Orçamento para Ana: 3 higienizações de split na mesma residência')),/750,00/);
});


test('orçamentos pessoais apresentam procedimentos, espaçamento e pagamentos sem alterar totais',()=>{
  const draft=reply(parse('Orçamento para Juliana\n1 x Instalação de split | R$ 650,00\n1 x Material | R$ 300,00'));
  assert.match(draft,/🔧|📍/u);
  assert.match(draft,/Teste de estanqueidade/);
  assert.match(draft,/\n\n🔬 Vácuo/u);
  assert.match(draft,/Total: R\$\s950,00/);
  assert.match(draft,/Cartão de crédito\n💳 Cartão de débito\n📲 Pix/u);
  assert.ok(draft.indexOf('Teste de estanqueidade') < draft.indexOf('Total:'));
  const clean=reply(parse('Orçamento pra Ana: duas higienizações de split de 9.000 BTUs na mesma residência'));
  assert.match(clean,/Lavagem individual/);
  assert.match(clean,/Subtotal preliminar: R\$\s560,00/);
  assert.match(clean,/PRÉ-ORÇAMENTO/);
  assert.match(clean,/90 dias/);
  assert.match(clean,/Nosso diferencial/);
  const generic=reply(parse('Orçamento para Ana\n1 x Material | R$ 50,00'));
  assert.doesNotMatch(generic,/Teste de estanqueidade|Lavagem individual/);
  assert.match(generic,/Cartão de débito/);
  assert.equal(parse('Romeu, aceita Pix?').action,'paymentMethods');
  assert.match(reply(parse('Quais são as formas de pagamento?')),/📲 Pix/u);
});

test('reparo de capilar com preço informado permanece preliminar e não presume refrigerante',()=>{
  const draft=reply(parse('Orçamento para Renato\n1 x Reparo de capilar de split | R$ 650,00'));
  assert.match(draft,/PRÉ-ORÇAMENTO/);
  assert.match(draft,/diâmetro e comprimento/);
  assert.match(draft,/Subtotal preliminar: R\$\s650,00/);
  assert.match(draft,/90 dias/);
  assert.doesNotMatch(draft,/R-410A|1 kg|30 dias/);
  assert.ok(draft.indexOf('Nosso diferencial') < draft.indexOf('Subtotal preliminar'));
});

test('saudação do proprietário não gera orçamento nem usa IA',async()=>{
  for(const input of ['Bom dia Romeu','Romeu, bom dia!','Boa tarde Romeu','Boa noite','Oi Romeu','Olá, tudo bem?','Tudo bem?']){
    assert.equal(parse(input).action,'greeting');
    const response=reply(parse(input));
    assert.doesNotMatch(response,/orçamento|endereço|nome completo/i);
    assert.match(response,/Como posso te ajudar/);
    const aiEnv={...env,GROQ_API_KEY:'fake-key',ROMEU_AI_ENABLED:'true'};
    const payload=data();
    payload.entry[0].changes[0].value.messages[0].text.body=input;
    let sent=0;
    const handler=createHandler(aiEnv,{store:{process:async({cmd})=>{assert.equal(cmd.action,'greeting');return {data:{}};}},think:async()=>{throw Error('Greeting must not call AI');},send:async(_env,_to,body)=>{assert.equal(body,response);sent++;}});
    const result=await handler(request(payload,aiEnv));assert.equal(result.status,200);assert.equal((await result.json()).accepted,1);assert.equal(sent,1);
  }
  assert.notEqual(parse('Bom dia Romeu, preciso de um orçamento').action,'greeting');
  assert.equal(parse('Obrigado Romeu').action,'acknowledgement');
});

test('assistente particular é generalista e não confunde perguntas com tarefas ou orçamentos',()=>{
  for(const input of ['Quem foi Dom Pedro II?','Preciso saber como funciona a gravidade','Resumo da Segunda Guerra Mundial','Oi Romeu, como fazer um bolo?','Quais são as notícias de hoje?','Quem ganhou o jogo ontem?','Fazer um bolo de chocolate']){
    assert.equal(parse(input).action,'unknown');
    assert.equal(personalConversationMode(input),'general');
    const messages=personalMessages(input,{memories:['informação privada de teste']},new Date('2026-12-02T11:00:00Z'));
    assert.match(messages[0].content,/propósito geral/);
    assert.doesNotMatch(messages[0].content,/TABELA HISTÓRICA/);
    assert.doesNotMatch(messages[1].content,/informação privada de teste/);
  }
  assert.equal(personalConversationMode('Qual o valor da higienização de split?'),'business');
  assert.match(personalMessages('Qual o valor da higienização de split?')[0].content,/três ou mais aparelhos/);
  assert.equal(parse('tarefa pagar conta').action,'create');
  assert.equal(parse('Bom dia Romeu').action,'greeting');
});
