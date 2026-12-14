export const OPTIONS="Em que posso ajudar?\n\nAguarde um momento que eu já vou te responder.\n\n1️⃣ Refrigeração\n2️⃣ Outros assuntos";
export const HANDOFF="Claro! Aguarde um momento que eu já vou te responder.";
export function entryChoice(text){
 const t=String(text||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[.!?]+$/,"").trim();
 if(/^(1|refrigeracao|romeu_refrigeracao)$/.test(t))return "refrigeracao";
 if(/^(2|outros? assuntos?|romeu_outros|pessoal|nao)$/.test(t))return "outros";
 return null;
}
export function inboundButtonText(message){
 const reply=message?.interactive?.button_reply||message?.interactive?.list_reply||message?.button||{};
 const id=String(reply.id||reply.payload||"");
 if(id==="romeu_refrigeracao")return "Refrigeração";
 if(id==="romeu_outros")return "Outros assuntos";
 return String(reply.title||reply.text||"").slice(0,1000);
}
export function outboundBody(message){
 const marker="\n\n1️⃣ Refrigeração\n2️⃣ Outros assuntos";
 if(!message.includes(OPTIONS))return {type:"text",text:{body:message}};
 const body=message.replace(marker,"");
 if(body.length>1024)return {type:"text",text:{body:message}};
 return {type:"interactive",interactive:{type:"button",body:{text:body},action:{buttons:[
 {type:"reply",reply:{id:"romeu_refrigeracao",title:"Refrigeração"}},
 {type:"reply",reply:{id:"romeu_outros",title:"Outros assuntos"}}
 ]}}};
}
