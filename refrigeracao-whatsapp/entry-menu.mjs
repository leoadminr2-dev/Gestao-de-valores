export const OPTIONS="Em que posso ajudar?\n\nAguarde só um momento, que já vou te responder.";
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
// No new interactive menus. Inbound parsing remains for old messages.
export function outboundBody(message){
 return {type:"text",text:{body:message}};
}
