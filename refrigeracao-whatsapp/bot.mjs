import {isCommercialIntent} from "./selective.mjs";
import {OPTIONS,HANDOFF,entryChoice} from "./entry-menu.mjs";
// Atendimento empático e guiado da Leonardo Moreira Refrigeração.
// O bot nunca confirma preço final, visita, contrato ou compra sem avaliação do responsável.
export const PLATFORM_URL = "https://headless-qqhigtkprnz-leoadminr2-140a.wix-site-host.com/";
export const MENU = [
  "❄️ *LEONARDO MOREIRA* ❄️",
  "*REFRIGERAÇÃO*",
  "🔧 Instalação • Manutenção • Higienização",
  "",
  "*Como podemos ajudar hoje?*",
  "",
  "1️⃣ *Ar-condicionado*",
  "Instalação, manutenção e limpeza",
  "",
  "2️⃣ *Geladeiras, freezers e lavadoras*",
  "Consertos, compra e venda",
  "",
  "3️⃣ *Empresas e contratos*",
  "Serviços e manutenção preventiva",
  "",
  "4️⃣ *Agendamento e acompanhamento*",
  "Solicitações e protocolos",
  "",
  "5️⃣ *Falar com Leonardo Moreira*",
  "Técnico responsável pela manutenção",
  "",
  "💬 Atendimento automático. Digite o número ou conte o que precisa."
].join("\n");

export const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const COMPARISON_INTENT = /(?:\b(?:outros?|novos?|mais|demais)\s+(?:\w+\s+){0,2}(?:orcamentos?|cotacoes?|propostas?)\b|\b(?:pesquis\w*|compar\w*|busc\w*|procur\w*|peg\w*|faz\w*|solicit\w*|levant\w*|consult\w*)\s+(?:\w+\s+){0,4}(?:orcamentos|cotacoes|precos|valores|propostas)\b|\b(?:orcamento|cotacao|preco|valor)\s+(?:de|com|em)\s+outr[oa]s?\b)/;
const COMPARISON_REPLY = "Entendemos perfeitamente! 😊\n\nÉ importante, sim, pesquisar e comparar orçamentos antes de contratar um serviço.\n\n⭐ *Confira nossas avaliações no Google:*\nhttps://share.google/QTqpyBWNP4QKaFm7C\n\nSão feedbacks de clientes que contrataram nossos serviços de instalação, higienização (lavação) e manutenção.\n\n🌐 *Conheça também nossa página:*\nhttps://headless-qqhigtkprnz-leoadminr2-140a.wix-site-host.com/\n\nPrezamos pela qualidade, pelos procedimentos técnicos, pela transparência e pela garantia dos nossos serviços.\n\nEstamos à disposição! 🤝\n\n❄️ *Leonardo Moreira Refrigeração*";
const HUMAN_REPLY = "👨‍🔧 Você será direcionado para falar com *Leonardo Moreira*, técnico responsável pela manutenção.\n\nPor favor, descreva brevemente sua necessidade. Assim, poderemos dar continuidade ao seu atendimento com mais agilidade.\n\nPara voltar ao atendimento automático, digite *MENU*.";
const RESIDENTIAL_MENU = "🏠 *Atendimento residencial*\n\n1️⃣ *Instalação de ar-condicionado*\n\n2️⃣ *Manutenção e consertos*\n\n3️⃣ *Limpeza profunda*\n\nResponda com o número ou conte seu problema.\nDigite *0* para voltar.";
const BUSINESS_MENU = "🏢 *Atendimento para empresas*\n\n1️⃣ *Manutenção e consertos*\n\n2️⃣ *Limpeza profunda*\n\n3️⃣ *Contrato preventivo e periódico*\n\nResponda com o número ou descreva sua necessidade.\nDigite *0* para voltar.";
const MARKET_MENU = "♻️ *Compra e venda de equipamentos*\n\n1️⃣ *Quero comprar*\n\n2️⃣ *Quero vender*\n\nGeladeiras, ar-condicionado e máquinas de lavar. Disponibilidade e condições serão confirmadas por Leonardo.\nDigite *0* para voltar.";
const AIR_MENU = "❄️ *Ar-condicionado Split e de janela*\n\n1️⃣ *Instalação*\n\n2️⃣ *Manutenção e consertos*\n\n3️⃣ *Limpeza profunda*\n\nResponda com o número ou descreva o serviço.\nDigite *0* para voltar.";
const APPLIANCE_MENU = "🏠 *Geladeiras, freezers e máquinas de lavar*\n\n1️⃣ *Manutenção e consertos*\n\n2️⃣ *Comprar equipamento*\n\n3️⃣ *Vender equipamento*\n\nResponda com o número ou conte o problema.\nDigite *0* para voltar.";
const SCHEDULE_MENU = "🗓️ *Agendamento e acompanhamento*\n\n1️⃣ *Solicitar atendimento online*\n\n2️⃣ *Consultar protocolo*\n\nAgendamentos só são confirmados após retorno de Leonardo.\nDigite *0* para voltar.";

const SALE_MEDIA_REPLY = "📷 Para que Leonardo possa avaliar o equipamento, envie *1 foto* mostrando o estado geral e *1 vídeo curto* mostrando o funcionamento ou eventual defeito. Pode enviar aqui mesmo, em qualquer ordem.\n\nDepois seguimos com os detalhes da proposta. Para voltar ao menu, digite *0*.";
const SALE_EXPLANATION = "♻️ Sim, trabalhamos com a avaliação de propostas de venda de geladeiras, freezers, ar-condicionado e máquinas de lavar, inclusive em funcionamento. Leonardo analisa o estado do equipamento antes de confirmar qualquer compra.";

