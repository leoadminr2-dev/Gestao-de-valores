import http from "node:http";
import crypto from "node:crypto";
import pg from "pg";
import {advance,closingMessage} from "./bot.mjs";
import {inboundButtonText,outboundBody} from "./entry-menu.mjs";
import {shouldHandleMessage,isProtectedPhone,shouldPauseForManualReply,manualPauseState} from "./selective.mjs";
import {appReplyPhones} from "./coexistence.mjs";
import {verifyYCloudSignature,relevantYCloudEvent} from "./ycloud.mjs";
import {createDashboard} from "./dashboard.mjs";
import {createTechnicalMode} from "./technical-mode.mjs";
import {allowsAI,contextualAnswer,commercialAudio,createHistory,verifyCentral,verifySyntheticAudio} from "./romeu-bridge.mjs";

const DB_URL=process.env.DATABASE_URL||"";
const APP_SECRET=process.env.WHATSAPP_APP_SECRET||"";
const VERIFY_TOKEN=process.env.WHATSAPP_VERIFY_TOKEN||"";
const ACCESS_TOKEN=process.env.WHATSAPP_ACCESS_TOKEN||"";
const PHONE_NUMBER_ID=process.env.WHATSAPP_PHONE_NUMBER_ID||"";
const WIX_CLIENT_ID=process.env.WIX_CLIENT_ID||"";
const API_VERSION=process.env.GRAPH_API_VERSION||"v26.0";
const YCLOUD_WEBHOOK_SECRET=process.env.YCLOUD_WEBHOOK_SECRET||"";
const YCLOUD_API_KEY=process.env.YCLOUD_API_KEY||"";
const YCLOUD_SENDER_NUMBER=process.env.YCLOUD_SENDER_NUMBER||"";
// Números pessoais ficam no Render, nunca no código/repositório.
const WHATSAPP_PRIVATE_PHONES=[process.env.WHATSAPP_PRIVATE_PHONES||"",process.env.WHATSAPP_ASSISTANT_PHONES||""].filter(Boolean).join(",");
const YCLOUD_AUTOREPLY_ENABLED=process.env.YCLOUD_AUTOREPLY_ENABLED==="true";
// Guardrail: real customers remain unaffected until explicit production release.
const YCLOUD_TEST_MODE=process.env.YCLOUD_TEST_MODE!=="false";
const PORT=Number(process.env.PORT||3000);
const pool=new pg.Pool({connectionString:DB_URL,max:4,idleTimeoutMillis:10000,connectionTimeoutMillis:10000});
const metaReady=Boolean(APP_SECRET&&VERIFY_TOKEN&&ACCESS_TOKEN&&PHONE_NUMBER_ID);
const ycloudReady=Boolean(YCLOUD_WEBHOOK_SECRET&&YCLOUD_API_KEY&&YCLOUD_SENDER_NUMBER&&YCLOUD_AUTOREPLY_ENABLED);
let processing=false,rerun=false,technicalTimer=null,retryTimer=null,retryAt=0;
function scheduleRetry(delay){const due=Date.now()+delay;if(retryTimer&&retryAt<=due)return;if(retryTimer)clearTimeout(retryTimer);retryAt=due;retryTimer=setTimeout(()=>{retryTimer=null;retryAt=0;void tick();},delay);retryTimer.unref();}
function scheduleTechnical(due){
 if(technicalTimer)clearTimeout(technicalTimer);
 technicalTimer=null;
 if(!due)return;
 const delay=Math.max(500,new Date(due).getTime()-Date.now()+100);
 technicalTimer=setTimeout(()=>{technicalTimer=null;void tick();},delay);
 technicalTimer.unref();
}
const technical=createTechnicalMode(pool);
const history=createHistory(pool);
const unifiedEnabled=()=>process.env.ROMEU_UNIFIED_AI_ENABLED==="true";
const protectedPhone=phone=>isProtectedPhone(phone,WHATSAPP_PRIVATE_PHONES);
function eligible(phone,incoming,session,active){
 if(protectedPhone(phone))return false;
 const normal=shouldHandleMessage({phone,messageType:incoming.type,text:incoming.text,session,protectedPhones:WHATSAPP_PRIVATE_PHONES,allowGreeting:true});
 if(normal)return true;
 return Boolean(active && session?.mode!=="human" && session?.stage!=="outro_assunto" && ["text","image","video","interactive","button","audio","document"].includes(incoming.type));
}

