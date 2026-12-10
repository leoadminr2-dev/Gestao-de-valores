'use strict';
(function(){
 const $=id=>document.getElementById(id);
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(n||0)/100);
 let state=null,pushReg=null,pushSettings=null,finance=null,roster=[],operations=null;
 const sections=new Set(['financeiro','associados','mensalidades','emprestimos','conferencia','eventos','auditoria','notificacoes','caixa','fechamento']);
 const section=()=>{const s=location.hash.slice(1);return sections.has(s)?s:'financeiro';};
 function showSection(){const s=section();for(const panel of document.querySelectorAll('[data-admin-panel]'))panel.hidden=panel.dataset.adminPanel!==s;for(const b of document.querySelectorAll('[data-section]')){if(b.dataset.section===s)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');} $('adminLogin').href='/?area=2027&secao='+s;}
 document.querySelector('.admin-nav').addEventListener('click',e=>{const b=e.target.closest('[data-section]');if(b&&sections.has(b.dataset.section)){location.hash=b.dataset.section;showSection();}});
 window.addEventListener('hashchange',showSection);showSection();
 $('adminLogout').onclick=async()=>{try{const r=await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw Error('Não foi possível encerrar a sessão.');state=null;finance=null;$('content').hidden=true;location.replace('/');}catch(e){tell(e.message,true);}};
 const canPush=()=>window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
 function tell(t,bad=false){$('message').className='note'+(bad?' bad':'');$('message').textContent=t;}
 async function api(path,method='GET',body){
  const r=await fetch('/api/2027/admin/'+path,{method,credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
  const d=await r.json().catch(()=>({error:'Falha na rede.'}));
  if(!r.ok){const err=Error(d.error||'Não foi possível executar esta operação.');err.status=r.status;throw err;}return d;
 }
 function keyBytes(key){const s=atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-key.length%4)%4));return Uint8Array.from(s,c=>c.charCodeAt(0));}
 function pushNote(message){$('pushStatus').textContent=message;}
 async function checkPush(){
  if(!canPush()){$('enablePush').disabled=true;pushNote('Este navegador não oferece notificações. No iPhone, instale na Tela de Início.');return;}
  try{
   pushSettings=await api('push');await navigator.serviceWorker.register('/sw.js',{scope:'/'});pushReg=await navigator.serviceWorker.ready;
   const sub=await pushReg.pushManager.getSubscription();
   $('enablePush').disabled=Notification.permission==='denied';$('testPush').disabled=!sub;$('disablePush').disabled=!sub;
   pushNote((sub?'Inscrição encontrada neste aparelho. Use Ativar para confirmar o vínculo com sua conta.':'Ative neste aparelho para receber avisos.')+' • Aparelhos vinculados à sua conta: '+pushSettings.devices+'. Responsáveis com aparelho cadastrado: '+pushSettings.covered+'/'+pushSettings.required+'.'+(Notification.permission==='denied'?' Permissão bloqueada nas configurações do navegador.':''));
  }catch(e){pushNote(e.message);}
 }
 $('enablePush').onclick=async()=>{
  if(!canPush())return;
  const btn=$('enablePush');btn.disabled=true;
  try{
   const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('Permissão não concedida. Verifique as configurações do navegador.');
   pushSettings=await api('push');await navigator.serviceWorker.register('/sw.js',{scope:'/'});pushReg=await navigator.serviceWorker.ready;
   let sub=await pushReg.pushManager.getSubscription();if(!sub)sub=await pushReg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(pushSettings.publicKey)});
   await api('push/subscribe','POST',{subscription:sub.toJSON()});
   $('testPush').disabled=false;$('disablePush').disabled=false;
   pushNote('Notificações cadastradas neste celular. Toque em Enviar teste para confirmar o recebimento.');
  }catch(e){pushNote(e.message);}finally{btn.disabled=Notification.permission==='denied';}
 };
 $('testPush').onclick=async()=>{
  const btn=$('testPush');btn.disabled=true;
  try{const sub=await pushReg?.pushManager.getSubscription();if(!sub)throw Error('Ative as notificações primeiro.');await api('push/test','POST',{subscription:sub.toJSON()});pushNote('Teste aceito pelo serviço de notificações. Confira se o aviso chegou ao celular.');}
  catch(e){pushNote(e.message);}finally{btn.disabled=false;}
 };
 $('disablePush').onclick=async()=>{
  try{const sub=await pushReg?.pushManager.getSubscription();if(sub){await api('push/unsubscribe','POST',{subscription:sub.toJSON()});await sub.unsubscribe();}await checkPush();pushNote('Notificações desativadas neste celular.');}
  catch(e){pushNote(e.message);}
 };
 async function refresh(){
  try{
   state=await api('dashboard');$('content').hidden=false;$('adminLogin').hidden=true;$('adminLogout').hidden=false;$('adminIdentity').textContent=state.adminEmail||'';showSection();
   if(!pushSettings)checkPush();
   const ms=state.members||[], rs=(state.receipts||[]).slice().sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending')),es=state.events||[],ns=state.numbers||[];
   const pending=Number(state.pendingCount??rs.filter(x=>x.status==='pending').length);$('pendingBadge').textContent=pending+' pendente(s)';$('navPending').textContent=String(pending);$('navPending').hidden=!pending;
   $('members').innerHTML=ms.length?ms.map(m=>'<tr><td><strong>'+esc(m.full_name)+'</strong><br><small>CPF ***.***.'+esc(m.cpf_last4)+'</small><br><small>Cotas: '+esc(m.quota_count??'A confirmar')+'</small></td><td>'+esc(m.phone)+'<br><small>'+esc(m.address)+'</small><br><small>Referência: '+esc(m.address_reference||'Não informada')+'</small><br><small>Pix: '+(m.pix_key?esc(m.pix_type)+' — cadastrada':'Não informado')+'</small></td><td>'+esc(m.status==='pending'?'Aguardando':m.status==='active'?'Ativo':'Bloqueado')+'<br><small>'+esc(new Date(m.created_at).toLocaleDateString('pt-BR'))+'</small></td><td><div class="actions">'+
    '<button type="button" class="secondary" data-edit-member="'+esc(m.id)+'">Editar cadastro</button>'+
    (m.status==='active'?'<button type="button" class="secondary" data-quota-member="'+esc(m.id)+'">'+(m.quota_count==null?'Confirmar cotas':'Atualizar cotas')+'</button>':'')+
    (m.pix_key?'<button type="button" class="secondary" data-copy-pix="'+esc(m.id)+'">Copiar Pix</button>':'')+ 
    (m.status!=='active'?'<button data-member="'+esc(m.id)+'" data-status="active">Aprovar</button>':'')+
    (m.status!=='blocked'?'<button class="danger" data-member="'+esc(m.id)+'" data-status="blocked">Bloquear</button>':'')+(m.status==='active'?'<button type="button" class="secondary" data-reset-member="'+esc(m.id)+'">Recuperar senha</button>':'')+
   '</div></td></tr>').join(''):'<tr><td colspan="4">Ainda não há associados cadastrados.</td></tr>';
   $('receipts').innerHTML=rs.length?rs.map(r=>'<tr><td><strong>'+esc(r.full_name)+'</strong><br><small>'+esc(new Date(r.submitted_at).toLocaleString('pt-BR'))+'</small></td><td>'+brl(r.amount_cents)+'<br><small>'+esc(String(r.paid_on).slice(0,10))+'</small></td><td>'+esc((r.allocations||[]).map(a=>a.category+': '+brl(a.amountCents)+(a.competence?' ('+a.competence+')':'')+(a.eventName?' • '+a.eventName:'')+(a.loanId?' • empréstimo '+a.loanId.slice(0,8):'')).join(' / '))+'</td>'+
   '<td><a class="link" target="_blank" rel="noreferrer" href="/api/2027/admin/receipt-file?id='+encodeURIComponent(r.id)+'">Ver comprovante</a></td><td>'+
   (r.status==='pending'?'<div><input data-note="'+esc(r.id)+'" placeholder="Justificativa obrigatória" maxlength="500" aria-label="Observação da conferência"><input data-bank="'+esc(r.id)+'" placeholder="ID da transação no extrato (para aprovar)" maxlength="100" aria-label="Identificador bancário"><div class="actions" style="margin-top:7px"><button data-receipt="'+esc(r.id)+'" data-decision="approved">Aprovar</button><button class="danger" data-receipt="'+esc(r.id)+'" data-decision="rejected">Corrigir</button></div></div>':'<span class="status '+esc(r.status)+'">'+(r.status==='approved'?'Aprovado':'Correção solicitada')+'</span><br><small>'+esc(r.review_notes||'')+'</small><br><small>Conferido por: '+esc(r.reviewed_by||'—')+'</small>')+
   '</td></tr>').join(''):'<tr><td colspan="5">Nenhum comprovante recebido.</td></tr>';
   $('events').innerHTML=es.length?es.map(e=>{
     const picked=ns.filter(n=>n.event_id===e.id);
     return '<tr><td><strong>'+esc(e.title)+'</strong><br><small>'+esc(String(e.event_date||'A definir').slice(0,10))+'</small></td><td>'+esc(e.status==='open'?'Aberto':'Fechado')+'</td><td>'+picked.length+' de '+e.total_numbers+'</td>'+
     '<td><details><summary>Ver pessoas e números</summary><div style="max-height:220px;overflow:auto">'+(picked.length?picked.map(n=>esc(n.full_name)+' — '+String(n.number).padStart(3,'0')).join('<br>'):'Nenhum número ainda')+'</div></details></td>'+
     '<td><button data-event="'+esc(e.id)+'" data-eventstatus="'+(e.status==='open'?'closed':'open')+'" class="secondary">'+(e.status==='open'?'Fechar':'Reabrir')+'</button></td></tr>';
   }).join(''):'<tr><td colspan="5">Nenhum evento cadastrado.</td></tr>';
   try{roster=(await api('roster')).entries||[];renderRoster();}catch(e){roster=[];$('rosterTotals').textContent='Falha ao consultar a lista: '+e.message;$('rosterRows').replaceChildren();}
   refreshFinance().catch(e=>{$('financeTotals').textContent='Falha no painel financeiro: '+e.message;});
   tell('Painel atualizado. Cadastros pendentes: '+ms.filter(x=>x.status==='pending').length+' • Comprovantes aguardando: '+Number(state.pendingCount??rs.filter(x=>x.status==='pending').length));
  }catch(e){$('content').hidden=true;$('adminIdentity').textContent='';$('adminLogout').hidden=true;$('adminLogin').hidden=false;showSection();if(e.status===401||e.status===403){location.replace($('adminLogin').href);return;}tell(e.message+' Atualize o painel ou entre novamente na Gestão de Valores.',true);}
 }
 const months=Array.from({length:12},(_,i)=>'2027-'+String(i+1).padStart(2,'0'));
 const options=months.map(m=>'<option value="'+m+'">'+m+'</option>').join('');
 $('financePeriod').innerHTML='<option value="">Exercício completo</option>'+options;
 $('obStart').innerHTML=$('obEnd').innerHTML=months.slice(0,11).map((m,i)=>'<option value="'+(i+1)+'">'+m+'</option>').join('');$('obEnd').value='11';
 function parseMoney(raw,zero=false){let v=String(raw||'').trim().replace(/^R\$\s*/,'').trim();if(/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(v))v=v.replace(/\./g,'').replace(',','.');else if(/^\d+(?:[,.]\d{1,2})?$/.test(v))v=v.replace(',','.');else throw Error('Use 50,00 ou 50.00; para milhares, 1.000,00.');const n=Math.round(Number(v)*100);if(!Number.isSafeInteger(n)||n<(zero?0:1)||n>20000000)throw Error('Valor fora do limite.');return n;}
 const sum=(rows,key)=>rows.reduce((n,x)=>n+Number(x[key]||0),0);
 const name=id=>(state?.members||[]).find(m=>m.id===id)?.full_name||id.slice(0,8);
 function table(head,rows){return '<div class="scroller"><table><thead><tr>'+head.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
 function cards(items){return items.map(([label,value])=>'<div class="finance-stat">'+esc(label)+'<strong>'+esc(value)+'</strong></div>').join('');}
 function renderRoster(){
  const term=$('rosterSearch').value.trim().toLocaleLowerCase('pt-BR'),matches=roster.filter(r=>r.full_name.toLocaleLowerCase('pt-BR').includes(term));
  $('rosterTotals').innerHTML=cards([['Nomes importados',String(roster.length)],['Cotas importadas',String(sum(roster,'quota_count'))]]);
  $('rosterRows').innerHTML=matches.map(r=>'<tr><td>'+esc(r.full_name)+'</td><td>'+esc(r.quota_count)+'</td></tr>').join('')||'<tr><td colspan="2">Nenhum nome encontrado.</td></tr>';
 }
 $('rosterSearch').oninput=renderRoster;
 function suggestedQuotas(id){
  const existing=(finance?.obligations||[]).filter(o=>o.member_id===id);
  const counts=[...new Set(existing.map(o=>Number(o.quota_count)))];
  const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
  const m=(state?.members||[]).find(x=>x.id===id);
  const historical=roster.find(x=>x.member_id===id);
  const matches=m?roster.filter(x=>!x.member_id&&normalize(x.full_name)===normalize(m.full_name)):[];
  const sameName=m?(state?.members||[]).filter(x=>normalize(x.full_name)===normalize(m.full_name)):[];
  const suggestion=historical||(matches.length===1&&sameName.length===1?matches[0]:null);
  return m?.quota_count??(counts.length===1?counts[0]:suggestion?suggestion.quota_count:'');
 }
 $('obMember').onchange=()=>{$('obQuotas').value=(state?.members||[]).find(m=>m.id===$('obMember').value)?.quota_count??'';};
 function fillSelect(id,rows){const el=$(id),previous=el.value;el.innerHTML='<option value="">Selecione</option>'+rows.map(([id,label])=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join('');if(rows.some(r=>r[0]===previous))el.value=previous;}
 function collectionRows(){
  const month=$('financePeriod').value,status=$('collectionStatus').value,term=$('collectionSearch').value.trim().toLocaleLowerCase('pt-BR');
  return (finance?.calendar||[]).filter(r=>(!month||r.month===month)&&(!status||r.status===status)&&name(r.memberId).toLocaleLowerCase('pt-BR').includes(term));
 }
 function renderCollections(){
  if(!finance)return;
  const month=$('financePeriod').value,rows=(finance.calendar||[]).filter(r=>!month||r.month===month),late=rows.filter(r=>r.status==='Em atraso');
  const expected=sum(rows,'expected'),paid=sum(rows,'paid'),confirmed=(state?.members||[]).filter(m=>m.status==='active'&&m.quota_count!=null);
  $('collectionTotals').innerHTML=cards([['Cotas confirmadas',String(sum(confirmed,'quota_count'))],['Arrecadação prevista',brl(expected)],['Contribuições quitadas / parciais',brl(paid)],['Em aberto (base)',brl(sum(rows,'balance'))],['Em conferência (informado)',brl(sum(rows,'pending'))],['Associados em atraso',String(new Set(late.map(r=>r.memberId)).size)],['Base vencida sem conferência',brl(sum(late,'balance'))],['Acréscimo de atraso estimado',brl(sum(late,'lateFee'))],['Arrecadação da previsão',expected?(paid/expected*100).toFixed(1).replace('.',',')+'%':'Sem previsão']]);
  const filtered=collectionRows();$('collectionRows').innerHTML=filtered.length?table(['Associado','Mês','Cotas','Vencimento','Previsto','Confirmado','Em conferência','Saldo base','Acréscimo estimado','Situação'],filtered.map(r=>[name(r.memberId),r.month,r.quotas,r.due,brl(r.expected),brl(r.paid),brl(r.pending),brl(r.balance),r.status==='Em atraso'?brl(r.lateFee):'—',r.status])):'<p class="muted">Nenhum registro para este filtro. Confirme as cotas dos associados para gerar o calendário.</p>';
 }
 $('collectionStatus').onchange=renderCollections;$('collectionSearch').oninput=renderCollections;
 $('exportCollections').onclick=()=>{
  const rows=collectionRows();if(!rows.length)return tell('Nenhum registro para exportar.',true);
  const cell=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
  const lines=[['Associado','Competência','Cotas','Vencimento','Previsto (R$)','Confirmado (R$)','Em conferência (R$)','Saldo base (R$)','Acréscimo estimado (R$)','Situação'],...rows.map(r=>[name(r.memberId),r.month,r.quotas,r.due,...[r.expected,r.paid,r.pending,r.balance,r.status==='Em atraso'?r.lateFee:0].map(v=>(v/100).toFixed(2).replace('.',',')),r.status])];
  const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(row=>row.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='caixinha-2027-controle.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 function period(){
  if(!finance)return;const m=$('financePeriod').value,rows=m?finance.months.filter(x=>x.month===m):finance.categories,loans=m?finance.loans.filter(x=>x.issued_on.startsWith(m)):finance.loans;
  const received=sum(rows,'total'),issued=sum(loans,'principal_cents');$('financePeriodTotals').innerHTML=cards([['Entradas conferidas',brl(received)],['Empréstimos concedidos',brl(issued)],['Entradas menos concessões',brl(received-issued)]]);
  renderCollections();
  const by=new Map();for(const r of rows)by.set(r.category,(by.get(r.category)||0)+Number(r.total));$('financeBreakdown').innerHTML=table(['Categoria','Entradas'],['Mensalidade','Juros de mensalidade','Juros por atraso','Rifa','Evento','Pagamento de empréstimo','Juros de empréstimo','Outros'].map(k=>[k,brl(by.get(k)||0)]));
 }
 async function refreshFinance(){
  finance=await api('finance');const f=finance;
  $('financeTotals').innerHTML=cards([['Recebimentos reais',brl(f.totals.received)],['Principal concedido',brl(f.totals.issued)],['Principal em aberto',brl(sum(f.loans,'principal_cents')-sum(f.loans,'principal_paid'))],['Juros registrados em aberto',brl(sum(f.interest,'amount_cents')-sum(f.interest,'paid_cents'))],['Obrigações em aberto',brl(sum(f.obligations,'amount_cents')-sum(f.obligations,'paid_cents'))],['Comprovantes pendentes',String(f.totals.pending)+' • '+brl(f.totals.pending_cents)]]);
  const confirmed=(state.members||[]).filter(m=>m.status==='active'&&m.quota_count!=null),q=sum(confirmed,'quota_count');const categories=new Map(f.categories.map(c=>[c.category,Number(c.total)]));const capital=categories.get('Mensalidade')||0;const interest=['Juros de mensalidade','Juros por atraso','Juros de empréstimo'].reduce((s,k)=>s+(categories.get(k)||0),0);$('closingPreview').innerHTML=cards([['Capital contribuído',brl(capital)],['Juros recebidos',brl(interest)],['Rifas e eventos (receita bruta)',brl((categories.get('Rifa')||0)+(categories.get('Evento')||0))],['Cotas confirmadas',String(q)],['Principal ainda emprestado',brl(sum(f.loans,'principal_cents')-sum(f.loans,'principal_paid'))]]);
  const members=(state.members||[]).filter(m=>m.status==='active').map(m=>[m.id,m.full_name]);fillSelect('obMember',members);$('obMember').onchange();fillSelect('loanMember',members);
  fillSelect('interestLoan',f.loans.map(l=>[l.id,name(l.member_id)+' • '+l.issued_on+' • '+brl(l.principal_cents)]));
  $('obligationList').innerHTML='<h3>Obrigações configuradas</h3>'+table(['Associado','Mês','Tipo','Cotas','Vencimento','Devido','Pago','Em aberto'],f.obligations.map(o=>[name(o.member_id),o.competence,o.category,o.quota_count,o.due_on,brl(o.amount_cents),brl(o.paid_cents),brl(Number(o.amount_cents)-Number(o.paid_cents))]));
  $('loanList').innerHTML='<h3>Empréstimos registrados</h3>'+table(['Associado','Concessão','Vencimento','Principal','Pago','Saldo','Taxa mensal'],f.loans.map(l=>[name(l.member_id),l.issued_on,l.due_on,brl(l.principal_cents),brl(l.principal_paid),brl(Number(l.principal_cents)-Number(l.principal_paid)),(Number(l.monthly_rate_bps)/100).toFixed(2)+'%']));
  $('interestList').innerHTML=table(['Empréstimo','Mês','Juros devidos','Pagos','Em aberto'],f.interest.map(i=>{const l=f.loans.find(l=>l.id===i.loan_id);return [l?name(l.member_id)+' • '+l.issued_on:i.loan_id.slice(0,8),i.competence,brl(i.amount_cents),brl(i.paid_cents),brl(Number(i.amount_cents)-Number(i.paid_cents))];}));
  period();
  await refreshOperations();
 }
 $('financePeriod').onchange=period;$('financePrint').onclick=()=>window.print();
 function bindForm(id,fn){$(id).onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{if(await fn()===false)return;await refreshFinance();tell('Registro financeiro atualizado.');}catch(err){tell(err.message,true);}finally{btn.disabled=false;}};}
 bindForm('obligationForm',async()=>{const q=Number($('obQuotas').value),start=Number($('obStart').value),end=Number($('obEnd').value),day=Number($('obDay').value);if(end<start)throw Error('Período inválido.');const items=[];for(let i=start;i<=end;i++){const competence=months[i-1],dueOn=competence+'-'+String(Math.min(day,new Date(2027,i,0).getDate())).padStart(2,'0');items.push({competence,category:'Mensalidade',amountCents:5000*q,dueOn},{competence,category:'Juros de mensalidade',amountCents:(i<=4?2000:i<=8?3000:4000)*q,dueOn});}if(!window.confirm('Confirmar os valores oficiais de '+items.length+' obrigações? Competências existentes serão atualizadas sem apagar pagamentos.'))return false;await api('obligations','POST',{memberId:$('obMember').value,quotaCount:q,items});});
 $('loanPrincipal').addEventListener('input',()=>{try{const principal=parseMoney($('loanPrincipal').value),interest=Math.round(principal*0.2);$('loanPreview').textContent='Uma incidência de 20%: '+brl(interest)+' de juros; total '+brl(principal+interest)+'. Simulação, não lançamento.';}catch{$('loanPreview').textContent='Informe um valor válido.';}});
 bindForm('loanForm',async()=>{if(!window.confirm('Confirma que o desembolso já ocorreu, foi autorizado e está no extrato bancário?'))return false;await api('loan','POST',{memberId:$('loanMember').value,issuedOn:$('loanIssued').value,dueOn:$('loanDue').value,principalCents:parseMoney($('loanPrincipal').value),requestId:$('loanRequestId').value||null,monthlyRateBps:2000,bankReference:$('loanBank').value,notes:$('loanNotes').value});$('loanForm').reset();$('loanPreview').textContent='Informe o valor para simular uma incidência de 20%.';});
 function renderAnnual(){
  if(!operations)return;const o=operations,fee=Number($('closingFee').value),result=o.result;
  if(!Number.isFinite(fee)||fee<0||fee>100){$('annualRows').textContent='Taxa inválida.';return;}
  const tax=Math.round(Math.max(0,result)*fee/100),net=Math.max(0,result-tax),members=o.members.filter(m=>Number(m.quota_count)>0),q=sum(members,'quota_count');
  const shares=q?members.map(m=>({m,v:Math.floor(net*Number(m.quota_count)/q),rem:(net*Number(m.quota_count))%q})).sort((a,b)=>b.rem-a.rem||a.m.id.localeCompare(b.m.id)):[];
  let remaining=net-shares.reduce((s,x)=>s+x.v,0);for(let i=0;i<shares.length&&remaining>0;i++,remaining--)shares[i].v++;
  $('annualTotals').innerHTML=cards([['Capital pago',brl(o.capital)],['Resultado antes da taxa',brl(result)],['Taxa simulada',brl(tax)],['Resultado distribuível simulado',brl(net)],['Cotas confirmadas',String(q)],['Total simulado a devolver',brl(o.capital+net)]]);
  $('annualRows').innerHTML=table(['Associado','Cotas','Capital pago','Rateio simulado','Total simulado'],shares.map(x=>[x.m.full_name,x.m.quota_count,brl(x.m.capital),brl(x.v),brl(Number(x.m.capital)+x.v)]));
  $('closingWarning').textContent='Somente simulação. '+(result<0?'Há prejuízo: distribuição bloqueada. ':'')+(o.unmatched?'Existem divergências de conciliação. ':'')+(o.balance<o.capital+net?'Caixa calculado insuficiente para o total simulado. ':'')+(o.members.some(m=>!m.quota_count&&Number(m.capital)>0)?'Há capital sem cotas confirmadas. ':'')+'Nenhum Pix é realizado.';
 }
 $('closingFee').oninput=renderAnnual;$('closingPrint').onclick=()=>window.print();
 async function refreshOperations(){
  operations=await api('operations');const o=operations;
  $('cashTotals').innerHTML=cards([['Saldo inicial registrado',o.openingConfirmed?brl(o.opening):'Não informado'],['Receitas adicionais',brl(o.income)],['Despesas',brl(o.expense)],['Saldo calculado',brl(o.balance)],['Reservado em pedidos aprovados',brl(o.reserved)],['Disponível calculado',brl(o.available)],['Divergências / sem extrato',String(o.unmatched)]]);
  $('cashRows').innerHTML=table(['Data','Tipo','Descrição','Valor'],o.cash.map(x=>[x.entry_on,x.kind==='opening'?'Saldo inicial':x.kind==='income'?'Receita':'Despesa',x.description,brl(x.amount_cents)]));
  $('reconcileRows').innerHTML=table(['Data','Referência','Direção','Valor','Situação'],o.reconciliation.map(x=>[x.entry_on,x.bank_reference,x.direction==='credit'?'Crédito':'Débito',brl(x.amount_cents),x.status]));
  $('loanRequests').innerHTML=o.requests.length?o.requests.map(r=>'<div class="finance-stat"><strong>'+esc(r.full_name)+' • '+brl(r.amount_cents)+'</strong>'+esc(r.due_on+' • '+({pending:'Aguardando',approved:'Aprovado, aguardando desembolso',rejected:'Recusado',fulfilled:'Desembolsado'}[r.status]))+'<p>'+esc(r.notes)+'</p>'+(r.status==='pending'?'<button type="button" data-request="'+esc(r.id)+'" data-decision="approved">Aprovar</button> <button type="button" class="secondary" data-request="'+esc(r.id)+'" data-decision="rejected">Recusar</button>':r.status==='approved'?'<button type="button" data-fulfill="'+esc(r.id)+'">Registrar desembolso</button>':'')+'</div>').join(''):'<p>Nenhuma solicitação.</p>';
  renderAnnual();
 }
 $('loanRequests').onclick=async e=>{const b=e.target.closest('[data-request],[data-fulfill]');if(!b)return;
  if(b.dataset.fulfill){const r=operations.requests.find(x=>x.id===b.dataset.fulfill);if(!r)return;$('loanRequestId').value=r.id;$('loanMember').value=r.member_id;$('loanDue').value=r.due_on;$('loanPrincipal').value=(r.amount_cents/100).toFixed(2).replace('.',',');$('loanPrincipal').dispatchEvent(new Event('input'));$('loanNotes').value=r.notes;$('loanForm').scrollIntoView({behavior:'smooth'});return;}
  const notes=prompt('Justificativa da decisão (aprovação não transfere dinheiro):');if(notes===null)return;b.disabled=true;try{await api('loan-request','POST',{id:b.dataset.request,decision:b.dataset.decision,notes});await refreshOperations();tell('Solicitação atualizada.');}catch(err){tell(err.message,true);}finally{b.disabled=false;}
 };
 bindForm('cashForm',async()=>{if(!confirm('Confirma que esta movimentação consta nos registros bancários?'))return false;await api('cash','POST',{kind:$('cashKind').value,entryOn:$('cashDate').value,amountCents:parseMoney($('cashAmount').value,$('cashKind').value==='opening'),description:$('cashDescription').value,bankReference:$('cashRef').value,confirmed:true});$('cashForm').reset();});
 bindForm('bankForm',async()=>{const entries=$('bankLines').value.trim().split(/\r?\n/).filter(Boolean).map(line=>{const p=line.split(';').map(s=>s.trim());if(p.length!==4)throw Error('Use data;credito/debito;valor;identificador.');return {entryOn:p[0],direction:p[1].toLowerCase()==='credito'?'credit':p[1].toLowerCase()==='debito'?'debit':'',amountCents:parseMoney(p[2]),bankReference:p[3]};});await api('bank-import','POST',{entries});$('bankForm').reset();});
 bindForm('interestForm',async()=>{if(!window.confirm('Confirma os juros devidos conforme o contrato e o cálculo conferido?'))return false;await api('loan-interest','POST',{loanId:$('interestLoan').value,competence:$('interestMonth').value,amountCents:parseMoney($('interestAmount').value,true)});});
 $('auditRefresh').onclick=async()=>{try{const x=await api('audit');$('auditRows').innerHTML=table(['Data','Registro','Ação','Responsável','Identificador'],x.entries.map(a=>[new Date(a.created_at).toLocaleString('pt-BR'),a.entity,a.action,a.actor,a.entity_id]));}catch(e){tell(e.message,true);}};
 $('refresh').onclick=refresh;
 $('eventForm').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;
  try{await api('event','POST',{title:$('eventTitle').value,eventDate:$('eventDate').value,totalNumbers:Number($('eventTotal').value),description:$('eventDescription').value});$('eventForm').reset();await refresh();tell('Evento criado com sucesso.');}
  catch(err){tell(err.message,true);}finally{btn.disabled=false;}
 };
 let editingMember='';
 function closeMemberEdit(){editingMember='';$('editMemberForm').reset();$('editMemberForm').hidden=true;}
 $('cancelMemberEdit').onclick=closeMemberEdit;
 $('editMemberForm').onsubmit=async e=>{e.preventDefault();if(!editingMember)return;const btn=e.submitter;btn.disabled=true;try{
  if(!confirm('Confirma a atualização dos dados deste associado? Confira a titularidade da chave Pix antes de qualquer pagamento.'))return;
  await api('member/profile','POST',{memberId:editingMember,fullName:$('editName').value,address:$('editAddress').value,phone:$('editPhone').value,reference:$('editReference').value,quotaCount:$('editQuotaCount').value,pixType:$('editPixType').value,pixKey:$('editPixKey').value});
  closeMemberEdit();await refresh();tell('Cadastro atualizado.');
 }catch(err){tell(err.message,true);}finally{btn.disabled=false;}};
 $('members').addEventListener('click',async e=>{
  const q=e.target.closest('[data-quota-member]'),pix=e.target.closest('[data-copy-pix]');
  if(q){const m=(state?.members||[]).find(x=>x.id===q.dataset.quotaMember);if(!m)return;
   const raw=window.prompt('Confirme a quantidade de cotas de '+m.full_name+'. O calendário será atualizado sem alterar competências com comprovantes.',String(suggestedQuotas(m.id)));if(raw===null)return;
   if(!/^\d{1,3}$/.test(raw.trim())||Number(raw)<1||Number(raw)>100)return tell('Informe um número inteiro de 1 a 100.',true);
   q.disabled=true;try{await api('member/quotas','POST',{memberId:m.id,quotaCount:Number(raw)});await refresh();tell('Cotas confirmadas e calendário atualizado.');}catch(err){tell(err.message,true);}finally{q.disabled=false;}return;
  }
  if(pix){const m=(state?.members||[]).find(x=>x.id===pix.dataset.copyPix);if(!m?.pix_key)return;try{await navigator.clipboard.writeText(m.pix_key);tell('Chave Pix copiada. Confira o beneficiário no banco antes de pagar.');}catch{window.prompt('Chave Pix de '+m.full_name+' — confira a titularidade no banco:',m.pix_key);}return;}
  const b=e.target.closest('[data-edit-member]');if(!b)return;const m=(state?.members||[]).find(x=>x.id===b.dataset.editMember);if(!m)return;
  editingMember=m.id;$('editName').value=m.full_name;$('editAddress').value=m.address;$('editPhone').value=m.phone;$('editReference').value=m.address_reference||'';$('editQuotaCount').value=suggestedQuotas(m.id);$('editPixType').value=m.pix_type||'';$('editPixKey').value=m.pix_key||'';$('editMemberForm').hidden=false;$('editMemberForm').scrollIntoView({behavior:'smooth',block:'start'});
 });
 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-member],[data-receipt],[data-event],[data-reset-member]');if(!b)return;
  b.disabled=true;try{
   if(b.dataset.resetMember){
    if(!window.confirm('Você verificou a identidade deste associado por contato conhecido?'))return;
    const x=await api('password-reset','POST',{memberId:b.dataset.resetMember,identityConfirmed:true});window.prompt('Link privado, válido por 30 minutos e de uso único. Copie e entregue somente ao associado verificado:',x.url);return;
   }else if(b.dataset.member){
    const status=b.dataset.status;if(!window.confirm(status==='active'?'Confirma a identidade deste associado e aprova o acesso?':'Deseja bloquear o acesso?'))return;
    let quotaCount;
    if(status==='active'){
     const raw=window.prompt('Confirme a quantidade de cotas do associado (1 a 100):',String(suggestedQuotas(b.dataset.member)));
     if(raw===null)return;
     if(!/^\d{1,3}$/.test(raw.trim())||Number(raw)<1||Number(raw)>100)throw Error('Informe uma quantidade inteira de 1 a 100 cotas.');
     quotaCount=Number(raw);
    }
    await api('member','POST',{memberId:b.dataset.member,status,quotaCount});
   }else if(b.dataset.receipt){
    const decision=b.dataset.decision,notes=document.querySelector('[data-note="'+b.dataset.receipt+'"]')?.value.trim()||'';
    if(notes.length<8)throw Error('Descreva a conferência com pelo menos 8 caracteres.');
    if(decision==='approved'&&!window.confirm('Você confirmou este crédito no extrato bancário? A aprovação vai lançar os valores nas finalidades indicadas.'))return;
    const bankReference=document.querySelector('[data-bank="'+b.dataset.receipt+'"]')?.value.trim()||'';
    if(decision==='approved'&&!bankReference)throw Error('Informe o identificador da transação no extrato bancário.');
    await api('review','POST',{receiptId:b.dataset.receipt,decision,notes,bankReference});
   }else if(b.dataset.event){await api('event-status','POST',{eventId:b.dataset.event,status:b.dataset.eventstatus});}
   await refresh();
  }catch(err){tell(err.message,true);}finally{b.disabled=false;}
 });refresh();
})();
