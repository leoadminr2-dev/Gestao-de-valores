// Ilê do Boiadeiro — worker separado, desabilitado por padrão.
// Não lê bancos comerciais nem copia chaves. Node >=20.
import {createHash} from "node:crypto";
function eligible(m){return m.ativo===true&&m.consentimento===true&&/^\d{4}-\d{2}-\d{2}$/.test(m.dataConsentimento||"")&&!!String(m.registroConsentimento||"").trim()&&!m.cancelamento}
function due(n,today){return n.situacao==="AGUARDANDO_APROVACAO"&&n.aprovado===true&&n.dataEnvio===today&&n.horaEnvio==="08:00"&&/^ile_[a-z0-9_]+$/.test(n.modeloWhatsApp||"")&&/^https:\/\/static\.wixstatic\.com\/media\/[a-z0-9_~.-]+\.png$/i.test(n.arte||"")}
function phone(m){let n=String(m.telefone||"").replace(/[\s()+.-]/g,"");if(/^\d{11}$/.test(n))n="55"+n;return /^55[1-9]\d9\d{8}$/.test(n)?"+"+n:null}
function recipients(rows){const groups=new Map();for(const row of rows){const p=phone(row.data);if(p)groups.set(p,[...(groups.get(p)||[]),row])}return [...groups.entries()].filter(([,r])=>r.length===1&&eligible(r[0].data)).map(([p,r])=>({phone:p,memberId:r[0].id}))}
const env=process.env;
const site="7b167eea-7367-4a49-9c3b-390d84a2a1f6";
const portal="https://headless-vbscehehakh-leoadminr2-140a.wix-site-host.com/";
const live=env.ILE_SEND_ENABLED==="true"&&process.argv.includes("--send");
async function api(url,headers,method="GET",body){
 const r=await fetch(url,{method,headers:{"content-type":"application/json",...headers},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error("HTTP_"+r.status);return r.json();
}
const wix=(path,body)=>api("https://www.wixapis.com/data/v2/"+path,{Authorization:env.ILE_WIX_API_KEY,"wix-site-id":site},"POST",body);
const yc=(path,method="GET",body)=>api("https://api.ycloud.com/v2/whatsapp/"+path,{"X-API-Key":env.ILE_YCLOUD_API_KEY},method,body);
async function query(id){
 const all=[];for(let offset=0;offset<10000;offset+=100){const r=await wix("items/query",{dataCollectionId:id,query:{paging:{limit:100,offset}},consistentRead:true,returnTotalCount:true});if(!Array.isArray(r.dataItems))throw Error("INVALID_QUERY");all.push(...r.dataItems);if(r.dataItems.length<100)return all;}
 throw Error("LIMIT_EXCEEDED");
}
async function record(id,data,insert=false){
 if(insert)return wix("items",{dataCollectionId:"IleEntregas",dataItem:{id,data}});
 return wix("bulk/items/update",{dataCollectionId:"IleEntregas",dataItems:[{id,data}],returnEntity:false}).then(r=>{if(r.bulkActionMetadata?.totalSuccesses!==1)throw Error("AUDIT_WRITE_FAILED");});
}
function noticeLink(id){
 const m=/^ile-2027-([0-5])-([02456])$/.exec(id);if(!m)throw Error("INVALID_NOTICE");
 const events=["caboclo","preto-velho","xango","exu","crianca","oxala"],stages={"0":15,"2":5,"4":1,"5":0,"6":-3};
 return portal+"?obrigacao="+events[Number(m[1])]+"&aviso="+stages[m[2]]+"#roteiro";
}
function templateBody(row){return row.data.texto+"\n\nVeja o informativo e o checklist: "+noticeLink(row.id)+"\n\nEnviado pelo Romeu a pedido do Ilê do Boiadeiro. Para cancelar, responda SAIR ILE.";}
async function templateVerified(row){
 const name=row.data.modeloWhatsApp;
 const t=await yc("templates/"+encodeURIComponent(env.ILE_YCLOUD_WABA_ID)+"/"+encodeURIComponent(name)+"/pt_BR");
 const c=t.components||[];return t.status==="APPROVED"&&t.name===name&&t.language==="pt_BR"&&c.some(x=>x.type==="HEADER"&&x.format==="IMAGE")&&c.some(x=>x.type==="BODY"&&x.text===templateBody(row))&&!c.some(x=>x.type==="BUTTONS"||x.type==="FOOTER");
}
async function main(){
 if(!env.ILE_WIX_API_KEY)throw Error("WIX_KEY_MISSING");
 const now=new Date(),today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const hour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",hour:"2-digit",hourCycle:"h23"}).format(now));
 const notices=(await query("IleInformativos")).filter(x=>due(x.data,today));
 const members=await query("IleMembros"),targets=recipients(members);
 console.log(JSON.stringify({mode:live?"live":"dry-run",date:today,eligibleNotices:notices.length,eligibleRecipients:targets.length}));
 if(!live)return;
 if(hour!==8||env.ILE_INBOUND_ROUTING_CONFIRMED!=="true"||env.ILE_SENDER_PROFILE_CONFIRMED!=="true"||!env.ILE_YCLOUD_API_KEY||!env.ILE_YCLOUD_WABA_ID||!/^\+\d{10,15}$/.test(env.ILE_YCLOUD_SENDER_NUMBER||""))throw Error("LIVE_PREREQUISITES_MISSING");
 for(const notice of notices){
  if(!await templateVerified(notice))continue;
  for(const member of targets){
   // Revalidar autorização e duplicidades antes de reservar cada envio.
   const latest=recipients(await query("IleMembros"));
   if(!latest.some(x=>x.memberId===member.memberId&&x.phone===member.phone))continue;
   const id="ile-"+createHash("sha256").update(notice.id+":"+member.phone).digest("hex");
   const data={title:id,membroId:member.memberId,informativoId:notice.id,situacao:"RESERVADO"};
   try{await record(id,data,true)}catch{continue} // existência ou erro = não enviar
   let accepted;
   try{
    accepted=await yc("messages/sendDirectly","POST",{from:env.ILE_YCLOUD_SENDER_NUMBER,to:member.phone,type:"template",externalId:id,template:{name:notice.data.modeloWhatsApp,language:{code:"pt_BR"},components:[{type:"header",parameters:[{type:"image",image:{link:notice.data.arte}}]}]}});
   }catch{await record(id,{...data,situacao:"REVISAR_ENVIO",erro:"PROVIDER_RESULT_UNKNOWN"});continue}
   await record(id,{...data,situacao:"ACEITO_PROVEDOR",idProvedor:String(accepted.id||""),dataEnvio:{$date:new Date().toISOString()}});
  }
 }
}
main().catch(e=>{console.error("ILE:",String(e.message).replace(/[^A-Z0-9_]/g,"").slice(0,80));process.exitCode=1});