function json(res,status,data){
  res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"});
  res.end(JSON.stringify(data));
}
function safePhone(value){const v=String(value||"").replace(/[^\d]/g,"");return v.length>=10&&v.length<=15?v:"";}
function newProtocol(){return "WA-"+new Date().toISOString().slice(0,10).replace(/-/g,"")+"-"+crypto.randomBytes(4).toString("hex").toUpperCase();}
function signatureValid(raw,header){
 if(!APP_SECRET||!header||!header.startsWith("sha256="))return false;
 const actual=Buffer.from(header,"utf8");
 const expected=Buffer.from("sha256="+crypto.createHmac("sha256",APP_SECRET).update(raw).digest("hex"),"utf8");
 return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);
}
async function readBody(req){
 const chunks=[];let size=0;
 for await(const chunk of req){
  size+=chunk.length;
  if(size>200000)throw Object.assign(new Error("PAYLOAD_TOO_LARGE"),{status:413});
  chunks.push(chunk);
 }
 return Buffer.concat(chunks);
}
function msgText(m){
 if(m?.type==="text")return m?.text?.body||"";
 if(["interactive","button"].includes(m?.type))return inboundButtonText(m)||String(m?.text?.body||"");
 return "";
}
async function handleInbound(message){
 const phone=safePhone(message?.from),messageId=String(message?.id||"");
 if(!phone||!messageId||messageId.length>255||protectedPhone(phone))return;
 const active=(await technical.status()).active;
 const type=message?.type,raw=type==="image"?message.image:type==="video"?message.video:null;
 const media=message?.media||(raw?{provider:"meta",type,id:String(raw.id||""),mimeType:String(raw.mime_type||"")}:null);
 const incoming={text:msgText(message),type,media};
 // Do not create a database row for a personal message without service intent.
 const existing=await pool.query("SELECT stage,mode,data,last_message_at FROM wa_sessions WHERE phone=$1",[phone]);
 if(!eligible(phone,incoming,existing.rows[0]||null,active))return;
 // Transcribe only an already eligible, signed commercial event; fail back to human.
 if(incoming.type==="audio"&&unifiedEnabled()&&manualPauseState(existing.rows[0])!=="paused"){
  try{
   const transcript=await commercialAudio(process.env,incoming.media);
   if(transcript&&!/^(?:confirmar|confirmo|sim|aceito|aceitar|menu|cancelar|0|[1-9])\s*[.!]?$/i.test(transcript.trim())){incoming.type="text";incoming.text=transcript;incoming.fromAudio=true;}
  }catch{console.warn("ROMEU commercial audio unavailable; keeping original handoff");}
 }
 const db=await pool.connect();
 let duplicate=false;
 try{
  await db.query("BEGIN");
  await db.query("INSERT INTO wa_sessions (phone) VALUES ($1) ON CONFLICT (phone) DO NOTHING",[phone]);
  const sess=await db.query("SELECT * FROM wa_sessions WHERE phone=$1 FOR UPDATE",[phone]);
  const inserted=await db.query("INSERT INTO wa_processed_messages (message_id,phone) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING message_id",[messageId,phone]);
  if(inserted.rowCount===0){duplicate=true;await db.query("COMMIT");return;}
  const current=sess.rows[0];
  if(!eligible(phone,incoming,current,active)){
   await db.query("COMMIT");
   return; // Conversa privada: não gerar resposta, pedido ou conteúdo na fila.
  }
  const pause=manualPauseState(current);
  if(pause==="paused"){
   if(unifiedEnabled()&&incoming.text){
    await db.query("SAVEPOINT romeu_paused_history");
    try{await history.save(db,phone,messageId,incoming.text,"","human");await db.query("RELEASE SAVEPOINT romeu_paused_history");}
    catch{await db.query("ROLLBACK TO SAVEPOINT romeu_paused_history");await db.query("RELEASE SAVEPOINT romeu_paused_history");}
   }
   await db.query("UPDATE wa_sessions SET last_message_at=now(),updated_at=now() WHERE phone=$1",[phone]);
   await db.query("COMMIT");return;
  }
  const legacyPrivate=current.mode==="human"&&current.data?.commercialActivated!==true;
  const flowSession={stage:legacyPrivate?"menu":current.stage,mode:legacyPrivate||pause==="expired"?"bot":current.mode,data:{...(legacyPrivate?{}:current.data),commercialActivated:true}};
  if(pause==="expired")delete flowSession.data.manualPauseUntil;
  let move=advance(flowSession,{...incoming,technicalMode:active});
  // Speech never authorizes an order: preserve the previous stage and ask for typed confirmation.
  if(incoming.fromAudio&&move.order)move={...flowSession,reply:"🎙️ Entendi seu áudio. Para confirmar o pedido, envie CONFIRMAR por escrito."};
  if(unifiedEnabled()&&move.reply){
   try{
    // Savepoint keeps deterministic fallback usable even if the history query fails.
    await db.query("SAVEPOINT romeu_context");
    const turns=await history.recent(phone,db);
    const contextual=allowsAI(incoming,flowSession,move)?await contextualAnswer(process.env,incoming.text,turns):null;
    if(contextual)move={...move,reply:contextual+"\n\n"+move.reply};
    await db.query("RELEASE SAVEPOINT romeu_context");
   }catch{
    await db.query("ROLLBACK TO SAVEPOINT romeu_context").catch(()=>{});
    await db.query("RELEASE SAVEPOINT romeu_context").catch(()=>{});
    console.warn("ROMEU context unavailable; using deterministic reply");
   }
  }
  if(move.mode==="bot"&&!/^(cancelar|desistir|cancela)$/.test(String(incoming.text||"").trim().toLowerCase())){
   move.data={...move.data,commercialActivated:true};
  }
  // A confirmação da transferência humana deve chegar antes de pausar o robô.
  // Usamos JSONB como estado temporário, preservando o CHECK bot/human do banco.
  const enteringHuman=current.mode==="bot"&&move.mode==="human"&&Boolean(move.reply);
  const cancellingHandoff=Boolean(current.data?.handoffPending)&&move.mode==="bot"&&!move.data?.handoffPending;
  const persistedMode=enteringHuman?"bot":move.mode;
  const persistedData=enteringHuman?{...move.data,handoffPending:true}:move.data;
  if(enteringHuman||cancellingHandoff){
   await db.query("UPDATE wa_outbound SET cancelled_at=now(),last_error='HANDOFF_RESET' WHERE phone=$1 AND sent_at IS NULL AND cancelled_at IS NULL",[phone]);
  }
  let reply=move.reply;
  if(move.order){
   const protocol=newProtocol();
   await db.query("INSERT INTO wa_orders (protocol,phone,payload) VALUES($1,$2,$3)",[protocol,phone,JSON.stringify(move.order)]);
   reply=closingMessage(protocol);
  }
  await db.query("UPDATE wa_sessions SET stage=$2,mode=$3,data=$4,last_message_at=now(),updated_at=now() WHERE phone=$1",[phone,move.stage,persistedMode,JSON.stringify(persistedData)]);
  if(reply&&unifiedEnabled()&&flowSession.data?.saudacaoEnviada!==true&&move.data?.saudacaoEnviada===true)
   reply+="\n\nPrivacidade: https://leonardo-refrigeracao-whatsapp.onrender.com/privacidade";
  if(reply)await db.query("INSERT INTO wa_outbound (incoming_message_id,phone,message) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[messageId,phone,reply]);
  if(unifiedEnabled()&&(incoming.text||reply)){
   await db.query("SAVEPOINT romeu_history");
   try{await history.save(db,phone,messageId,incoming.text,reply);await db.query("RELEASE SAVEPOINT romeu_history");}
   catch{await db.query("ROLLBACK TO SAVEPOINT romeu_history");await db.query("RELEASE SAVEPOINT romeu_history");console.warn("ROMEU history unavailable");}
  }
  await db.query("COMMIT");
 }catch(err){
  try{await db.query("ROLLBACK");}catch{}
  throw err;
 }finally{db.release();}
 // The durable outbound queue is drained by the provider event worker/timer.
}
async function handleManualReply(phone,at=new Date(),manualEvent=null){
 if(protectedPhone(phone))return;
 const active=(await technical.status()).active;
 if(active)await technical.manualAssist(phone,at);
 // A human reply from the Business App pauses bot responses for this customer.
 // Never interpret the echo as a new inbound order or send an automatic reply.
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  const existing=await db.query("SELECT mode,data,last_message_at FROM wa_sessions WHERE phone=$1 FOR UPDATE",[phone]);
  if(active || shouldPauseForManualReply(existing.rows[0]) || manualPauseState(existing.rows[0]) || (unifiedEnabled()&&existing.rows[0]?.data?.commercialActivated===true&&existing.rows[0]?.mode==="human")){
   if(!active){
    const old=existing.rows[0];
    const timed=unifiedEnabled()&&old?.data?.awaitingTopic!==true&&(manualPauseState(old)||(old?.mode==="bot"&&!old?.data?.handoffPending));
    if(timed)await db.query("UPDATE wa_sessions SET mode='human',data=data||jsonb_build_object('manualPauseUntil',(now()+interval '10 minutes')::text),updated_at=now() WHERE phone=$1",[phone]);
    else await db.query("UPDATE wa_sessions SET mode='human',data=data-'manualPauseUntil',updated_at=now() WHERE phone=$1",[phone]);
   }
   if(unifiedEnabled()&&manualEvent?.id&&manualEvent?.text&&existing.rows[0]?.data?.commercialActivated===true){
    await db.query("SAVEPOINT romeu_manual_history");
    try{await history.save(db,phone,"manual:"+manualEvent.id,"",manualEvent.text,"human");await db.query("RELEASE SAVEPOINT romeu_manual_history");}
    catch{await db.query("ROLLBACK TO SAVEPOINT romeu_manual_history");await db.query("RELEASE SAVEPOINT romeu_manual_history");}
   }
   if(active)await db.query("UPDATE wa_provider_events SET processed_at=now(),lease_until=NULL,last_error='HUMAN_TAKEOVER' WHERE processed_at IS NULL AND event_type='incoming' AND payload->>'phone'=$1 AND created_at<=$2::timestamptz",[phone,at]);
   await db.query("UPDATE wa_outbound SET cancelled_at=now(),last_error='HUMAN_TAKEOVER' WHERE phone=$1 AND sent_at IS NULL AND cancelled_at IS NULL",[phone]);
  }
  await db.query("COMMIT");
 }catch(error){
  try{await db.query("ROLLBACK")}catch{}
  throw error;
 }finally{db.release()}
}
async function receiveYCloudEvent(event){
 // Verificar intenção antes de salvar o payload, preservando mensagens particulares.
 if(protectedPhone(event.phone))return false;
 if(event.kind==="incoming"){
  const active=(await technical.status()).active;
  if(!["text","image","video","interactive","button","audio","document"].includes(event.messageType))return false;
  const previous=await pool.query("SELECT stage,mode,data,last_message_at FROM wa_sessions WHERE phone=$1",[event.phone]);
  const controlledTest=YCLOUD_TEST_MODE&&event.messageType==="text"&&String(event.text||"").trim().toUpperCase()==="TESTE LMR";
  if(!controlledTest&&!eligible(event.phone,{type:event.messageType,text:event.text},previous.rows[0]||null,active))return false;
 }else if(event.kind==="manual_reply"){
  const active=(await technical.status()).active;
  const previous=await pool.query("SELECT mode,data,last_message_at FROM wa_sessions WHERE phone=$1",[event.phone]);
  if(!active&&!shouldPauseForManualReply(previous.rows[0])&&!manualPauseState(previous.rows[0])&&!(unifiedEnabled()&&previous.rows[0]?.mode==="human"&&previous.rows[0]?.data?.commercialActivated===true))return false;
 }
 if(isProtectedPhone(event.phone,WHATSAPP_PRIVATE_PHONES))return false;
 const saved=await pool.query("INSERT INTO wa_provider_events(event_id,event_type,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id",[event.id,event.kind,JSON.stringify(event)]);
 if(saved.rowCount===1&&event.kind==="incoming")await technical.capture(event.phone);
 return saved.rowCount===1;
}
async function processYCloudEvents(){
 if(!ycloudReady&&!metaReady)return;
 for(let i=0;i<20;i++){
  const claim=await pool.query("UPDATE wa_provider_events SET lease_until=now()+interval '240 seconds',attempts=attempts+1 WHERE event_id=(SELECT e.event_id FROM wa_provider_events e WHERE e.processed_at IS NULL AND e.attempts<20 AND (e.lease_until IS NULL OR e.lease_until<now()) AND (e.event_type='manual_reply' OR NOT EXISTS (SELECT 1 FROM wa_technical_waiting q JOIN wa_technical_mode m ON m.run_id=q.run_id AND m.active_until>now() WHERE q.phone=e.payload->>'phone' AND q.responded_at>now()-interval '10 minutes')) ORDER BY CASE WHEN e.event_type='manual_reply' THEN 0 ELSE 1 END,e.created_at LIMIT 1 FOR UPDATE OF e SKIP LOCKED) RETURNING event_id,payload,created_at");
  if(!claim.rowCount)break;
  const event=claim.rows[0].payload;
  try{
   if(YCLOUD_TEST_MODE){
    const optedIn=event.kind==="incoming" && event.messageType==="text" && String(event.text||"").trim().toUpperCase()==="TESTE LMR";
    if(optedIn){
     await pool.query("INSERT INTO wa_test_allowlist(phone) VALUES($1) ON CONFLICT DO NOTHING",[event.phone]);
     event.text="refrigeração"; // Comando de teste aciona a nova porta comercial.
    }else{
     const allowed=await pool.query("SELECT 1 FROM wa_test_allowlist WHERE phone=$1",[event.phone]);
     if(!allowed.rowCount){
      await pool.query("UPDATE wa_provider_events SET processed_at=now(),lease_until=NULL,last_error=NULL WHERE event_id=$1",[claim.rows[0].event_id]);
      continue;
     }
    }
   }
   if(event.kind==="manual_reply"){await handleManualReply(event.phone,claim.rows[0].created_at,event);}
   else if(event.kind==="incoming"){
    await handleInbound(event.provider==="meta"?event.message:{from:event.phone,id:"ycloud-"+event.messageId,type:event.messageType,text:{body:event.text||""},media:event.media||null});
   }
   await pool.query("UPDATE wa_provider_events SET processed_at=now(),lease_until=NULL,last_error=NULL WHERE event_id=$1",[claim.rows[0].event_id]);
  }catch(err){
   await pool.query("UPDATE wa_provider_events SET lease_until=now()+interval '2 minutes',last_error=$2 WHERE event_id=$1",[claim.rows[0].event_id,String(err?.code||err?.message||"ERROR").slice(0,100)]);scheduleRetry(125000);console.warn("YCLOUD_INBOUND_RETRY");
  }
 }
}
async function wixInsert(order){
 if(!WIX_CLIENT_ID)throw new Error("WIX_CLIENT_ID_NOT_CONFIGURED");
 const tokenResponse=await fetch("https://www.wixapis.com/oauth2/token",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({clientId:WIX_CLIENT_ID,grantType:"anonymous"}),
  signal:AbortSignal.timeout(15000)
 });
 if(!tokenResponse.ok)throw new Error("WIX_AUTH_"+tokenResponse.status);
 const tokens=await tokenResponse.json();
 if(!tokens.access_token)throw new Error("WIX_TOKEN_MISSING");
 const d=order.payload||{};
 const fields={
  title:order.protocol+" · "+String(d.cliente||"Cliente"),
  protocolo:order.protocol,
  cliente:String(d.cliente||""),
  telefone:order.phone,
  bairro:String(d.bairro||""),
  equipamento:String(d.equipamento||""),
  servico:String(d.servico||""),
  descricao:("Solicitação recebida pelo WhatsApp oficial. "
    +(d.tipoAtendimento?"Atendimento: "+String(d.tipoAtendimento)+". ":"")
    +(d.endereco?"Endereço: "+d.endereco+". ":"")
    +(d.orcamento?"Orçamento apresentado: "+d.orcamento+" ":"")
    +(d.empresa?"Empresa: "+String(d.empresa)+". ":"")
    +"Preferência de atendimento ou retorno: "+String(d.preferencia||"A combinar")
    +(String(d.servico||"").startsWith("Venda")?". Valor pretendido pelo vendedor: "+String(d.valorPretendido||"Não informado")+". Negociável: "+String(d.valorNegociavel||"Não informado")+". Foto e vídeo recebidos no WhatsApp comercial para avaliação do equipamento; visualizar diretamente na conversa.":"")).slice(0,1500),
  origem:"WhatsApp Business Platform",
  periodoPreferido:String(d.preferencia||"A combinar"),
  status:"Novo pedido",
  prioridade:"Normal",
  fotosCanal:Number(d.fotos||0)>0?"Fotos na conversa do WhatsApp":"Não informado"
 };
 const response=await fetch("https://www.wixapis.com/wix-data/v2/items",{
  method:"POST",headers:{"authorization":tokens.access_token,"content-type":"application/json"},
  body:JSON.stringify({dataCollectionId:"OrdensRefrigeracao",dataItem:{data:fields}}),
  signal:AbortSignal.timeout(16000)
 });
 if(!response.ok)throw new Error("WIX_INSERT_"+response.status);
 const result=await response.json();
 const id=result.dataItem?.id;
 if(!id)throw new Error("WIX_INSERT_WITHOUT_ID");
 return id;
}
async function syncOrders(){
 if(!WIX_CLIENT_ID)return;
 const result=await pool.query("SELECT protocol,phone,payload,sync_attempts FROM wa_orders WHERE sync_status<>'synced' AND sync_attempts<20 ORDER BY created_at ASC LIMIT 5");
 for(const order of result.rows){
  await pool.query("UPDATE wa_orders SET sync_attempts=sync_attempts+1,updated_at=now() WHERE protocol=$1",[order.protocol]);
  try{
   const itemId=await wixInsert(order);
   await pool.query("UPDATE wa_orders SET wix_item_id=$2,sync_status='synced',last_error=NULL,updated_at=now() WHERE protocol=$1",[order.protocol,itemId]);
  }catch(err){
   const code=String(err?.message||"ERROR").slice(0,100);
   await pool.query("UPDATE wa_orders SET sync_status='failed',last_error=$2,updated_at=now() WHERE protocol=$1",[order.protocol,code]);
  }
 }
}
async function sendMessage(phone,message){
 const payload=outboundBody(message);
 const send=async(body)=>{
  if(ycloudReady)return fetch("https://api.ycloud.com/v2/whatsapp/messages",{
   method:"POST",headers:{"X-API-Key":YCLOUD_API_KEY,"content-type":"application/json"},
   body:JSON.stringify({from:YCLOUD_SENDER_NUMBER,to:"+"+phone,...body}),signal:AbortSignal.timeout(16000)
  });
  return fetch("https://graph.facebook.com/"+API_VERSION+"/"+encodeURIComponent(PHONE_NUMBER_ID)+"/messages",{
   method:"POST",headers:{"authorization":"Bearer "+ACCESS_TOKEN,"content-type":"application/json"},
   body:JSON.stringify({messaging_product:"whatsapp",to:phone,...body}),signal:AbortSignal.timeout(15000)
  });
 };
 let response=await send(payload);
 if(payload.type==="interactive"&&[400,422].includes(response.status))response=await send({type:"text",text:{body:message}});
 if(!response.ok)throw new Error((ycloudReady?"YCLOUD_SEND_":"META_SEND_")+response.status);
}
async function sendOutbox(){
 if(!metaReady&&!ycloudReady)return;
 for(let i=0;i<10;i++){
  const picked=await pool.query("UPDATE wa_outbound SET lease_until=now()+interval '90 seconds',attempts=attempts+1 WHERE id=(SELECT id FROM wa_outbound WHERE sent_at IS NULL AND cancelled_at IS NULL AND attempts<15 AND (lease_until IS NULL OR lease_until<now()) ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,phone,message");
  if(picked.rowCount===0)break;
  const row=picked.rows[0];
  if(isProtectedPhone(row.phone,WHATSAPP_PRIVATE_PHONES)){
   await pool.query("UPDATE wa_outbound SET cancelled_at=now(),last_error='PRIVATE_CONTACT' WHERE id=$1",[row.id]);
   continue;
  }
  const last=await pool.query("SELECT last_message_at,mode,data FROM wa_sessions WHERE phone=$1",[row.phone]);
  if(last.rows[0]?.mode==="human" || await technical.paused(row.phone) || (await pool.query("SELECT 1 FROM wa_provider_events WHERE processed_at IS NULL AND event_type='manual_reply' AND payload->>'phone'=$1 LIMIT 1",[row.phone])).rowCount){
   await pool.query("UPDATE wa_outbound SET cancelled_at=now(),last_error='HUMAN_TAKEOVER' WHERE id=$1",[row.id]);
   continue;
  }
  if(!last.rows[0]||Date.now()-new Date(last.rows[0].last_message_at).getTime()>23*60*60*1000){
   await pool.query("UPDATE wa_outbound SET last_error='OUTSIDE_24H_WINDOW',lease_until=now()+interval '1 day' WHERE id=$1",[row.id]);
   continue;
  }
  try{
   await sendMessage(row.phone,row.message);
   await pool.query("UPDATE wa_outbound SET sent_at=now(),lease_until=NULL,last_error=NULL WHERE id=$1",[row.id]);
   await technical.markAssisted(row.phone).catch(()=>{});
   // A partir daqui, só Leonardo ou o comando MENU retoma a conversa.
   if(last.rows[0]?.data?.handoffPending===true){
    await pool.query("UPDATE wa_sessions SET mode='human',data=data-'handoffPending',updated_at=now() WHERE phone=$1 AND mode='bot' AND data->>'handoffPending'='true'",[row.phone]);
   }
  }catch(err){
   await pool.query("UPDATE wa_outbound SET last_error=$2,lease_until=now()+interval '3 minutes' WHERE id=$1",[row.id,String(err?.message||"SEND_FAILED").slice(0,100)]);scheduleRetry(185000);console.warn("WHATSAPP_OUTBOUND_RETRY");
  }
 }
}
async function tick(){
 if(processing){rerun=true;return;}
 processing=true;
 try{
  await technical.status(); // garante as tabelas antes das consultas de pausa
  await processYCloudEvents();
  const due=await pool.query("SELECT MIN(LEAST(q.responded_at+interval '10 minutes',m.active_until)) AS due FROM wa_provider_events e JOIN wa_technical_waiting q ON q.phone=e.payload->>'phone' JOIN wa_technical_mode m ON m.run_id=q.run_id AND m.active_until>now() WHERE e.processed_at IS NULL AND e.event_type='incoming' AND e.attempts<20 AND q.responded_at>now()-interval '10 minutes'");
  scheduleTechnical(due.rows[0]?.due||null);
  await sendOutbox();await syncOrders();
 }
 catch(e){console.error("FALHA_FILA",String(e?.code||e?.message||"ERR").slice(0,100));scheduleRetry(15000);}
 finally{processing=false;if(rerun){rerun=false;setImmediate(()=>{void tick()});}}
}
const dashboard=createDashboard(pool,{technical});
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url||"/","http://localhost");
  if(await dashboard(req,res,url))return;
  if(req.method==="GET"&&url.pathname==="/privacidade"){
   res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; frame-ancestors 'none'"});
   return res.end("<!doctype html><html lang='pt-BR'><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><title>Privacidade do Romeu</title><main><h1>Privacidade — Leonardo Moreira Refrigeração</h1><p>O Romeu usa seu número e mensagens para atender, organizar solicitações e evitar respostas duplicadas. O histórico comercial é separado por cliente; não dá acesso a informações particulares do responsável.</p><p>Para dúvidas gerais, trechos recentes da conversa podem ser processados pela Groq (inteligência artificial). Áudios compatíveis são transcritos localmente no servidor Romeu. O WhatsApp, a YCloud, o Render e o banco de dados integram a operação; os prestadores podem processar dados fora do Brasil.</p><p>O contexto de respostas consulta até seis registros recentes dos últimos 30 dias; outros registros de atendimento podem permanecer para organização e cumprimento de obrigações. Evite enviar senhas, dados bancários ou documentos desnecessários. Você pode solicitar atendimento humano, acesso, correção ou exclusão de dados pelo próprio WhatsApp comercial, sujeito às obrigações de conservação aplicáveis.</p></main></html>");
  }
  if(req.method==="GET"&&url.pathname==="/healthz"){
   return json(res,200,{service:"leonardo-refrigeracao-whatsapp",status:metaReady?"configured":"awaiting_meta_onboarding",database:DB_URL?"configured":"missing",wix:WIX_CLIENT_ID?"configured":"missing",graphApi:API_VERSION,romeuUnified:unifiedEnabled(),yCloud:ycloudReady?(YCLOUD_TEST_MODE?"test_mode":"enabled"):YCLOUD_WEBHOOK_SECRET?"paused":"awaiting_webhook_secret"});
  }
  if(url.pathname==="/webhook/ycloud"){
   if(req.method==="GET")return json(res,200,{service:"leonardo-refrigeracao-whatsapp",provider:"ycloud",state:ycloudReady?"ready":"paused"});
   if(req.method!=="POST")return json(res,405,{error:"method_not_allowed"});
   if(!YCLOUD_WEBHOOK_SECRET)return json(res,503,{error:"ycloud_secret_not_configured"});
   const raw=await readBody(req);
   if(!verifyYCloudSignature(raw,String(req.headers["ycloud-signature"]||""),YCLOUD_WEBHOOK_SECRET)){console.warn("YCLOUD_WEBHOOK rejected_signature");return json(res,403,{error:"invalid_ycloud_signature"});}
   const payload=JSON.parse(raw.toString("utf8"));
   const event=relevantYCloudEvent(payload,YCLOUD_SENDER_NUMBER,{allTypes:true});
   if(!event){console.log("YCLOUD_WEBHOOK ignored_event");return json(res,200,{ok:true,ignored:true});}
   // Before final controlled validation, never process or store customer messages.
   if(!ycloudReady)return json(res,200,{ok:true,paused:true});
   if(YCLOUD_TEST_MODE){
    const testCommand=event.kind==="incoming" && event.messageType==="text" && String(event.text||"").trim().toUpperCase()==="TESTE LMR";
    if(!testCommand){
     const allowed=await pool.query("SELECT 1 FROM wa_test_allowlist WHERE phone=$1",[event.phone]);
     if(!allowed.rowCount)return json(res,200,{ok:true,test_mode:true,ignored:true});
    }
   }
   const isNew=await receiveYCloudEvent(event);console.log("YCLOUD_WEBHOOK "+event.kind+" queued="+isNew);
   json(res,200,{ok:true,queued:isNew});
   if(isNew)setImmediate(()=>{void tick()});
   return;
  }
  if(url.pathname!=="/webhook/whatsapp")return json(res,404,{error:"not_found"});
  if(req.method==="GET"){
   const token=url.searchParams.get("hub.verify_token")||"";
   const mode=url.searchParams.get("hub.mode")||"";
   const challenge=url.searchParams.get("hub.challenge")||"";
   if(!VERIFY_TOKEN||mode!=="subscribe"||!token||token!==VERIFY_TOKEN)return json(res,403,{error:"invalid_verification"});
   res.writeHead(200,{"content-type":"text/plain; charset=utf-8"});return res.end(challenge);
  }
  if(req.method!=="POST")return json(res,405,{error:"method_not_allowed"});
  if(!APP_SECRET)return json(res,503,{error:"meta_not_connected"});
  const raw=await readBody(req);
  if(!signatureValid(raw,String(req.headers["x-hub-signature-256"]||"")))return json(res,403,{error:"invalid_signature"});
  const body=JSON.parse(raw.toString("utf8"));
  if(body.object!=="whatsapp_business_account")return json(res,200,{ok:true,ignored:true});
  let processed=0;
  for(const entry of body.entry||[]){
   for(const change of entry.changes||[]){
    const value=change.value||{};
    const phones=appReplyPhones(change,PHONE_NUMBER_ID);
    for(const phone of phones){await handleManualReply(phone);processed++;}
    if(String(value.metadata?.phone_number_id||"")!==PHONE_NUMBER_ID)continue;
    if(change.field!=="messages")continue;
    for(const message of value.messages||[]){
     if(!["text","image","video","interactive","button","audio","document"].includes(message.type))continue;
     const p=safePhone(message.from);
     if(p&&!protectedPhone(p)&&(await technical.status()).active){
      const id="meta-"+String(message.id||"");
      const saved=await pool.query("INSERT INTO wa_provider_events(event_id,event_type,payload) VALUES($1,'incoming',$2) ON CONFLICT DO NOTHING RETURNING event_id",[id,JSON.stringify({kind:"incoming",provider:"meta",phone:p,message})]);
      if(saved.rowCount)await technical.capture(p);
     }else await handleInbound(message);
     processed++;
    }
   }
  }
  json(res,200,{ok:true,processed});
  if(processed)setImmediate(()=>{void tick()});
  return;
 }catch(err){
  console.error("WEBHOOK_ERROR",String(err?.code||err?.message||"ERR").slice(0,100));
  return json(res,err?.status===413?413:500,{error:err?.status===413?"payload_too_large":"temporary_error"});
 }
});
server.listen(PORT,"0.0.0.0",()=>{console.log("Refrigeracao WhatsApp webhook initialized on port "+PORT+"; "+(metaReady?"META_CONFIGURED":"AWAITING_META"));console.log("YCloud readiness: secret="+Boolean(YCLOUD_WEBHOOK_SECRET)+" apiKey="+Boolean(YCLOUD_API_KEY)+" sender="+Boolean(YCLOUD_SENDER_NUMBER)+" autoReply="+YCLOUD_AUTOREPLY_ENABLED+" testMode="+YCLOUD_TEST_MODE+" privateFilter="+Boolean(WHATSAPP_PRIVATE_PHONES));});
// Read-only provider audit: no secrets or personal data in logs.
async function auditYCloudEndpoint(){
 if(!ycloudReady)return;
 try{
  const response=await fetch("https://api.ycloud.com/v2/webhookEndpoints?limit=100",{headers:{"X-API-Key":YCLOUD_API_KEY},signal:AbortSignal.timeout(12000)});
  if(!response.ok){console.warn("YCLOUD_ENDPOINT_AUDIT HTTP_"+response.status);return;}
  const data=await response.json();
  const items=Array.isArray(data)?data:Array.isArray(data.items)?data.items:Array.isArray(data.data)?data.data:null;
  if(!items){console.warn("YCLOUD_ENDPOINT_AUDIT UNKNOWN_RESPONSE_FORMAT");return;}
  const expected=new URL("/webhook/ycloud",process.env.RENDER_EXTERNAL_URL||"https://leonardo-refrigeracao-whatsapp.onrender.com").href;
  const matching=items.filter(item=>item.url===expected);
  const subscribed=matching.some(item=>Array.isArray(item.enabledEvents)&&item.enabledEvents.includes("whatsapp.inbound_message.received"));
  console.log("YCLOUD_ENDPOINT_AUDIT total="+items.length+" matching="+matching.length+" inbound_subscribed="+subscribed+" events_field="+matching.some(item=>Array.isArray(item.enabledEvents)));
  if(matching.length!==1||!subscribed)return;
  const endpoint=matching[0];
  if(typeof endpoint.id!=="string"||!/^[A-Za-z0-9_-]+$/.test(endpoint.id))return;
  const address="https://api.ycloud.com/v2/webhookEndpoints/"+encodeURIComponent(endpoint.id);
  const detail=await fetch(address,{headers:{"X-API-Key":YCLOUD_API_KEY},signal:AbortSignal.timeout(12000)});
  if(!detail.ok){console.warn("YCLOUD_ENDPOINT_DETAIL HTTP_"+detail.status);return;}
  const current=await detail.json();
  const secretMatches=typeof current.secret==="string"&&current.secret===YCLOUD_WEBHOOK_SECRET;
  console.log("YCLOUD_ENDPOINT_DETAIL status="+(["active","disabled","pending"].includes(current.status)?current.status:"unknown")+" secret_matches="+secretMatches);
  if(current.url===expected&&secretMatches&&["pending","disabled"].includes(current.status)){
   const repair=await fetch(address,{method:"PATCH",headers:{"X-API-Key":YCLOUD_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({status:"active"}),signal:AbortSignal.timeout(12000)});
   if(!repair.ok){console.warn("YCLOUD_ENDPOINT_REACTIVATE HTTP_"+repair.status);return;}
   const updated=await repair.json();
   console.log("YCLOUD_ENDPOINT_REACTIVATE "+(updated.status==="active"?"ACTIVE":"UNCONFIRMED"));
  }
 }catch(e){console.warn("YCLOUD_ENDPOINT_AUDIT REQUEST_FAILED");}
}
if(ycloudReady)setTimeout(()=>{void auditYCloudEndpoint();},3000).unref();
// Synthetic diagnostics never send WhatsApp messages or customer data.
if(unifiedEnabled())setTimeout(async()=>{
 try{
  const status=await verifyCentral(process.env);
  await history.recent("__romeu_synthetic_health__");
  console.log("ROMEU unified health: central="+status.connected+" ai="+status.ai+" audio="+status.audio+" history=true");
  if(process.env.ROMEU_UNIFIED_SMOKE_TEST==="true"&&status.ai){
   const result=await contextualAnswer(process.env,"Como funciona a higienização de ar-condicionado?",[{prompt:"Quero saber sobre limpeza de split",answer:"Podemos explicar o serviço."}]);
   console.log("ROMEU unified synthetic model: "+(result?"PASS":"NO_SAFE_ANSWER"));
  }
  if(process.env.ROMEU_UNIFIED_SMOKE_TEST==="true"&&status.audio){
   try{const {default:sample}=await import("./synthetic-audio.mjs");console.log("ROMEU unified synthetic audio: "+(await verifySyntheticAudio(process.env,sample)?"PASS":"NO_MATCH"));}catch{console.warn("ROMEU unified synthetic audio: FAIL");}
  }
 }catch(e){console.warn("ROMEU unified health: FAIL "+String(e?.code||e?.message||"unknown").slice(0,80));}
},2000).unref();
// Conservar cotas gratuitas: sem sondagens ao banco antes do vínculo oficial Meta.
// Durante operação, a fila é acionada a cada mensagem recebida e sondada a cada 10 min.
if(metaReady||ycloudReady){
  setTimeout(()=>{void tick();},5000).unref();
  setInterval(()=>{void tick();},10*60*1000).unref();
}

