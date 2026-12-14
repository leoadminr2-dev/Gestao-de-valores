const BASE="https://romeu-whatsapp.onrender.com";
const MAX_AUDIO=2*1024*1024;
const enabled=env=>env.ROMEU_UNIFIED_AI_ENABLED==="true"&&typeof env.ROMEU_INTERNAL_SECRET==="string"&&env.ROMEU_INTERNAL_SECRET.length>=32;
const text=value=>String(value??"").slice(0,1000);
export function safeAudioLink(media){
 try{
  const u=new URL(media?.link);
  if(media?.provider!=="ycloud"||media?.type!=="audio"||!/^audio\//i.test(media.mimeType)||u.protocol!=="https:"||u.hostname!=="api.ycloud.com"||u.port||u.username||u.password||!/^\/v2\/whatsapp\/media\/download\/[A-Za-z0-9_-]+$/.test(u.pathname))return null;
  return u;
 }catch{return null;}
}
async function callCentral(env,path,body,contentType,timeout,fetcher){
 if(!enabled(env))return null;
 const r=await fetcher(BASE+path,{method:"POST",headers:{authorization:"Bearer "+env.ROMEU_INTERNAL_SECRET,"content-type":contentType},body,redirect:"error",signal:AbortSignal.timeout(timeout)});
 if(!r.ok)throw Error("ROMEUCENTRAL_HTTP_"+r.status);
 return r.json();
}
// Preserve deterministic business flow, safety, quotes, handoffs, and confirmations.
export function allowsAI(incoming,current,move){
 if(current?.data?.saudacaoEnviada!==true||current?.data?.awaitingTopic===true||move?.data?.awaitingTopic===true||incoming?.type!=="text"||current?.mode!=="bot"||move?.mode!=="bot"||move.order||!move.reply||move.stage!==current.stage)return false;
 const t=text(incoming.text).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
 return /\b(?:como|por que|porque|qual a diferenca|e nesse caso|e nesse aparelho|e nele|isso inclui|isso funciona|o que inclui|fazem isso)\b/.test(t)&&!/\b(?:preco|valor|quanto|custa|garantia|desconto|agendar|horario|pagamento|confirmar|cancelar|endereco|risco|choque|fumaca|fogo|queimado|vazamento|gas|senha|pix|cartao)\b|\d/.test(t);
}
export async function verifyCentral(env,fetcher=fetch){
 const status=await callCentral(env,"/internal/romeu/commercial",JSON.stringify({health:true}),"application/json",45000,fetcher);
 return {connected:status?.ok===true,ai:status?.ai===true,audio:status?.audio===true};
}
export async function verifySyntheticAudio(env,bytes,fetcher=fetch){
 const result=await callCentral(env,"/internal/romeu/audio",bytes,"application/octet-stream",145000,fetcher);
 return typeof result?.transcript==="string"&&/limpeza/i.test(result.transcript);
}
export async function contextualAnswer(env,input,history,fetcher=fetch){
 const r=await callCentral(env,"/internal/romeu/commercial",JSON.stringify({input:text(input),history:(history||[]).slice(-6).map(x=>({prompt:text(x.prompt),answer:text(x.answer)}))}),"application/json",22000,fetcher);
 const a=r?.answer;
 return typeof a==="string"&&a.trim()&&a.length<=1200&&!/R\$|\b\d+\b|ENCAMINHAR/i.test(a)?a.trim():null;
}
export async function commercialAudio(env,media,fetcher=fetch){
 if(!enabled(env)||!env.YCLOUD_API_KEY)return null;
 const u=safeAudioLink(media);if(!u)return null;
 const res=await fetcher(u,{headers:{"X-API-Key":env.YCLOUD_API_KEY},redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!res.ok||!res.body||!/^audio\//i.test(res.headers.get("content-type")||""))throw Error("AUDIO_DOWNLOAD_FAILED");
 const chunks=[];let size=0;
 for await(const c of res.body){size+=c.length;if(size>MAX_AUDIO)throw Error("AUDIO_TOO_LARGE");chunks.push(Buffer.from(c));}
 if(!size)return null;
 const r=await callCentral(env,"/internal/romeu/audio",Buffer.concat(chunks),"application/octet-stream",145000,fetcher);
 const value=r?.transcript;
 return typeof value==="string"&&value.trim()?value.trim().slice(0,1000):null;
}
export function createHistory(pool){
 let init;
 const ensure=()=>init??=(pool.query("CREATE TABLE IF NOT EXISTS wa_romeu_history (message_id text PRIMARY KEY, phone text NOT NULL, prompt text NOT NULL DEFAULT '', answer text NOT NULL DEFAULT '', kind text NOT NULL DEFAULT 'bot', created_at timestamptz NOT NULL DEFAULT now()); CREATE INDEX IF NOT EXISTS wa_romeu_history_phone_time ON wa_romeu_history(phone,created_at DESC);").catch(e=>{init=null;throw e;}));
 return {
 async recent(phone,db=pool){
   await ensure();
   const {rows}=await db.query("SELECT h.prompt,h.answer FROM wa_romeu_history h WHERE h.phone=$1 AND h.created_at>now()-interval '30 days' AND (h.kind='human' OR h.answer='' OR EXISTS(SELECT 1 FROM wa_outbound o WHERE o.incoming_message_id=h.message_id AND o.phone=h.phone AND o.sent_at IS NOT NULL)) ORDER BY h.created_at DESC,h.message_id DESC LIMIT 6",[phone]);
   // Recover prior confirmed commercial replies when the new history is still empty.
   if(rows.length<6){
    const old=await db.query("SELECT e.payload->>'text' AS prompt,o.message AS answer FROM wa_provider_events e JOIN wa_outbound o ON o.incoming_message_id='ycloud-'||(e.payload->>'messageId') AND o.phone=$1 WHERE e.event_type='incoming' AND e.payload->>'phone'=$1 AND e.processed_at IS NOT NULL AND o.sent_at IS NOT NULL AND e.created_at>now()-interval '30 days' AND NOT EXISTS(SELECT 1 FROM wa_romeu_history h WHERE h.message_id=o.incoming_message_id) ORDER BY e.created_at DESC LIMIT $2",[phone,6-rows.length]);
    return [...old.rows.reverse(),...rows.reverse()];
   }
   return rows.reverse();
 },
 async save(db,phone,id,prompt,answer,kind="bot"){
   await ensure();
   await db.query("INSERT INTO wa_romeu_history(message_id,phone,prompt,answer,kind) VALUES($1,$2,$3,$4,$5) ON CONFLICT(message_id) DO NOTHING",[id,phone,text(prompt),String(answer??"").slice(0,3200),kind]);
   await db.query("DELETE FROM wa_romeu_history WHERE phone=$1 AND message_id IN (SELECT message_id FROM wa_romeu_history WHERE phone=$1 ORDER BY created_at DESC,message_id DESC OFFSET 24)",[phone]);
 }
 };
}