function human(stage, data) {
  return {stage, mode:"human", data, reply:HUMAN_REPLY};
}
function orderFlow(servico, previous={}, extra={}) {
  const data={...previous,...extra,servico,fotos:Number(previous.fotos || 0)};
  if(servico.startsWith("Venda")){
    const saleData={...data,fotos:0,videoRecebido:false,mediaItems:[],guided:false};
    if(!saleData.cliente)
      return {stage:"nome",mode:"bot",data:saleData,reply:SALE_EXPLANATION+"\n\nPara começar, gostaria de saber seu nome. Como posso chamar você?"};
    if(!saleData.bairro)
      return {stage:"bairro",mode:"bot",data:saleData,reply:SALE_EXPLANATION+"\n\nEm qual bairro e cidade fica o equipamento?"};
    return {stage:"venda_midia",mode:"bot",data:saleData,reply:SALE_EXPLANATION+"\n\n"+SALE_MEDIA_REPLY};
  }
  if (serviceType(norm(servico)) && !servico.startsWith("Contrato") && data.tipoAtendimento!=="Empresarial") {
    return {stage:"nome",mode:"bot",data:{...data,guided:true},reply:"Vou entender sua necessidade antes de apresentar qualquer valor.\n\n"+nameQuestion};
  }
  const isCompany=data.tipoAtendimento==="Empresarial";
  const intro=servico.startsWith("Compra") || servico.startsWith("Venda")
    ? "Vou organizar sua consulta, sem compromisso."
    : servico.startsWith("Contrato")
    ? "Vou reunir os detalhes para uma proposta adequada à sua empresa."
    : "Perfeito! Vou organizar as informações para avaliarmos seu atendimento.";
  if(servico.startsWith("Compra") && data.cliente){
    return {stage:data.bairro?"equipamento":"bairro",mode:"bot",data,
      reply:data.bairro?askEquipment(data):"Em qual bairro e cidade será o atendimento?"};
  }
  return isCompany && !data.empresa
    ? {stage:"empresa",mode:"bot",data,reply:intro+"\n\nQual é o nome da empresa ou estabelecimento?"}
    : {stage:"nome",mode:"bot",data,reply:intro+"\n\nComo posso chamar você? Informe seu nome, por favor."};
}
function route(raw, previous={}) {
  const t=norm(raw);
  if(t==="1" || /\b(instalar|instalacao)\b/.test(t)) return orderFlow("Instalação de ar-condicionado",previous);
  if(t==="2" || /(manutencao|conserto|reparo|defeito|nao gela|nao liga|nao centrifuga|vazamento)/.test(t))
    return orderFlow("Manutenção e consertos",previous);
  if(t==="3" || /(limpeza|higienizac|higieniza)/.test(t))
    return orderFlow("Limpeza profunda e higienização",previous);
  return null;
}
function marketIntent(t) {
  // "Você compra?" = cliente quer vender; "vocês vendem?" = cliente quer comprar.
  if (/\b(voce|voces|vc|vcs)\s+(?:tambem\s+)?compra(?:m)?\b/.test(t)) return "Venda de equipamento";
  if (/\b(venda|vender|vendo)\b/.test(t) && !/compra e venda/.test(t)) return "Venda de equipamento";
  if (/\b(voce|voces|vc|vcs)\s+(?:tambem\s+)?vende(?:m)?\b/.test(t)) return "Compra de equipamento";
  if (/^(compra|comprar)[.!? ]*$/.test(t) || /\b(quero|pretendo|gostaria|preciso|queria)\s+(?:de\s+)?comprar\b/.test(t)) return "Compra de equipamento";
  return "";
}
function initialIntent(t, previous={}) {
  const market=marketIntent(t);
  if(market)return orderFlow(market,previous,{guided:false,relato:[previous.relato,t].filter(Boolean).join(" ").slice(-800)});
  // Compatibilidade: antigas opções 6-8 permanecem aceitas, mas não aparecem no menu.
  if(t==="6" || /contrato|preventiva|periodic/.test(t))
    return orderFlow("Contrato de manutenção e limpeza",previous,{tipoAtendimento:"Empresarial"});
  if(t==="3" || /empresarial|\bempresa\b|comercio|escritorio/.test(t))
    return {stage:"empresa_escolha",mode:"bot",data:{...previous,tipoAtendimento:"Empresarial"},reply:BUSINESS_MENU};
  if(t==="4" || /agendamento|agendar|acompanhar|protocolo|andamento do pedido/.test(t))
    return {stage:"agenda_escolha",mode:"bot",data:{...previous},reply:SCHEDULE_MENU};
  if(/\b(quero|pretendo|gostaria|preciso)\s+vender\b/.test(t)) return orderFlow("Venda de equipamento",previous);
  if(/\b(quero|pretendo|gostaria|preciso)\s+comprar\b/.test(t)) return orderFlow("Compra de equipamento",previous);
  if(t==="7" || /compra e venda|comprar|vender/.test(t))
    return {stage:"mercado",mode:"bot",data:{...previous},reply:MARKET_MENU};
  if(t==="8")return {stage:"protocolo",mode:"bot",data:{...previous},reply:"🧾 Envie o protocolo da solicitação. Se não tiver, informe seu nome e bairro. Leonardo verificará o andamento antes de informar qualquer status."};
  if(t==="1")return {stage:"ar_escolha",mode:"bot",data:{...previous},reply:AIR_MENU};
  if(t==="2")return {stage:"eletro_escolha",mode:"bot",data:{...previous},reply:APPLIANCE_MENU};
  if(/residencial|minha casa|apartamento/.test(t))
    return {stage:"residencial",mode:"bot",data:{...previous,tipoAtendimento:"Residencial"},reply:RESIDENTIAL_MENU};
  if(/instalac|instalar|montar ventilador|puxar (?:o )?220/.test(t))return orderFlow(serviceType(t)||"Instalação de ar-condicionado",previous);
  if(serviceType(t)==="Manutenção e consertos" || /(manutencao|consert|reparo|defeito|nao gela|nao liga|nao centrifuga|parou de funcionar|vazamento)/.test(t))
    return orderFlow("Manutenção e consertos",previous);
  if(/limpeza|higieniz/.test(t))return orderFlow("Limpeza profunda e higienização",previous);
  if(/ar condicionado|split|modelo de janela/.test(t))
    return {stage:"ar_escolha",mode:"bot",data:{...previous},reply:AIR_MENU};
  if(/geladeira|freezer|maquina de lavar|lavadora|lava e seca|frigobar|cervejeira|adega|bebedouro|expositor|balcao refrigerado|camara fria/.test(t))
    return {stage:"eletro_escolha",mode:"bot",data:{...previous},reply:APPLIANCE_MENU};
  return null;
}
export function price(text, selected="") {
  const t=norm(text),s=norm(selected);
  if(/compressor/.test(t))return "A mão de obra para troca de compressor começa em R$ 550,00. Peças e condições precisam de avaliação.";
  if(/maquina de lavar|lavadora/.test(t) || /maquina de lavar|lavadora/.test(s))
    return "Para máquina de lavar, o valor depende do defeito e do diagnóstico. Posso organizar uma avaliação, sem compromisso de orçamento final.";
  if(/contrato|empresa/.test(t) || /contrato/.test(s))
    return "Os contratos e serviços empresariais são planejados conforme quantidade de equipamentos, frequência e local. Podemos solicitar uma proposta personalizada.";
  if(/instalac/.test(t) || /instalac/.test(s))
    return "A instalação de ar-condicionado começa em R$ 650,00 de mão de obra, sujeita à avaliação da infraestrutura.";
  if(/limpeza|higieniza/.test(t) || /limpeza|higieniza/.test(s))
    return "No fim de semana, a higienização padrão de split ou janela custa R$ 280,00 por aparelho para uma ou duas unidades, ou R$ 250,00 por aparelho quando são três ou mais na mesma residência; condições especiais de acesso exigem avaliação. "+evening;
  if(/geladeira|freezer/.test(t) || /geladeira|freezer/.test(s))
    return "O atendimento de manutenção de geladeira começa em R$ 280,00 e depende do diagnóstico. Freezers e outros casos exigem avaliação.";
  return "Os valores dependem do serviço e das condições do equipamento. Diga se procura instalação, limpeza, manutenção ou contrato para eu orientar melhor.";
}
function askEquipment(data) {
  const t=norm(data.servico), history=norm(data.relato);
  if(t.includes("contrato"))return "Quantos equipamentos sua empresa precisa incluir na manutenção preventiva?";
  if(t.includes("compra"))return "Qual equipamento você procura comprar? Pode dizer o tipo e a capacidade, se souber.";
  if(t.includes("venda"))return "Qual é o equipamento que deseja vender? Informe marca, modelo e estado de funcionamento, se souber.";
  if(t.includes("ventilador"))return "Quantos ventiladores de teto você precisa instalar?";
  if(t.includes("eletrica"))return "O circuito de 220 V já existe ou será necessário puxar um circuito do quadro?";
  if(t.includes("instalacao"))return "O ar-condicionado que será instalado é split ou de janela? Se souber, diga os BTUs.";
  if(t.includes("limpeza") && /cervejeira|frigobar|adega|bebedouro|expositor|balcao|camara fria|freezer|geladeira/.test(history))
    return "Quantos equipamentos desse tipo precisam de limpeza?";
  if(t.includes("limpeza"))return "O ar-condicionado é split ou de janela?";
  return "Qual equipamento precisa de manutenção e qual é o sintoma principal? Marca e modelo ajudam, se souber.";
}
function askPreference(data) {
  if(norm(data.servico).includes("venda"))return "Qual período é melhor para Leonardo entrar em contato? O equipamento está disponível para retirada no bairro informado?";
  return /compra/.test(norm(data.servico))
    ? "Qual período é melhor para Leonardo entrar em contato e confirmar a disponibilidade?"
    : /contrato/.test(norm(data.servico))
    ? "Você prefere contato para planejar a proposta ou quer sugerir uma data de avaliação no local? A disponibilidade será confirmada."
    : "Qual dia ou período seria melhor para uma visita? É apenas uma preferência: Leonardo confirmará a disponibilidade antes de agendar.";
}
function review(data) {
  const lines=[
    "🧾 *Confira sua solicitação*",
    "Serviço: "+data.servico,
    "Atendimento: "+(data.tipoAtendimento || "A definir"),
    ...(data.empresa ? ["Empresa: "+data.empresa] : []),
    "Contato: "+data.cliente,
    "Bairro / cidade: "+data.bairro,
    "Equipamento / detalhes: "+data.equipamento,
    ...(norm(data.servico).includes("venda") ? ["Valor pretendido pelo vendedor: "+(data.valorPretendido||"Não informado"),"Valor negociável: "+(data.valorNegociavel||"Não informado")] : []),
    "Preferência: "+data.preferencia,
    ...(norm(data.servico).includes("venda") ? ["Imagens: foto e vídeo enviados nesta conversa do WhatsApp"] : []),
    "",
    "Para autorizar o registro desses dados para o atendimento, responda *SIM*.",
    "Para desistir, responda *CANCELAR*.",
    "",
    "Nenhuma visita, orçamento ou negociação está confirmada neste momento."
  ];
  return lines.join("\n");
}
const welcome = "Olá! 👋 Você está no atendimento automático da Leonardo Moreira Refrigeração.";
const nameQuestion = "Como posso chamar você?";
const neighborhoodQuestion = "Em qual bairro será o atendimento?";
const bairroConhecido = text => /^(?:bairro\s+)?(?:iraja|madureira|meier|penha|quintino|vaz lobo|bras de pina|nilopolis|piedade|cascadura|engenho de dentro|del castilho|bonsucesso|tijuca|jacarepagua|campo grande|taquara|bangu|copacabana|ipanema|centro|ramos|olaria|vila da penha|ilha do governador|duque de caxias)(?:\s*,\s*(?:rj|rio de janeiro))?$/.test(norm(text));
const streetNumber = /\b\d+[a-z]?\b|s\s*\/\s*n|sem n[uú]mero/i;
const streetPrefix = /^(rua|r\.|avenida|av\.|estrada|travessa|praca|alameda|rodovia)\s/i;
const addressQuestion = "Qual é o endereço do serviço? Envie a rua, o número (ou s/n), o bairro e a cidade. Pode mandar em mensagens separadas.";
const serviceQuestion = "O que você precisa fazer e em qual aparelho?";
const timing = /^(hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|de manha|manha|tarde|noite|a combinar|sem preferencia|\d{1,2}\/\d{1,2})\b/;
const ack = /^(ok|obrigad[oa]|valeu|certo|beleza|blz|👍)[.! ]*$/;
function serviceType(text) {
  const t=norm(text);
  if (/\b(ventilador(?:es)?(?: de teto)?)\b/.test(t) && /instalac|instalar|montar|colocar/.test(t))
    return "Instalação de ventilador de teto";
  if (/\b(eletrica|eletrico|220\s*v?|circuito|disjuntor|quadro)\b/.test(t) &&
      /instalac|instalar|puxar|passar fio|preparar ponto|adequac|fazer (?:a )?(?:parte )?eletrica/.test(t) &&
      /ar[ -]?condicionado|split|220|quarto|circuito/.test(t))
    return "Instalação elétrica para ar-condicionado";
  if (/instalac|instalar|montagem de (?:split|ar[ -]?condicionado)/.test(t))
    return "Instalação de ar-condicionado";
  if (/limpeza|higieniz|lavagem|lavacao|limpar|lava(?:r|cao) (?:de |da |do )?(?:ar|condensadora|evaporadora)/.test(t))
    return "Limpeza profunda e higienização";
  if (/manutencao|consert|reparo|defeito|reoperac|carga de gas|troca (?:de |do )?(?:compressor|motor|placa|rolamento|retentor)|nao (?:esta )?(?:gelando|refrigerando|esfriando|congelando|ligando|centrifugando|drenando|desligando)|nao (?:gela|refrigera|esfria|congela|liga|centrifuga|drena|desliga|gira|sai agua)|sem gelar|parou|vazando|pingando|barulho|ruido|gelo excessivo|congelando (?:demais|tudo)|so (?:o )?(?:agitador|freezer) funciona|disjuntor (?:cai|desarma)|desarmando o disjuntor|desarma (?:o )?disjuntor|compressor nao (?:liga|parte)|suc[cç]ao congelando|tubo de suc[cç]ao (?:congelando|congela)|so ventila|so congela|(?:em cima|em baixo) nao (?:gela|funciona)|parte (?:de cima|de baixo) (?:nao funciona|nao gela)|erro [a-z]?\d+/.test(t))
    return "Manutenção e consertos";
  return "";
}
function cleaningProcedure(detail="") {
  const t=norm(detail);
  if (/janela|split|ar[ -]?condicionado/.test(t)) {
    const units=/janela/.test(t)?"higienização das serpentinas evaporadora e condensadora":"higienização da evaporadora e da condensadora";
    return ["Nossa higienização é profunda, não se resume à limpeza dos filtros.","🔧 *Procedimentos inclusos:*","🛠️ Desmontagem técnica dos componentes laváveis.","🧼 Lavagem individual das peças.","❄️ "+units.charAt(0).toUpperCase()+units.slice(1)+".","💨 Limpeza dos filtros, turbina ou ventilador.","💧 Limpeza da bandeja e drenagem.","🛡️ Proteção dos componentes elétricos e eletrônicos.","✅ Remontagem e teste de funcionamento.","🌿 Esse cuidado ajuda a recuperar a circulação de ar, a eficiência da refrigeração e a reduzir odores causados pela sujeira."].join("\n\n");
  }
  return ["Nossa limpeza é técnica e completa.","🛠️ Desmontagem dos componentes laváveis.","🧼 Higienização individual das peças e dos componentes adequados ao tipo de equipamento.","🛡️ Proteção da parte elétrica.","✅ Remontagem e teste de funcionamento.","📋 O procedimento é definido conforme o aparelho e as condições de acesso."].join("\n\n");
}
function explainService(service) {
  if (service==="Instalação de ventilador de teto")
    return "Conferimos o ponto elétrico, a fixação e as condições do local antes de definir o serviço. A instalação será executada conforme a segurança do ambiente.";
  if (service==="Instalação elétrica para ar-condicionado")
    return "Avaliamos o quadro, a alimentação elétrica, o trajeto e as proteções exigidas pelo aparelho antes de propor a adequação. O orçamento elétrico é separado do de instalação do ar.";
  if (service?.startsWith("Instalação"))
    return "Antes de orçar, conferimos o aparelho, a parte elétrica e o acesso. Na instalação de split, realizamos teste de estanqueidade com nitrogênio, vácuo abaixo de 500 microns, carga por balança quando necessária e teste de funcionamento.";
  if (service?.startsWith("Limpeza"))
    return cleaningProcedure();
  if (service?.startsWith("Manutenção"))
    return "Primeiro entendemos o defeito. Leonardo avalia a causa e apresenta as peças, a mão de obra e o valor para aprovação antes do reparo.";
  return "Entendemos sua necessidade e explicamos o procedimento, os materiais e o valor antes da execução.";
}
function contactDetails(raw) {
  const fields={};
  const intro=raw.match(/(?:^|[.,!;]\s*|\b(?:oi|olá)[ ,]+)(?:sou (?:o |a )?|me chamo |meu nome é )([\p{L}'’-]+(?: [\p{L}'’-]+){0,4}?)(?=,|[.!;]|\s+(?:do bairro|do|da|de|moro|e quero|e preciso)\s|$)/iu);
  if (intro && !/\b(cliente|técnico|síndico|responsável)\b/i.test(intro[1])) fields.cliente=intro[1];
  const location=raw.match(/\b(?:no bairro |meu bairro é |moro (?:em|no|na) )([^,.;!?\n]+)/iu)
    || (intro && raw.slice(intro.index+intro[0].length).match(/^,?\s+(?:do bairro|de|da|do)\s+([^,.;!?\n]+)/iu));
  if(location){
    const value=location[1].split(/\s+(?:e (?:quero|preciso|gostaria)|no \d|no quinto andar)\b/i)[0].trim();
    if(/^[\p{L}\d][\p{L}\d '’-]{0,59}$/u.test(value))fields.bairro=value;
  }
  return fields;
}
function elevated(text) {
  return /\b(?:\d+\s*[º°o]?|primeiro|segundo|terceiro|quarto|quinto|sexto|setimo|oitavo|nono|decimo)\s+andar\b/.test(text);
}
function nextDetail(data) {
  const history=norm(data.relato);
  if (data.servico==="Instalação elétrica para ar-condicionado" || data.servico==="Instalação de ventilador de teto")
    return askEquipment(data);
  if (data.servico?.startsWith("Instalação") && elevated(history) && !/varanda|sacada|fachada/.test(history))
    return "Como o serviço é em andar elevado, precisamos conferir o acesso. A unidade externa vai ficar na varanda ou na fachada do prédio?";
  if (data.servico?.startsWith("Manutenção") && /geladeira|freezer/.test(history) && /parou|nao gel|sem gel/.test(history))
    return "Você percebeu a perda de refrigeração no aparelho inteiro ou só em um compartimento?";
  if (/split|janela/.test(history)) {
    if (data.servico?.startsWith("Instalação"))
      return /ponto eletrico|220|tomada|disjuntor/.test(history)
        ? "Como é o acesso ao local onde ficará a unidade externa?"
        : "Já existe um ponto elétrico preparado no local da instalação?";
    if (data.servico?.startsWith("Limpeza"))
      return "Há algum detalhe que devemos considerar, como gotejamento ou dificuldade de acesso? Se estiver tudo normal, pode dizer “limpeza de rotina”.";
  }
  return data.servico?askEquipment(data):serviceQuestion;
}

const PAYMENT_METHODS = "💳 *Formas de pagamento*\n\n💳 Cartão de crédito\n💳 Cartão de débito\n📲 Pix";
const PAYMENT_INTENT = /\b(?:cartao|credito|debito|pix|pagamento|parcel\w*)\b/;
const PAYMENT_TERMS = /parcel|\bjuros\b|\btaxa[s]?\b|\bdesconto\b|\bchave pix\b|\b(?:em|ate)\s*\d+\s*(?:x|vezes)\b/;
function serviceAnswer(t, service) {
  const answers=[];
  if (/nota fiscal|recibo|emite nota|emissao de nota/.test(t))
    answers.push("Sobre nota fiscal ou recibo, Leonardo confirma a forma de emissão antes do fechamento. Não vou prometer um documento sem essa confirmação.");
  if (/garantia/.test(t))
    answers.push("As condições e o prazo de garantia são informados conforme o serviço e registrados no orçamento. Leonardo confirma os detalhes antes da aprovação.");
  if (PAYMENT_INTENT.test(t))
    answers.push(PAYMENT_METHODS+(PAYMENT_TERMS.test(t)?"\n\nLeonardo confirma condições específicas, como parcelamento, taxas ou dados do Pix, antes do fechamento.":""));
  if (/atendem? (?:em |no |na )|area de atendimento|bairros? que atende/.test(t))
    answers.push("Podemos consultar a disponibilidade para o seu bairro antes de confirmar uma visita.");
  if (/horario de atendimento|atende domingo|atende sabado|tem horario/.test(t))
    answers.push(weekend+"\n"+evening+"\n"+pending);
  if (service?.startsWith("Instalação") && /materia(is|l)|tubulacao|suporte/.test(t))
    answers.push("Na instalação padrão, o cliente fornece o aparelho e os materiais. Leonardo confere o que será necessário para o seu local antes de fechar o orçamento.");
  if (service?.startsWith("Instalação") && /eletric|220\s*v|tomada|disjuntor/.test(t))
    answers.push("A instalação padrão considera um ponto elétrico adequado disponível. Se precisar de adequação, Leonardo avalia essa parte separadamente antes de fechar o valor.");
  if (service?.startsWith("Manutenção") && /abat|descont.*visita|visita.*descont/.test(t))
    answers.push("Se você aprovar o conserto, o valor da visita técnica é abatido. Leonardo apresenta o orçamento do reparo após o diagnóstico.");
  if (/como (voces |voce |a empresa )?(trabalha|funciona)|o que (inclui|esta incluso|esta incluido)|como e (feita|feito)/.test(t))
    answers.push(explainService(service));
  return answers.join("\n\n");
}

function beginService(data,raw,service,greet) {
  const info={...data,guided:true,relato:raw,servico:service};
  if(!service){return {stage:"assunto",mode:"bot",data:info,reply:"Qual equipamento ou serviço precisa de atendimento? Pode explicar com suas palavras."};}
  const nextStage=!info.cliente?"nome":!info.bairro?"bairro_inicial":"necessidade";
  const introduction=""; // A abertura é centralizada em advance().
  const t=norm(raw);
  const fridge=service.startsWith("Manutenção") && /geladeira|refrigerador/.test(t) && /parou|nao gel|sem gel|nao esta gelando/.test(t);
  const windowWash=service.startsWith("Limpeza") && /janela/.test(t);
  const upstairs=service.startsWith("Instalação") && elevated(t);
  if (fridge || windowWash || upstairs) {
    info.triagemDireta=true;
    let prompt=nextDetail(info);
    if(fridge) prompt=/freezer|parte de (baixo|cima)|compartimento/.test(t)
      ? "Há quanto tempo você percebeu essa mudança?" : "O freezer também parou de gelar ou o problema está só na parte de baixo?";
    if(windowWash) prompt=/acesso (simples|facil)|facil acesso|terreo/.test(t)
      ? "É uma unidade ou são vários aparelhos?" : "O aparelho fica em local de fácil acesso para a limpeza?";
    const intro=fridge?"Na visita, Leonardo verifica a causa antes de indicar peças ou reparos.":windowWash?cleaningProcedure(t):"";
    if(windowWash)info.higienizacaoExplicada=true;
    return {stage:"necessidade",mode:"bot",data:info,reply:[introduction,intro,prompt].filter(Boolean).join("\n\n")};
  }
  const accessFirst=nextStage==="necessidade" && service.startsWith("Instalação") && elevated(t);
  const opening=nextStage==="nome"?"Vamos entender seu pedido antes de falar de valores.":((/\?|como funciona|como trabalham/.test(t) && serviceAnswer(t,service)) || (accessFirst?"":explainService(service)));
  const prompt=nextStage==="nome"?nameQuestion:nextStage==="bairro_inicial"?neighborhoodQuestion:nextDetail(info);
  return {stage:nextStage,mode:"bot",data:info,reply:[introduction,opening,prompt].filter(Boolean).join("\n\n")};
}

function cleaningQuantity(value) {
  const t=norm(value);
  const words={um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10};
  const match=t.match(/\b(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s*(?:x\s*)?(?:aparelhos?|unidades?|splits?|ares?[- ]condicionados?|ares?\s+de janela)\b/);
  const bare=t.match(/^(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)[.! ]*$/);
  const key=(match||bare)?.[1];
  return key?(words[key]||Number(key)):0;
}
function cleaningSameResidence(value) {
  const t=norm(value);
  if(/\b(?:casas|residencias|enderecos|locais)\s+(?:diferentes|distintos|separados)|\b(?:outra casa|outro endereco|cada casa|cada residencia)\b/.test(t))return false;
  if(/\b(?:mesma casa|mesma residencia|mesmo endereco|mesmo apartamento|mesmo imovel)\b/.test(t))return true;
  return null;
}
function quote(data) {
  const detail=norm(data.equipamento);
  if (data.servico.startsWith("Manutenção"))
    return ["🔧 *Visita técnica*","🔎 Leonardo avalia o aparelho e identifica a causa do problema.","📋 Explicação do diagnóstico e apresentação do orçamento do reparo antes da execução.","💰 *Valor da visita · R$ 120,00*","✅ O valor da visita é abatido se você aprovar o conserto.","📦 Peças e mão de obra do reparo serão orçadas após o diagnóstico.",PAYMENT_METHODS].join("\n\n");
  if (data.servico==="Instalação de ventilador de teto" || data.servico==="Instalação elétrica para ar-condicionado") return null;
  if (data.servico.startsWith("Instalação") && /fachada|andaime|rapel|precis[ao] (?:puxar|instalar) (?:o )?220/.test(detail)) return null;
  if (data.servico.startsWith("Instalação") && /split/.test(detail))
    return ["❄️ *Instalação padrão de split*","Trabalhamos com instalação profissional, prezando pela segurança, eficiência e durabilidade do equipamento.","🔧 *Procedimentos inclusos:*","📍 Posicionamento e fixação das unidades interna e externa.","🔩 Interligação das tubulações frigoríficas.","⚡ Interligação elétrica entre as unidades.","💧 Instalação e teste do dreno.","🛡️ Teste de estanqueidade com nitrogênio para verificar possíveis vazamentos.","🔬 Processo de vácuo abaixo de 500 microns para remover ar e umidade do sistema. Carga de refrigerante por balança quando necessária.","🌡️ Teste de funcionamento e conferência final.","━━━━━━━━━━━━━━━━","💰 *Investimento*","*Mão de obra · a partir de R$ 650,00 por aparelho*","📦 O cliente fornece o aparelho e os materiais. Podemos também orçar o fornecimento dos materiais.","🛠️ Acesso especial e adequação elétrica exigem avaliação separada.",PAYMENT_METHODS].join("\n\n");
  if (data.servico.startsWith("Limpeza") && /acesso dificil|dificil acesso|fachada|andaime|rapel|nao (?:e |tem )?(?:de )?facil acesso/.test(detail)) return null;
  if (data.servico.startsWith("Limpeza") && /janela|split/.test(detail)) {
    const count=data.limpezaQuantidade||1;
    const cents=count>=3 && data.limpezaMesmoEndereco===true?250:280;
    const unit="R$ "+cents+",00";
    const total=count>1?"\n\nQuantidade: "+count+" aparelhos · Total: R$ "+(count*cents).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2}):"";
    if (unit) return "❄️ *Higienização profunda de ar-condicionado*\n\n"+cleaningProcedure(detail)+"\n\n━━━━━━━━━━━━━━━━\n\n💰 *Fim de semana · "+unit+" por aparelho*"+total+"\n\n"+PAYMENT_METHODS;
  }
  return null;
}
function guidedReview(data) {
  return ["Confira os dados do pedido:",data.cliente,data.endereco,"Serviço: "+data.servico,"Detalhes: "+data.equipamento,"Preferência: "+(data.preferencia||"A combinar"),"Responda CONFIRMAR para confirmar os dados e registrar o pedido, ou CORRIGIR para ajustar. Leonardo confirmará a disponibilidade do horário."].join("\n");
}
function guidedStep(stage,data,raw,t) {
  const next=(stage,reply)=>({stage,mode:"bot",data,reply});
  const accepted=/^(?:sim|aceito|quero|(?:por mim )?pode (?:seguir|marcar|agendar|confirmar|registrar)|quero seguir|vamos seguir|fechado|de acordo|tudo certo|esta certo|confirmo|confirmar)[.! ]*$/.test(t);
  const correctedNumber=["aceite_orcamento","revisao_guiada","endereco_final"].includes(stage) && !/\?|\bnao\b/.test(t) && t.match(/\b(?:numero (?:da casa |do imovel |certo |correto )?(?:e |eh |para )?|corrigindo o numero (?:para )?)(\d+[a-z]?)\s*[.!]?$/);
  if(correctedNumber){
    data.numeroInformado=correctedNumber[1];
    if(data.endereco){
      const number=/(,\s*|\bn[º°.]\s*)(?:\d+[a-z]?|s\/n)(?=\s*(?:[,·]|$))/i;
      if(!number.test(data.endereco)){
        data.enderecoPartes=[];
        delete data.endereco;
        if(stage==="revisao_guiada")return next("ajustar_endereco","Anotei o número "+data.numeroInformado+". Para conferir o endereço, envie a rua, o número e a cidade.");
      }else{
        data.endereco=data.endereco.replace(number,(_,prefix)=>prefix+data.numeroInformado);
        data.enderecoPartes=[data.endereco];
        if(stage==="revisao_guiada")return next(stage,guidedReview(data));
      }
    }
    if(stage==="endereco_final")return next(stage,"Anotei o número "+data.numeroInformado+". Qual é a rua e a cidade?");
  }
  const question = /\?/.test(raw) || /^(quanto|qual (?:o )?(?:valor|preco)|como funciona|inclui|aceita[m]? |tem garantia|voces fazem)/.test(t);
  if (question && !marketIntent(t)) {
    const answer = serviceAnswer(t, data.servico || serviceType(t));
    const resume = {nome:nameQuestion,bairro_inicial:neighborhoodQuestion,necessidade:serviceQuestion,aceite_orcamento:"Quer seguir com a solicitação?",endereco_final:addressQuestion};
    if (answer) return next(stage, answer+(resume[stage]?"\n\n"+resume[stage]:""));
    const pricing = /quanto|preco|valor|custa|cobram/.test(t);
    if (pricing && ["nome","bairro_inicial"].includes(stage))
      return next(stage, explainService(data.servico || serviceType(t))+"\n\n"+resume[stage]);
    if (!(stage==="necessidade" && (pricing || serviceType(t))) && !(stage==="nome" && serviceType(t)))
      return {stage,mode:"human",data:{...data,duvidaCliente:raw},reply:"Vou deixar sua pergunta e o que você já contou com o Leonardo, para ele responder por aqui."};
  }
  if(stage==="identificacao_aceite"){
    const fields=contactDetails(raw);
    const neededName=!data.cliente;
    Object.assign(data,fields);
    if(!data.cliente){
      if(!/^[\p{L}][\p{L}'’ -]{1,79}$/u.test(raw))return next(stage,nameQuestion);
      data.cliente=raw;
    }else if(!neededName && !data.bairro && !fields.cliente)data.bairro=raw;
    if(!data.bairro)return next(stage,neighborhoodQuestion);
    return next("endereco_final",(data.numeroInformado?"Envie a rua e a cidade.":"Envie a rua, o número e a cidade.")+(data.numeroInformado?" Já anotei o número "+data.numeroInformado+".":""));
  }
  if (ack.test(t)) return next(stage,stage==="aceite_orcamento"?"Quer seguir? Responda SIM ou NÃO.":null);
  if (stage==="nome") {
    if (serviceType(t) || /comprar|ar.condicionado|orcamento/.test(t)) {
      data.relato=[data.relato,raw].filter(Boolean).join(" ").slice(-700);
      data.servico=serviceType(norm(data.relato));
      return next(stage,nameQuestion);
    }
    if(bairroConhecido(raw)) {data.bairro=raw;return next(stage,"Anotei *"+raw+"* como bairro. Para continuar, "+nameQuestion);}
    if (!/^[\p{L}][\p{L}'’ -]{1,79}$/u.test(raw)) return next(stage,nameQuestion);
    data.cliente=raw;
    if(data.bairro)return next("necessidade",nextDetail(data));
    return next("bairro_inicial",neighborhoodQuestion);
  }
  if (stage==="bairro_inicial" || stage==="endereco") {
    if(!data.cliente)return next("nome","Para continuar, "+nameQuestion);
    if(t===norm(data.cliente))return next(stage,neighborhoodQuestion);
    if(timing.test(t)){data.preferencia=raw;return next(stage,neighborhoodQuestion);}
    if(serviceType(t)){data.servico=serviceType(t);data.relato=raw;return next(stage,neighborhoodQuestion);}
    // Aproveita também endereços enviados espontaneamente ou em sessões anteriores.
    if(data.enderecoPartes?.length || streetPrefix.test(t) || streetNumber.test(raw)){
      const parts=data.enderecoPartes||[];
      if(!parts.some(p=>norm(p)===t))parts.push(raw);
      data.enderecoPartes=parts;
      const address=parts.join(", ");
      const suffix=address.split(streetNumber).at(-1).replace(/^[ ,;–-]+/,"");
      if(streetNumber.test(address) && suffix){
        data.endereco=address;data.bairro=suffix;
      }else if(parts.length>1 && !streetNumber.test(raw) && !streetPrefix.test(t)){
        data.bairro=raw;
      }else return next(stage,neighborhoodQuestion);
    }else data.bairro=raw;
    return next("necessidade","Obrigado, anotei *"+data.bairro+"*.\n\n"+(data.servico?nextDetail(data):serviceQuestion));
  }
  if(stage==="endereco_final" || stage==="ajustar_endereco"){
    if(timing.test(t)){data.preferencia=[data.preferencia,raw].filter(Boolean).join(" · ");return next(stage,"Anotei sua preferência. Falta completar o endereço.");}
    if(/^(sim|confirmar|confirmo)$/.test(t))return next(stage,"Envie o endereço para eu mostrar o pedido completo.");
    const parts=data.enderecoPartes||[];
    if(!parts.some(part=>norm(part)===t))parts.push(raw);
    data.enderecoPartes=parts;
    if(data.numeroInformado && parts.length && !parts.some(part=>streetNumber.test(part)) && streetPrefix.test(norm(parts[0]))){
      const [street,...locality]=parts[0].split(/,\s*/);
      parts.splice(0,1,street,data.numeroInformado,...locality);
    }
    const address=parts.join(", ");
    if(!streetNumber.test(address))return next(stage,"Qual é o número do imóvel? Se não houver, escreva s/n.");
    if(!/[a-z]{2}/i.test(norm(address).replace(streetNumber,"")))return next(stage,"Qual é o nome da rua?");
    const suffix=address.split(streetNumber).at(-1).replace(/^[ ,;–-]+/,"");
    if(!suffix && !data.bairro?.includes(","))return next(stage,"Em qual cidade fica esse endereço?");
    if(stage==="ajustar_endereco" && suffix)data.bairro=suffix;
    const includeBairro=data.bairro && !norm(address).includes(norm(data.bairro));
    data.endereco=includeBairro?address+" · Bairro: "+data.bairro:address;
    return next("revisao_guiada",guidedReview(data));
  }
  if(stage==="necessidade"){
    if(data.limpezaAguardandoEndereco){
      const same=cleaningSameResidence(raw)??(/^(sim|isso|correto)[.! ]*$/.test(t)?true:/^(nao|negativo)[.! ]*$/.test(t)?false:null);
      if(same===null)return next(stage,"Os aparelhos ficam na mesma residência? Pode responder sim ou não.");
      data.limpezaMesmoEndereco=same;
      delete data.limpezaAguardandoEndereco;
    } else if(data.triagemDireta && data.servico?.startsWith("Limpeza") && /janela/.test(norm(data.relato)) && !marketIntent(t)){
      const access=norm(data.relato+" "+raw);
      const difficult=/fachada|andaime|rapel|dificil|complicado|sem acesso|nao sei|nao tenho certeza|nao.*facil/.test(access) || /^(nao|negativo)[.! ]*$/.test(t);
      if(difficult)data.acessoAvaliar=true;
      else if(!/sim|facil|simples|terreo|tranquilo/.test(t) && !/facil acesso|acesso (simples|facil)|terreo/.test(norm(data.relato)))
        return next(stage,"Para calcular a limpeza, preciso saber se o aparelho fica em local de fácil acesso. Pode responder sim, não ou explicar como é o local.");
    }
    const market=marketIntent(t);
    if(market)return orderFlow(market,data,{guided:false,relato:[data.relato,raw].filter(Boolean).join(" ").slice(-800)});
    const history=[data.relato,raw].filter(Boolean).join(" ").slice(-800);
    data.servico=serviceType(t)||data.servico||serviceType(norm(history));
    if(!data.servico){
      const special=initialIntent(t,data);
      if(special && /Venda|Compra|Contrato/.test(special.data.servico||""))return {...special,data:{...special.data,guided:false}};
      data.relato=history;
      return next(stage,"Você precisa de instalação, limpeza, conserto, compra ou venda? Pode explicar com suas palavras.");
    }
    data.relato=history;
    if(!/janela|split|geladeira|freezer|lavadora|maquina|ar[ -]condicionado|refrigerador|cervejeira|frigobar|adega|bebedouro|expositor|balcao|camara fria|ventilador|condensadora|evaporadora/.test(norm(history)))
      return next(stage,askEquipment(data));
    if((data.servico==="Instalação de ar-condicionado" || (data.servico.startsWith("Limpeza") && /ar[ -]condicionado|climatizador/.test(norm(history)))) && !/janela|split/.test(norm(history)))
      return next(stage,"O ar-condicionado é split ou de janela? Se souber, informe também a capacidade em BTUs.");
    if(data.servico.startsWith("Manutenção") && !/nao |parou|vaz|barulho|ping|queb|gelando pouco|cheiro|ruido|falh|deslig|esquent|trav|trepid|erro|congel/.test(norm(history)) && !data.perguntouDefeito){
      data.perguntouDefeito=true;
      return next(stage,"O que acontece quando você liga o aparelho? Se ainda não souber, pode responder “preciso de avaliação”.");
    }
    if(data.triagemDireta && data.servico.startsWith("Limpeza") && /^(nao|dificil)[.! ]*$/.test(t))data.relato=history+" · acesso difícil";
    if(data.servico.startsWith("Limpeza") && /split|janela/.test(norm(history))){
      const count=cleaningQuantity(raw)||cleaningQuantity(data.relato)||data.limpezaQuantidade||1;
      data.limpezaQuantidade=count;
      const same=cleaningSameResidence(raw)??cleaningSameResidence(history);
      if(same!==null)data.limpezaMesmoEndereco=same;
      if(count>=3 && data.limpezaMesmoEndereco==null){
        data.limpezaAguardandoEndereco=true;
        return next(stage,"São "+count+" aparelhos na mesma residência? Nessa condição, o valor é R$ 250,00 por aparelho. Em residências diferentes, a tarifa individual é R$ 280,00.");
      }
    }
    data.equipamento=data.relato;
    const unresolvedAccess=data.triagemDireta && data.servico.startsWith("Instalação") && elevated(norm(history)) && !/varanda|sacada|terreo|facil acesso|acesso (facil|simples)/.test(norm(history));
    const estimate=data.acessoAvaliar || unresolvedAccess?null:quote(data);
    data.orcamento=estimate || "Avaliação de Leonardo pendente para definir mão de obra, materiais e valor total.";
    data.avaliacaoPendente=!estimate;
    delete data.interesseOrcamento;
    const message=estimate
      ? estimate+"\n\n"+windows(data)+"\n\nEsse orçamento atende ao que você procura?"
      : "*Orçamento sob avaliação*\nLeonardo vai conferir os detalhes e informar mão de obra, materiais e total. Quer seguir com a solicitação de avaliação?";
    return next("aceite_orcamento",message+"\n\n😊 Se quiser agendar ou tiver alguma dúvida sobre o procedimento, pode me dizer por aqui. O responsável técnico também pode auxiliar.");
  }
  if(stage==="aceite_orcamento"){
    if(accepted || correctedNumber && /^((por mim )?pode (marcar|agendar)|sim|aceito)[,. ]+(mas )?(o )?numero/.test(t)){

      data.interesseOrcamento=data.avaliacaoPendente?"Solicitou avaliação":"Quer seguir com o orçamento apresentado";
      if(data.triagemDireta && (!data.cliente || !data.bairro))return next("identificacao_aceite",data.cliente?neighborhoodQuestion:nameQuestion);
      if(!data.endereco){
        return next("endereco_final","Para completar o pedido, envie a rua, o número (ou s/n) e a cidade. Pode mandar em mensagens separadas."+(data.bairro?" Já anotei o bairro: "+data.bairro+".":""));
      }
      return next("revisao_guiada",guidedReview(data));
    }
    if(/^(nao|agora nao|nao quero|nao obrigado|nao obrigada)[.! ]*$/.test(t))
      return {stage:"encerrado",mode:"bot",data:{},reply:"Sem problemas! Agradecemos pela oportunidade de apresentar nosso trabalho. Se precisar futuramente, nossa equipe estará à disposição. Leonardo Moreira Refrigeração."};
    if(timing.test(t)){
      data.preferencia=[data.preferencia,raw].filter(Boolean).join(" · ").slice(-150);
      return next(stage,"Anotei sua preferência: "+data.preferencia+". Quer seguir? Responda SIM ou NÃO.");
    }
    return {stage,mode:"human",data:{...data,duvidaOrcamento:raw},reply:"Vou deixar sua dúvida com Leonardo. Ele dará continuidade por aqui."};
  }
  if(stage==="revisao_guiada"){
    if(accepted)return {stage:"encerrado",mode:"bot",data:{},reply:null,order:{...data}};
    if(timing.test(t)){
      data.preferencia=[data.preferencia,raw].filter(Boolean).join(" · ").slice(-150);
      return next(stage,guidedReview(data));
    }
    if(t==="corrigir")return next("campo_correcao","Qual dado quer corrigir? Escreva nome, endereço, serviço ou preferência.");
    return next(stage,"Para ajustar, escreva CORRIGIR. Para registrar os dados acima, responda CONFIRMAR.");
  }
  if(stage==="campo_correcao"){
    if(t==="nome")return next("ajustar_nome",nameQuestion);
    if(t==="endereco"){data.enderecoPartes=[];return next("ajustar_endereco",addressQuestion);}
    if(t==="servico"){data.relato="";data.servico="";return next("necessidade",serviceQuestion);}
    if(t==="preferencia")return next("ajustar_preferencia","Qual dia ou período você prefere?");
    return next(stage,"Qual campo deseja alterar: nome, endereço, serviço ou preferência?");
  }
  if(stage==="ajustar_nome"){data.cliente=raw;}
  else if(stage==="ajustar_preferencia"){data.preferencia=raw;}
  return next("revisao_guiada",guidedReview(data));
}

function advanceCore(session, incoming) {
  let stage=session?.stage||"menu",mode=session?.mode||"bot";
  const data={...(session?.data||{})};
  const raw=String(incoming?.text||"").trim().slice(0,1000),t=norm(raw);
  if(/^(menu|inicio|reiniciar|0)$/.test(t))return {stage:"menu",mode:"bot",data:{},reply:MENU};
  if(mode==="human" || data.handoffPending === true)return {stage,mode,data,reply:null};
  if(["menu","assunto"].includes(stage)&&/^(outros? assuntos?|romeu_outros|pessoal)$/.test(t))return {stage:"outro_assunto",mode:"human",data,reply:HANDOFF};
  if((!["endereco_final","ajustar_endereco","bairro_inicial","endereco"].includes(stage) && /^(5|9)$/.test(t)) || /^(humano|atendente|responsavel|(?:quero|preciso|gostaria de|posso|poderia)?\s*falar com (?:o )?(?:leonardo|responsavel|tecnico|atendente)|pessoa de verdade|atendimento humano)$/.test(t))
    return human(stage,data);
  if(/^(cancelar|desistir|cancela)$/.test(t))
    return {stage:"menu",mode:"bot",data:{},reply:"Tudo bem, sem problema. Não registrei nenhum novo pedido.\n\n"+MENU};
  if(["menu","assunto","nome","necessidade"].includes(stage)&&/\bsplit\b/.test(t)&&/\bjanela\b/.test(t)&&/\b(?:dreno|drenagem|escoamento)\b/.test(t)&&/\b(?:vazamento|vazando|falta de gas|perda de gas)\b/.test(t)&&!/\b(?:fumaca|faisca|incendio|choque|cheiro forte|cheiro de queimado)\b/.test(t)){
    return {stage:"multiplos_servicos",mode:"bot",data:{...data,guided:false,servico:"Manutenção e consertos",relato:[data.relato,raw].filter(Boolean).join(" ").slice(-1600)},reply:"Claro! Podemos avaliar os dois aparelhos. No split, precisamos localizar o vazamento e corrigir a causa antes de avaliar a reposição do fluido refrigerante. Por segurança, mantenha o aparelho desligado até a avaliação e evite fontes de ignição. No aparelho de janela, vamos verificar o dreno e as condições da instalação.\n\nEm qual bairro será o atendimento? Os dois aparelhos ficam no mesmo endereço?"};
  }
  if(/cheiro de queimado|fumaca|faisca|choque eletrico|principio de incendio|cheiro (?:forte )?de gas|vazamento de gas|r600a.*vazando/.test(t))
    return {stage,mode:"human",data,reply:"⚠️ *Prioridade: segurança.* Pare de utilizar o equipamento. Se houver suspeita de vazamento de gás refrigerante, afaste fontes de chama e evite acionar interruptores próximos. Se for seguro, interrompa a alimentação elétrica; em caso de fumaça, fogo ou risco imediato, acione a emergência. Não tente abrir ou reparar o aparelho. Vou direcionar seu relato ao Leonardo."};
  if (COMPARISON_INTENT.test(t)) return {stage,mode,data,reply:COMPARISON_REPLY};
  // Conversational intent takes precedence over menu routing, without authorizing an order.
  if (/\b(?:recursos humanos|analista d[eo] rh|vagas? (?:de |para )?(?:emprego|manutencao|trabalho)|recrutamento|processo seletivo|entrevista de emprego)\b/.test(t)) {
    return {stage:"outro_assunto",mode:"human",data:{...data,duvidaCliente:raw},reply:"Entendi! Seu contato é profissional, sobre oportunidades de trabalho. Vou deixar sua mensagem com Leonardo para ele conversar diretamente com você. Obrigado pelo contato!"};
  }
  if (/\b(?:acima d[ae] expectativa|fora d[eo] (?:meu )?orcamento|muito caro|muito cara|valor (?:esta |ficou )?(?:alto|elevado)|preco (?:esta |ficou )?(?:alto|elevado|caro)|mais caro do que)\b/.test(t)) {
    return {stage,mode:"human",data:{...data,duvidaOrcamento:raw},reply:COMPARISON_REPLY+"\n\nLeonardo pode avaliar as condições do serviço e conferir se existe uma alternativa adequada, sem comprometer a qualidade. Não vou prometer desconto sem avaliação."};
  }
  const equipmentAdvice = /\b(?:qual|melhor|alguma|que)\s+(?:a\s+)?marca\b|\b(?:marca|modelo)\s+(?:que\s+)?(?:voce |vc |voces )?(?:indica|recomenda)|\b(?:indica|recomenda)(?:r|cao)?\b.*\b(?:ar condicionado|split|marca|modelo)\b/.test(t);
  const thirdPartyPurchase = /\b(?:ela|ele|[a-z]{3,})\s+(?:vai|quer|pretende|esta querendo)\s+comprar\b.*\b(?:ar condicionado|split)\b/.test(t) && !/\b(?:eu|quero comprar de voces)\b/.test(t);
  if (equipmentAdvice || thirdPartyPurchase || (stage==="orientacao_compra" && !/\b(?:instalar|instalacao|limpeza|higienizacao|conserto|manutencao|agendar)\b/.test(t))) {
    const relato=[data.relato,raw].filter(Boolean).join(" ").slice(-1000);
    const model=/\b(?:midea|gree|lg|samsung|daikin|springer|elgin|hisense|agratto|inverter|btus?)\b/.test(t);
    const reply=model?"Recebi a referência do aparelho. Antes de comprar, precisamos conferir se a capacidade, a tensão e as dimensões são adequadas ao ambiente e à instalação. Qual é o tamanho aproximado do quarto em m² e ele recebe sol direto?":"Posso ajudar na escolha! Avaliamos a capacidade em BTUs, tecnologia inverter, eficiência energética, assistência técnica e tensão disponível, além da marca. Qual é o tamanho aproximado do ambiente em m² e ele recebe sol direto?";
    return {stage:"orientacao_compra",mode:"bot",data:{...data,relato,guided:false},reply};
  }
  const multipleServices = /\b(?:desinstal\w*|retir\w*|remov\w*)\b/.test(t) && /\b(?:reinstal\w*|instal\w*|mudanc\w*)\b/.test(t) && /\b(?:ar condicionado|split|condensadora)\b/.test(t.replaceAll("-"," ")) || /\b(?:ar[ -]condicionado|split)\b/.test(t) && /\b(?:instal\w*|desinstal\w*|higieniz\w*|limpez\w*)\b/.test(t) && /\b(?:geladeira|freezer|lavadora|maquina de lavar)\b/.test(t);
  if (multipleServices) {
    const relato=[data.relato,raw].filter(Boolean).join(" ").slice(-1200);
    return {stage:"multiplos_servicos",mode:"bot",data:{...data,relato,guided:false},reply:"Entendi que você precisa de mais de um serviço. Vou considerar todos os itens separadamente para que nenhum fique de fora. Para retirada e instalação, avaliamos recolhimento do refrigerante quando aplicável, tubulação, estanqueidade com nitrogênio, vácuo abaixo de 500 microns e testes. Para manutenção de outro aparelho, avaliamos o defeito antes de orçar. Quais são os bairros dos atendimentos e a capacidade do ar-condicionado, se souber?"};
  }
  if(stage==="multiplos_servicos"){
    return {stage,mode:"human",data:{...data,relato:[data.relato,raw].filter(Boolean).join(" ").slice(-1600)},reply:"Obrigado pelas informações! Vou deixar o conjunto de serviços e os detalhes que você enviou com Leonardo para preparar uma proposta completa, discriminando mão de obra, materiais e total. Não vou fechar valores ou horários sem essa avaliação."};
  }

  const intake=["menu","encerrado","assunto","nome","bairro_inicial","necessidade","mercado","eletro_escolha"].includes(stage);
  const supplied=intake?contactDetails(raw):{};
  Object.assign(data,supplied);
  const topic=data.servico || serviceType(t);
  const conditions=[];
  if (PAYMENT_INTENT.test(t) && PAYMENT_TERMS.test(t)) conditions.push("as condições de pagamento");
  if (/nota fiscal|recibo|emite nota|emissao de nota/.test(t)) conditions.push("a documentação fiscal");
  if (/atende domingo|atende sabado|horario de atendimento/.test(t)) conditions.push("a disponibilidade de horário");
  if (/garantia/.test(t)) conditions.push("a garantia");
  if (/tem desconto|faz por menos|preco negociavel/.test(t)) conditions.push("a possibilidade de desconto");
  if (/prazo de entrega/.test(t)) conditions.push("o prazo de entrega");
  const parts=t.split(/\?+|\s+e\s+(?=(?:voces?|qual|quando|quem|como|quanto|por que|tem|aceita|fazem)\b)/).map(part=>part.trim()).filter(Boolean);
  const known=serviceAnswer(t,topic);
  const partial=Boolean(known && parts.length>1 && parts.some(part=>
    /^(voces?|qual|quando|quem|como|quanto|por que|tem|aceita|fazem)\b/.test(part) && !serviceAnswer(part,topic)));
  if ((conditions.length || partial) && (intake || data.guided) && !["venda_valor","venda_negociavel"].includes(stage)){
    const pending=conditions.length?"a confirmação sobre "+conditions.join(" e "):"a outra dúvida da sua mensagem";
    return {stage,mode:"human",data:{...data,servico:topic,duvidaCliente:raw},reply:[stage==="menu"?welcome:"",known,"Vou deixar com Leonardo "+pending+". Ele continua por aqui com os detalhes que você já enviou."].filter(Boolean).join("\n\n")};
  }
  if (PAYMENT_INTENT.test(t) && !PAYMENT_TERMS.test(t) && !marketIntent(t) && !["venda_midia","venda_valor","venda_negociavel"].includes(stage) && (/^(?:pix|credito|debito|cartao(?: de (?:credito|debito))?|formas? de pagamento)[?!. ]*$/.test(t) || /\b(?:aceita[m]?|recebe[m]?|pagar|pagamento|passa[m]?|trabalha[m]? com)\b/.test(t))) {
    const resume={menu:serviceQuestion,assunto:serviceQuestion,nome:nameQuestion,bairro_inicial:neighborhoodQuestion,necessidade:serviceQuestion,aceite_orcamento:"Quer seguir com a solicitação?",endereco_final:addressQuestion};
    return {stage,mode,data,reply:PAYMENT_METHODS+(resume[stage]?"\n\n"+resume[stage]:"")};
  }
  if(stage==="venda_midia"){
    const m=incoming?.media;
    if(m&&m.type===incoming.type&&["image","video"].includes(incoming.type)&&["ycloud","meta"].includes(m.provider)&&/^[A-Za-z0-9_-]{1,160}$/.test(String(m.id||""))){
      const item={provider:m.provider,type:m.type,id:String(m.id),link:String(m.link||"").slice(0,4096),mimeType:String(m.mimeType||"").slice(0,80)};
      const list=Array.isArray(data.mediaItems)?data.mediaItems:[];
      data.mediaItems=[...list.filter(x=>x?.id!==item.id),item].slice(-10);
    }
    if(incoming?.type==="image") data.fotos=Math.min(20,Number(data.fotos||0)+1);
    if(incoming?.type==="video") data.videoRecebido=true;
    if(Number(data.fotos||0)>0 && data.videoRecebido===true){
      const nextStage=data.cliente?(data.bairro?"equipamento":"bairro"):"nome";
      const question=nextStage==="equipamento"?askEquipment(data):nextStage==="bairro"?"Em qual bairro e cidade fica o equipamento?":nameQuestion;
      return {stage:nextStage,mode,data,reply:"✅ *Foto e vídeo recebidos!* Obrigado por enviar as imagens para avaliação.\n\n"+question};
    }
    if(!["image","video"].includes(incoming?.type))return {stage,mode,data,reply:"Para avaliar o equipamento, envie "+(Number(data.fotos||0)>0?"um vídeo":data.videoRecebido?"uma foto":"uma foto e um vídeo")+" aqui na conversa."};
    if(Number(data.fotos||0)===0){
      return {stage,mode,data,reply:"🎥 Vídeo recebido! Para continuar, falta enviar *uma foto* do equipamento aqui na conversa."};
    }
    return {stage,mode,data,reply:"📷 Foto recebida! Para continuar, falta enviar *um vídeo* mostrando o aparelho."};
  }
  if(incoming?.type==="audio")return {stage,mode:"human",data:{...data,midiaRecebida:"audio"},reply:"🎙️ Recebi seu áudio. Para não interpretar seu relato incorretamente, vou encaminhá-lo ao Leonardo, que poderá ouvir e dar continuidade por aqui. Para voltar ao atendimento automático, digite MENU."};
  if(incoming?.type==="document")return {stage,mode,data,reply:"📄 Recebi seu documento. Leonardo poderá conferir o arquivo na conversa. Você pode continuar descrevendo o atendimento por texto."};
  if(incoming?.type==="image" || incoming?.type==="video") {
    if(incoming.type==="image")data.fotos=Math.min(20,Number(data.fotos||0)+1);
    const repeat={nome:nameQuestion,bairro_inicial:neighborhoodQuestion,necessidade:serviceQuestion,bairro:"Em qual bairro fica o atendimento?"};
    const prompt=repeat[stage] || (stage==="menu"?"Conte também o que está acontecendo com o equipamento.":"Podemos continuar com as informações do atendimento.");
    return {stage,mode,data,reply:(incoming.type==="image"?"📷 Foto recebida!":"🎥 Vídeo recebido!")+" Leonardo poderá visualizar na conversa. "+prompt};
  }
  if(stage==="venda_valor"){
    const aCombinar=/^(a combinar|a negociar|nao sei|sem valor definido|prefiro conversar)$/.test(t);
    if(aCombinar){
      data.valorPretendido="A combinar";
      data.valorPretendidoNumero=null;
      data.valorNegociavel="A combinar";
      return {stage:"preferencia",mode,data,reply:askPreference(data)};
    }
    const match=t.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?|\d+(?:\.\d{1,2})?)/);
    const token=match?.[1]||"";
    const valor=token.includes(",")?Number(token.replace(/\./g,"").replace(",",".")):
      /^\d{1,3}(?:\.\d{3})+$/.test(token)?Number(token.replace(/\./g,"")):Number(token);
    if(!token||!Number.isFinite(valor)||valor<=0||valor>999999.99){
      return {stage,mode,data,reply:"💰 Qual *valor em reais* você pretende receber pelo equipamento? Exemplo: *R$ 1.500,00*. Se ainda não souber, responda *A COMBINAR*."};
    }
    data.valorPretendidoNumero=Math.round(valor*100)/100;
    data.valorPretendido=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(data.valorPretendidoNumero);
    return {stage:"venda_negociavel",mode,data,reply:"Obrigado! Registrei o valor pretendido de *"+data.valorPretendido+"*.\n\nEsse valor é negociável? Responda *SIM* ou *NÃO*."};
  }
  if(stage==="venda_negociavel"){
    if(/^(sim|s|negociavel|pode negociar)$/.test(t))data.valorNegociavel="Sim";
    else if(/^(nao|n|nao negociavel)$/.test(t))data.valorNegociavel="Não";
    else if(/^(a combinar|a negociar)$/.test(t))data.valorNegociavel="A combinar";
    else return {stage,mode,data,reply:"O valor pretendido é negociável? Responda *SIM*, *NÃO* ou *A COMBINAR*."};
    return {stage:"preferencia",mode,data,reply:askPreference(data)};
  }
  if(/(plataforma|acessar o site|acessar plataforma|link do site|formulario online|agendar online)/.test(t))
    return {stage,mode,data,reply:"🌐 Claro! Você pode acessar nossa plataforma por aqui:\n"+PLATFORM_URL+"\n\nLá é possível enviar uma solicitação de atendimento e obter um protocolo. Se preferir, podemos continuar pelo WhatsApp. A visita depende de confirmação."};
  const statedTopic=Boolean(serviceType(t)) || /refrigeracao|ar[ -]condicionado|geladeira|freezer|lavadora|maquina de lavar|split|ar de janela|lava e seca|cervejeira|frigobar|adega|bebedouro|expositor|balcao refrigerado|camara fria|ventilador de teto|condensadora|evaporadora/.test(t);
  if(stage==="outro_assunto"){
    if(!isCommercialIntent(raw))return {stage,mode,data,reply:null};
    stage="menu";
  }
  if(["menu","assunto","eletro_escolha","mercado"].includes(stage) && marketIntent(t))
    return orderFlow(marketIntent(t),data,{guided:false,relato:[data.relato,raw].filter(Boolean).join(" ").slice(-800)});
  if(stage==="assunto"){
    if(entryChoice(t)==="outros")return {stage:"outro_assunto",mode:"human",data:{...data},reply:HANDOFF};
    if(entryChoice(t)==="refrigeracao")return {stage:"assunto",mode:"bot",data:{...data,awaitingTopic:false},reply:"Claro! Qual equipamento ou serviço você precisa?"};
    if(/^(sim|isso|e sim)[.! ]*$/.test(t))
      return {stage,mode,data,reply:"Perfeito! Qual equipamento ou serviço precisa de atendimento? Pode contar o que está acontecendo."};
    if(statedTopic){
      const service=serviceType(t);
      if(service)return beginService(data,raw,service,false);
      return initialIntent(t,data) || {stage,mode,data,reply:"Qual serviço você procura para esse equipamento: instalação, manutenção ou higienização?"};
    }
    return {stage,mode,data,reply:OPTIONS};
  }
  if(stage==="encerrado"){
    if(ack.test(t)||t==="sim")return {stage,mode,data,reply:null};
    stage="menu";
  }
  if(data.guided && ["nome","bairro_inicial"].includes(stage) && Object.keys(supplied).length)
    return beginService(data,[data.relato,raw].filter(Boolean).join(" ").slice(-800),data.servico || serviceType(t),false);
  if(data.guided)return guidedStep(stage,data,raw,t);
  if(stage==="menu" && !/^\d+$/.test(t) && !/contrato|empresa|residencial|protocolo|acompanhar|quero vender|quero comprar|agendar online/.test(t)){
    if(ack.test(t))return {stage,mode,data,reply:null};
    if(!statedTopic)return {stage:"assunto",mode,data,reply:OPTIONS};
    return beginService(data,raw,serviceType(t),true);
  }
  if(/preco|valor|quanto custa|quanto fica|orcamento|quanto cobram/.test(t))
    return {stage,mode,data,reply:explainService(data.servico || serviceType(t))+"\n\n"+(data.servico?askEquipment(data):serviceQuestion)};
  if(stage==="menu"){
    const intent=initialIntent(t,data);
    if(intent){
      if(/nao gela|parou de funcionar|nao centrifuga/.test(t))
        intent.reply="Entendo a preocupação com o equipamento. Vamos organizar seu atendimento com atenção. 💙\n\n"+intent.reply;
      return intent;
    }
    return {stage,mode,data,reply:MENU};
  }
  if(stage==="agenda_escolha") {
    if(t==="1" || /agend|solicit|marcar/.test(t))
      return {stage:"menu",mode,data:{},reply:"🌐 *Solicite seu atendimento pela plataforma:*\n"+PLATFORM_URL+"\n\nVocê pode informar os detalhes do serviço e sua preferência de data. Leonardo confirmará a disponibilidade antes de fechar o agendamento.\n\nSe preferir continuar pelo WhatsApp, digite *0* para escolher o serviço."};
    if(t==="2" || /acompanhar|protocolo|andamento/.test(t))
      return {stage:"protocolo",mode,data,reply:"🧾 Envie seu protocolo para conferência. Se não tiver, informe seu nome e bairro. Leonardo verificará o andamento e responderá por aqui."};
    return {stage,mode,data,reply:SCHEDULE_MENU};
  }
  if(stage==="eletro_escolha") {
    if(t==="1" || /(manutencao|consert|reparo|defeito|nao gela|nao liga|nao centrifuga|geladeira|freezer|maquina de lavar|lavadora)/.test(t))
      return orderFlow("Manutenção e consertos",data);
    if(t==="2" || /comprar|compra/.test(t))return orderFlow("Compra de equipamento",data);
    if(t==="3" || /vender|venda/.test(t))return orderFlow("Venda de equipamento",data);
    return {stage,mode,data,reply:APPLIANCE_MENU};
  }
  if(stage==="empresa_escolha") {
    let servico="";
    if(t==="1" || /manutencao|consert|reparo/.test(t))servico="Manutenção e consertos";
    else if(t==="2" || /limpeza|higieniza/.test(t))servico="Limpeza profunda e higienização";
    else if(t==="3" || /contrato|preventiva|periodica/.test(t))servico="Contrato de manutenção e limpeza";
    else if(/instalac|instalar/.test(t))servico="Instalação de ar-condicionado";
    return servico?orderFlow(servico,data,{tipoAtendimento:"Empresarial"}):{stage,mode,data,reply:BUSINESS_MENU};
  }
  if(["residencial","ar_escolha"].includes(stage)){
    const next=route(raw,data);
    if(!next)return {stage,mode,data,reply:stage==="residencial"?RESIDENTIAL_MENU:AIR_MENU};
    if(stage==="residencial")next.data.tipoAtendimento="Residencial";
    return next;
  }
  if(stage==="mercado"){
    if(t==="1"||/comprar|compra/.test(t))return orderFlow("Compra de equipamento",data);
    if(t==="2"||/vender|venda/.test(t))return orderFlow("Venda de equipamento",data);
    return {stage,mode,data,reply:MARKET_MENU};
  }
  if(stage==="protocolo"){
    if(raw.length<3)return {stage,mode,data,reply:"Pode enviar o protocolo ou seu nome e bairro, por favor?"};
    data.protocoloConsultado=raw.slice(0,120);
    return {stage:"menu",mode:"human",data,reply:"Obrigado! Recebi sua referência. 🧾 Leonardo verificará a solicitação e responderá por aqui assim que possível. Não vou inventar uma atualização sem consultar o registro. Para reiniciar o atendimento automático, escreva *MENU*."};
  }
  if(stage==="empresa"){
    if(raw.length<2)return {stage,mode,data,reply:"Informe o nome da empresa ou estabelecimento, por favor."};
    data.empresa=raw.slice(0,120);
    return {stage:"nome",mode,data,reply:"Obrigado! Qual seu nome para que Leonardo saiba com quem conversar?"};
  }
  if(stage==="nome"){
    if(raw.length<3||/^\d+$/.test(raw))return {stage,mode,data,reply:"Como posso chamar você? Informe seu nome, por favor."};
    if(bairroConhecido(raw))return {stage,mode,data:{...data,bairro:raw.slice(0,120)},reply:"Obrigado! Anotei *"+raw+"* como bairro. Agora, como posso chamar você?"};
    data.cliente=raw.slice(0,120);
    if(data.bairro){
      if(norm(data.servico).includes("venda") && !(Number(data.fotos||0)>0 && data.videoRecebido===true))return {stage:"venda_midia",mode,data,reply:SALE_MEDIA_REPLY};
      return {stage:"equipamento",mode,data,reply:askEquipment(data)};
    }
    return {stage:"bairro",mode,data,reply:"Prazer, "+data.cliente.split(" ")[0]+"! 😊 Em qual bairro e cidade fica o atendimento?"};
  }
  if(stage==="bairro"){
    if(raw.length<2)return {stage,mode,data,reply:"Informe o bairro e a cidade, por favor."};
    data.bairro=raw.slice(0,150);
    if(norm(data.servico).includes("venda") && !(Number(data.fotos||0)>0 && data.videoRecebido===true))
      return {stage:"venda_midia",mode,data,reply:"Obrigado! Agora podemos fazer uma avaliação inicial.\n\n"+SALE_MEDIA_REPLY};
    return {stage:"equipamento",mode,data,reply:"Obrigado, anotei *"+data.bairro+"*.\n\n"+askEquipment(data)};
  }
  if(stage==="equipamento"){
    if(raw.length<3)return {stage,mode,data,reply:"Conte um pouco mais sobre o equipamento ou a necessidade, por favor."};
    data.equipamento=raw.slice(0,500);
    if(norm(data.servico).includes("venda"))return {stage:"venda_valor",mode,data,reply:"💰 *Qual valor você pretende receber pelo equipamento?* Informe o valor em reais (por exemplo, R$ 1.500,00). Se ainda não definiu, responda *A COMBINAR*."};
    return {stage:"preferencia",mode,data,reply:askPreference(data)};
  }
  if(stage==="preferencia"){
    if(raw.length<3)return {stage,mode,data,reply:"Pode informar um dia/período de preferência ou escrever *a combinar*?"};
    data.preferencia=raw.slice(0,180);
    return {stage:"confirmar",mode,data,reply:review(data)};
  }
  if(stage==="confirmar"){
    if(/^(sim|confirmar|confirmo|ok)$/.test(t))
      return {stage:"encerrado",mode:"bot",data:{},reply:null,order:{...data}};
    if(/^(nao|não)$/.test(t))
      return {stage:"menu",mode:"bot",data:{},reply:"Sem problemas! Não foi criado um pedido.\n\n"+MENU};
    return {stage,mode,data,reply:"Para proteger seus dados, só registro a solicitação com sua autorização. Responda *SIM* para registrar ou *CANCELAR* para desistir."};
  }
  return {stage:"menu",mode:"bot",data:{},reply:MENU};
}

function brazilHour(when=new Date()) {
  const validDate=when instanceof Date && !Number.isNaN(when.getTime()) ? when : new Date();
  return Number(new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",hour:"2-digit",hourCycle:"h23"}).format(validDate));
}

export function openingGreeting(when=new Date()) {
  const hour=brazilHour(when);
  const greeting=hour>=5&&hour<12?"Bom dia":hour>=12&&hour<18?"Boa tarde":"Boa noite";
  return greeting+"! 👋 Tudo bem?";
}


const weekend="Sábado das 8h às 17h ou domingo das 8h às 12h, conforme disponibilidade.";
const evening="Terça ou quinta das 19h30 às 21h, uma vaga por noite, só para higienização simples de um ar-condicionado até 3 km da nossa base em Quintino. Valor noturno de R$ 300,00.";
const pending="Leonardo precisa conferir o endereço e a agenda antes de confirmar a visita.";
const hoursQuestion=/horarios? de atendimento|atende[m]? (?:a |no |na |aos |as )?(?:domingo|sabado|noite|terca|quinta)|tem horario|quais os horarios/;
function visit(d){return /^(limpeza|higieniza|instalacao|manutencao|conserto|visita|reparo)/.test(norm(d.servico))}
function simpleWash(d){
  const details=norm([d.relato,d.equipamento].join(" "));
  return /^(limpeza|higieniza)/.test(norm(d.servico)) && /split|janela|ar[ -]condicionado/.test(details)
    && !d.acessoAvaliar && !d.avaliacaoPendente && (d.limpezaQuantidade||1)===1 && cleaningQuantity(details)<=1
    && !/fachada|andaime|rapel|dificil|nao gela|defeito|conserto|instalacao|vazamento|manutencao/.test(details);
}
function windows(d){return weekend+(simpleWash(d)?"\n"+evening:"")+"\n"+pending}
function visitPreference(d,raw){
  const t=norm(raw);
  if(!visit(d))return null;
  if(/\b(segunda|quarta|sexta)\b/.test(t))return false;
  if(/\b(terca|quinta|noite|noturno)\b/.test(t)){
    if(!simpleWash(d)||!/^(terca|quinta)(-feira)?( (a noite|noite|(?:as )?19[h:]30))?[.! ]*$/.test(t))return false;
    return (t.startsWith("terca")?"Terça":"Quinta")+" 19h30 · R$ 300,00 · verificar até 3 km, 1 aparelho e vaga";
  }
  if(/^(sabado|domingo)( de manha| a tarde)?[.! ]*$/.test(t)){
    if(t.includes("domingo")&&t.includes("tarde"))return false;
    return raw;
  }
  if(/^(a combinar|sem preferencia|fim de semana)[.! ]*$/.test(t))return "Fim de semana a combinar";
  return false;
}

export function advance(session,incoming) {
  let result;
  const t=norm(incoming?.text);
  const stage=session?.stage||"menu";
  const activeBot=(session?.mode||"bot")==="bot"&&!session?.data?.handoffPending;
  const prev=session?.data||{};
  if(activeBot && hoursQuestion.test(t) && !/choque|fumaca|fogo|queimado|gas|humano|atendente|cancelar/.test(t) && !/preco|valor|quanto|orcamento/.test(t)){
    result={stage,mode:"bot",data:{...prev},reply:(visit(prev)?windows(prev):weekend+"\n"+evening+"\n"+pending)+"\n"+(prev.servico?"Qual período você prefere?":"Qual serviço e bairro você tem em mente?")};
  }else if(activeBot && visit(prev) && ["preferencia","ajustar_preferencia","aceite_orcamento","revisao_guiada","confirmar"].includes(stage)
    && (timing.test(t)||/^(?:as )?\d{1,2}[h:]|^(?:fim de semana|noturno)/.test(t))
    && !/cancelar|humano|atendente|choque|fumaca|fogo|queimado|gas/.test(t)){
    const pref=visitPreference(prev,incoming.text);
    const data={...prev};
    if(!pref){
      data.horarioRecusado=[data.horarioRecusado,String(incoming.text)].filter(Boolean).join(" · ").slice(-100);
      delete data.preferencia;
      if(simpleWash(data))data.orcamento=quote(data);
      result={stage,mode:"bot",data,reply:"Não reservei esse período ("+data.horarioRecusado+").\n"+windows(data)+"\nResponda com o dia da semana ou A COMBINAR."};
    }else {
      delete data.horarioRecusado;
      data.preferencia=pref;
      if(simpleWash(data))data.orcamento=pref.includes("300,00")?"Higienização noturna · 1 aparelho · R$ 300,00 · sujeita a validação de distância e vaga":quote(data);
      if(stage==="aceite_orcamento")result={stage,mode:"bot",data,reply:"Preferência · "+pref+"\n"+pending+"\nQuer seguir? Responda SIM ou NÃO."};
      else if(stage==="preferencia"||stage==="confirmar")result={stage:"confirmar",mode:"bot",data,reply:review(data)};
      else result={stage:"revisao_guiada",mode:"bot",data,reply:guidedReview(data)};
    }
  }
  const explicitTopic=/\b(?:refrigeracao|ar[ -]?condicionado|ar de janela|split|geladeiras?|freezers?|lavadoras?|maquinas? de lavar|lava e seca|cervejeiras?|frigobar(?:es)?|bebedouros?|adegas?|camara fria|expositor(?:es)?|balcao refrigerado|condensadora|evaporadora|compressor(?:es)?|ventilador(?:es)?(?: de teto)?|btus?|higienizacao|nao gela|nao esta gelando|nao refrigera|nao centrifuga|carga de gas)\b/.test(t)||(/\bmaquina\b/.test(t)&&Boolean(marketIntent(t)));
  const legacyChoice=incoming?.type==="interactive"||incoming?.type==="button";
  const awaiting=session?.data?.awaitingTopic===true;
  const greetingOnly=/^(?:(?:oi|ola|bom dia|boa tarde|boa noite)(?: leonardo)?(?: tudo bem)?|tudo bem)[!,.? ]*$/.test(t);
  if(!result){
  if((session?.mode||"bot")==="bot"&&!session?.data?.handoffPending&&awaiting&&stage==="assunto"&&greetingOnly&&session?.data?.saudacaoEnviada===true){
    return {stage,mode:"bot",data:{...session.data},reply:null};
  }else if((session?.mode||"bot")==="bot"&&!session?.data?.handoffPending&&["menu","assunto","tecnico_nome"].includes(stage)&&(!incoming?.type||incoming.type==="text")&&greetingOnly){
    result={stage:"assunto",mode:"bot",data:{...(session?.data||{}),awaitingTopic:true},reply:OPTIONS};
  }else if((session?.mode||"bot")==="bot"&&!session?.data?.handoffPending&&awaiting&&stage==="assunto"&&!explicitTopic&&!(legacyChoice&&entryChoice(t)==="refrigeracao")){
    const data={...(session?.data||{})};
    if(/^(sim|isso|e sim|ok|certo|obrigad[oa]|beleza)[.! ]*$/.test(t))return {stage,mode:"bot",data,reply:null};
    if(/\b(?:visitas?|reparos?|aparelhos?|equipamentos?|consertos?|assistencia tecnica|avaliacao tecnica|manutencao)\b/.test(t)&&!/\b(?:carros?|motos?|automoveis?|veiculos?|emprego|trabalho|rh|computadores?|celulares?|televisores?|televisao)\b/.test(t)){
      return {stage:"assunto",mode:"bot",data:{...data,awaitingTopic:true,relato:[data.relato,String(incoming?.text||"")].filter(Boolean).join(" ").slice(-1600)},reply:null};
    }
    result={stage:"outro_assunto",mode:"human",data:{...data,awaitingTopic:false},reply:null};
  }else if(incoming?.technicalMode && (session?.mode||"bot")==="bot" && !session?.data?.handoffPending && ["menu","tecnico_nome"].includes(stage) && (!incoming?.type || incoming.type==="text") && !isCommercialIntent(t) && !COMPARISON_INTENT.test(t) && !marketIntent(t) && !PAYMENT_INTENT.test(t) && !/^(menu|inicio|reiniciar|0|[1-9]|cancelar|desistir|cancela|humano|atendente|responsavel)$/.test(t) && !/cheiro de queimado|fumaca|faisca|choque eletrico|incendio|vazamento de gas|cheiro (?:forte )?de gas|falar com|nota fiscal|desconto|garantia|parcel|cartao/.test(t)){
    result={stage:"assunto",mode:"bot",data:{...(session?.data||{}),awaitingTopic:true},reply:OPTIONS};
  }else{
    result=advanceCore(stage==="tecnico_nome"?{...session,stage:"menu"}:session,incoming);
  }
  }
  if(result?.stage==="aceite_orcamento" && stage!=="aceite_orcamento" && visit(result.data||{}) && result.data.preferencia){
    const pref=visitPreference(result.data,result.data.preferencia);
    if(!pref)delete result.data.preferencia;
    else {
      result.data.preferencia=pref;
      if(pref.includes("300,00"))result.data.orcamento="Higienização noturna · 1 aparelho · R$ 300,00 · sujeita a validação de distância e vaga";
    }
  }
  if(result?.reply && visit(result.data||{}) && ["preferencia","ajustar_preferencia","revisao_guiada","confirmar"].includes(result.stage) && !result.reply.includes(weekend)){
    result.reply+="\n\n"+windows(result.data)+"\nPara indicar uma preferência, escreva o dia da semana.";
  }
  // Reject invalid reviews and confirmations before an order can leave the pure state machine.
  if(result?.order || ["revisao_guiada","confirmar"].includes(result?.stage)){
    const d=result.order || result.data || {};
    const valid=v=>typeof v==="string" && v.trim() && !/^(undefined|null|a definir)$/i.test(v.trim());
    const guided=d.guided===true || result.stage==="revisao_guiada" || stage==="revisao_guiada";
    if(!valid(d.cliente)||!valid(d.servico)||!valid(d.equipamento)||!valid(d.bairro)||(guided&&!valid(d.endereco))){
      const missing=!valid(d.servico)?"qual serviço você precisa":!valid(d.equipamento)?"qual equipamento ou detalhe do atendimento":!valid(d.cliente)?"como posso chamar você":!valid(d.bairro)?"em qual bairro será o atendimento":"qual é o endereço completo";
      result={stage:"pedido_incompleto",mode:"human",data:{...d},reply:"Ainda não registrei o pedido, pois faltam informações. Preciso confirmar "+missing+". Leonardo poderá conferir os dados antes de qualquer registro."};
    }
  }
  if(typeof result?.reply!=="string" || !result.reply.trim())return result;
  const greeted=session?.data?.saudacaoEnviada===true;
  const data={...(result.data||{}),saudacaoEnviada:true,awaitingTopic:result.reply===OPTIONS};
  let reply=result.reply.replaceAll(welcome+"\n\n","").replaceAll(welcome,"");
  if(!greeted){
    const received=incoming?.receivedAt ? new Date(incoming.receivedAt) : new Date();
    reply=openingGreeting(received)+(incoming?.technicalMode&&result.reply!==OPTIONS?"\n\n🔧 Nosso responsável técnico está realizando um atendimento neste momento. Vou dar prosseguimento ao seu atendimento por aqui, esclarecer dúvidas, organizar orçamentos e registrar solicitações. 🤝":"")+"\n\n"+reply;
  }
  return {...result,data,reply};
}

export function closingMessage(protocol,when=new Date()) {
  const hour=brazilHour(when);
  const greeting=hour>=5&&hour<12?"um ótimo dia":hour>=12&&hour<18?"uma ótima tarde":"uma ótima noite";
  return "✅ *Solicitação recebida!*\nProtocolo: *"+protocol+"*\n\nO técnico *Leonardo Moreira*, responsável pelo atendimento, entrará em contato em breve para avaliar o pedido. Leonardo confirmará os próximos passos por aqui.\n\nObrigado pelo contato e tenha "+greeting+"!";
}
