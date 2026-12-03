// Ilê do Boiadeiro — worker separado, desabilitado por padrão.
// Não lê bancos comerciais nem copia chaves. Node >=20.
import {createHash} from "node:crypto";
import {verifySender,findTemplate,sendTemplate} from './meta-romeu.mjs';
import assert from "node:assert/strict";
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
 const t=await findTemplate(name);
 if(!t)return false;
 const c=t.components||[];return t.status==="APPROVED"&&t.name===name&&t.language==="pt_BR"&&c.some(x=>x.type==="HEADER"&&x.format==="IMAGE")&&c.some(x=>x.type==="BODY"&&x.text===templateBody(row))&&!c.some(x=>x.type==="BUTTONS"||x.type==="FOOTER");
}
function localClock(now){const p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(now).map(x=>[x.type,x.value]));return {today:p.year+"-"+p.month+"-"+p.day,hour:Number(p.hour)}}
function selfTest(){
 const m={ativo:true,consentimento:true,dataConsentimento:"2026-12-01",registroConsentimento:"test-only",telefone:"11912345678"};
 const row={id:"mock",data:m}, duplicate={id:"mock2",data:{...m,telefone:"+55 11 91234-5678"}};
 const n={situacao:"AGUARDANDO_APROVACAO",aprovado:true,dataEnvio:"2027-01-14",horaEnvio:"08:00",modeloWhatsApp:"ile_2027_caboclo_15dias",arte:"https://static.wixstatic.com/media/test.png"};
 const cases=[
 ["consent",()=>assert.equal(eligible(m),true)],
 ["no consent",()=>assert.equal(eligible({...m,consentimento:false}),false)],
 ["cancelled",()=>assert.equal(eligible({...m,cancelamento:"2026-12-02"}),false)],
 ["inactive",()=>assert.equal(eligible({...m,ativo:false}),false)],
 ["missing proof",()=>assert.equal(eligible({...m,registroConsentimento:""}),false)],
 ["valid recipient",()=>assert.equal(recipients([row]).length,1)],
 ["duplicate recipient",()=>assert.equal(recipients([row,duplicate]).length,0)],
 ["invalid number",()=>assert.equal(phone({telefone:"123"}),null)],
 ["due notice",()=>assert.equal(due(n,"2027-01-14"),true)],
 ["unapproved notice",()=>assert.equal(due({...n,aprovado:false},"2027-01-14"),false)],
 ["wrong day",()=>assert.equal(due(n,"2027-01-15"),false)],
 ["wrong hour",()=>assert.equal(due({...n,horaEnvio:"09:00"},"2027-01-14"),false)],
 ["untrusted image",()=>assert.equal(due({...n,arte:"https://example.com/test.png"},"2027-01-14"),false)],
 ["local time",()=>assert.deepEqual(localClock(new Date("2027-01-14T11:00:00Z")),{today:"2027-01-14",hour:8})],
 ["local midnight",()=>assert.deepEqual(localClock(new Date("2027-01-14T02:59:00Z")),{today:"2027-01-13",hour:23})],
 ["notice link",()=>assert.ok(noticeLink("ile-2027-0-0").includes("obrigacao=caboclo&aviso=15"))]
 ];for(const [,test] of cases)test();console.log(JSON.stringify({mode:"offline-self-test",passed:cases.length,total:cases.length,networkRequests:0}));
}
async function main(){
 if(!env.ILE_WIX_API_KEY)throw Error("WIX_KEY_MISSING");
 const {today,hour}=localClock(new Date());
 const notices=(await query("IleInformativos")).filter(x=>due(x.data,today));
 const members=await query("IleMembros"),targets=recipients(members);
 console.log(JSON.stringify({mode:live?"live":"dry-run",date:today,eligibleNotices:notices.length,eligibleRecipients:targets.length}));
 if(!live){
  // Auditoria somente leitura da conta Meta efetivamente usada pelo Romeu.
  try {
   await verifySender();
   const linked=(await query("IleInformativos")).filter(x=>/^ile_2027_[a-z0-9_]+$/.test(x.data.modeloWhatsApp||""));
   const statuses={};let matches=0;
   for(let i=0;i<linked.length;i+=4){
    const batch=await Promise.allSettled(linked.slice(i,i+4).map(async row=>{
     const t=await findTemplate(row.data.modeloWhatsApp);
     if(!t)return {status:"NOT_FOUND",matches:false};
     const c=t.components||[];
     const match=c.some(x=>x.type==="HEADER"&&x.format==="IMAGE")&&c.some(x=>x.type==="BODY"&&x.text===templateBody(row))&&!c.some(x=>x.type==="BUTTONS"||x.type==="FOOTER");
     return {status:/^[A-Z_]+$/.test(t.status||"")?t.status:"UNKNOWN",matches:match};
    }));
    for(const r of batch){const v=r.status==="fulfilled"?r.value:{status:"QUERY_ERROR",matches:false};statuses[v.status]=(statuses[v.status]||0)+1;if(v.matches)matches++;}
   }
   console.log("ILE_META_APPROVAL_AUDIT "+JSON.stringify({senderMatched:true,total:linked.length,statuses,contentMatches:matches}));
  }catch(e){console.log("ILE_META_APPROVAL_AUDIT "+JSON.stringify({senderMatched:false,error:/^[A-Z_0-9]+$/.test(e.message||"")?e.message:"QUERY_FAILED"}));}
  return;
 }
 if(hour!==8||env.ILE_INBOUND_ROUTING_CONFIRMED!=="true"||env.ILE_SENDER_PROFILE_CONFIRMED!=="true" )throw Error("LIVE_PREREQUISITES_MISSING");
 await verifySender();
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
    accepted=await sendTemplate(member.phone,{name:notice.data.modeloWhatsApp,language:{code:"pt_BR"},components:[{type:"header",parameters:[{type:"image",image:{link:notice.data.arte}}]}]});
   }catch{await record(id,{...data,situacao:"REVISAR_ENVIO",erro:"PROVIDER_RESULT_UNKNOWN"});continue}
   await record(id,{...data,situacao:"ACEITO_PROVEDOR",idProvedor:String(accepted.id||""),dataEnvio:{$date:new Date().toISOString()}});
  }
 }
}
if(process.argv.includes("--self-test"))selfTest();
else main().catch(e=>{console.error("ILE:",String(e.message).replace(/[^A-Z0-9_]/g,"").slice(0,80));process.exitCode=1});
