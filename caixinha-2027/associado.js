'use strict';
(function(){
 const $=id=>document.getElementById(id);
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const brl=c=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(c||0)/100);
 const groups=[
 {id:'mensalidade',title:'Mensalidade',cats:['Mensalidade'],sim:['monthly'],description:'Contribuições mensais por competência.'},
 {id:'juros-mensalidade',title:'Juros da mensalidade',cats:['Juros de mensalidade'],sim:['monthlyInterest'],description:'Valores informados para cada mês de referência.'},
 {id:'atraso',title:'Juros por atraso',cats:['Juros por atraso'],sim:[],description:'Acréscimo único de 10% sobre o saldo mensal em aberto após o dia 15.'},
 {id:'eventos',title:'Rifas e eventos',cats:['Rifa','Evento'],sim:['raffle'],description:'Pagamentos de rifas e eventos. A reserva de números é feita na aba Eventos e rifas.'},
 {id:'emprestimo',title:'Empréstimo / devolução',cats:['Pagamento de empréstimo'],sim:['loanPrincipal'],description:'Devolução do principal do empréstimo. A concessão de um empréstimo não é um pagamento e depende da administração.'},
 {id:'juros-emprestimo',title:'Juros do empréstimo',cats:['Juros de empréstimo'],sim:['loanInterest'],description:'Pagamentos de juros do empréstimo, separados do principal.'}
 ];
 const groupFor=cat=>groups.find(g=>g.cats.includes(cat));
 let activeCategory='';
 let data=null, selected=new Map(), correctingId='';
 const fragment=new URLSearchParams(location.hash.slice(1));
 let resetToken=fragment.get('redefinir')||'';if(!/^[a-f0-9]{64}$/.test(resetToken))resetToken='';
 let invite=fragment.get('convite')||'';
 if(!/^[a-f0-9]{64}$/.test(invite))invite='';
 if(invite||resetToken)history.replaceState(null,'',location.pathname+location.search);
 const tell=(s,bad=false)=>{const el=$('alert');el.hidden=false;el.textContent=s;el.className='notice'+(bad?' bad':'');window.scrollTo({top:0,behavior:'smooth'});};
 async function api(path,method='GET',body){
  const r=await fetch('/api/2027/'+path,{method,headers:body?{'Content-Type':'application/json'}:{},credentials:'same-origin',cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});
  const d=await r.json().catch(()=>({error:'Falha na conexão'}));if(!r.ok)throw Error(d.error||'Operação não concluída.');return d;
 }
 function authMode(mode){$('resetPasswordForm').hidden=mode!=='reset';$('loginForm').hidden=mode!=='login';$('registerForm').hidden=mode!=='register';$('showLogin').classList.toggle('selected',mode==='login');$('showRegister').classList.toggle('selected',mode==='register');}
 if(resetToken)authMode('reset');
 $('resetPasswordForm').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{await api('password/reset','POST',{token:resetToken,password:$('newPassword').value});resetToken='';$('resetPasswordForm').reset();authMode('login');tell('Senha redefinida. Entre com seu CPF e a nova senha.');}catch(err){tell(err.message,true);}finally{btn.disabled=false;}};
 $('showLogin').onclick=()=>authMode('login');$('showRegister').disabled=true;
 $('showRegister').onclick=()=>authMode('register');
 api('ready').then(r=>{if(r.ready&&(r.registrationOpen||invite)){$('showRegister').disabled=false;if(invite){authMode('register');tell('Convite individual: preencha seus dados e crie sua senha para ativar o acesso.');}}else{$('showRegister').textContent='Cadastros em breve';}}).catch(()=>{$('showRegister').textContent='Cadastros em breve';});
 $('registerForm').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{
  const result=await api('register','POST',{invite,fullName:$('fullName').value,cpf:$('cpf').value,phone:$('phone').value,address:$('address').value,reference:$('regReference').value,quotaCount:$('regQuotaCount').value,pixType:$('regPixType').value,pixKey:$('regPixKey').value,password:$('password').value});
  $('registerForm').reset();authMode('login');invite='';tell(result.active?'Acesso ativado! Entre com seu CPF e a senha que acabou de criar.':'Cadastro recebido! Aguarde a aprovação dos responsáveis antes de entrar.');
 }catch(err){tell(err.message,true);}finally{btn.disabled=false;}};
 $('profileForm').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{await api('me/profile','POST',{fullName:$('profileName').value,address:$('profileAddress').value,phone:$('profilePhone').value,reference:$('profileReference').value,pixType:$('profilePixType').value,pixKey:$('profilePixKey').value});await load();tab('profile');tell('Cadastro atualizado com sucesso.');}catch(err){tell(err.message,true);}finally{btn.disabled=false;}};
 $('loginForm').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{
  await api('login','POST',{cpf:$('loginCpf').value,password:$('loginPassword').value});$('loginPassword').value='';await load();
 }catch(err){tell(err.message,true);}finally{btn.disabled=false;}};
 $('logout').onclick=async()=>{try{await api('logout','POST',{});}catch{}data=null;$('profileForm').reset();activeCategory='';resetCorrection();$('receiptForm').reset();resetAllocations();selected.clear();tab('categories');$('app').style.display='none';$('loginArea').hidden=false;authMode('login');tell('Sessão encerrada.');};
 function tab(name){for(const b of document.querySelectorAll('[data-tab]'))b.classList.toggle('selected',b.dataset.tab===name);for(const x of ['categories','payments','submit','ledger','events','requests','profile'])$('tab-'+x).hidden=x!==name;}
 $('tabs').onclick=e=>{const btn=e.target.closest('[data-tab]');if(btn)tab(btn.dataset.tab);};
 function moneyInput(n){return (Number(n)/100).toFixed(2).replace('.',',');}
 function allocations(){return [...$('allocationList').querySelectorAll('.allocation')];}
 function syncChoices(){
  for(const el of $('paymentChoices').querySelectorAll('input'))el.checked=allocations().some(row=>row.dataset.group===el.value);
 }
 function paymentSummary(){
  let total=0;const root=$('paymentSummaryLines');root.replaceChildren();
  for(const el of allocations()){
   let amount=0;try{amount=cents(el.querySelector('.part').value);}catch{}
   total+=amount;const row=document.createElement('div');row.className='summary-line';
   const label=document.createElement('span');label.textContent=el.querySelector('.cat').value+(el.querySelector('.month').value?' • '+el.querySelector('.month').value:'')+(el.querySelector('.event').value?' • '+el.querySelector('.event').value:'');
   const value=document.createElement('b');value.textContent=brl(amount);row.append(label,value);root.append(row);
  }
  $('allocationTotal').textContent=brl(total);let actual=0;try{actual=cents($('amount').value);}catch{}
  const status=$('paymentMatch');status.textContent=!allocations().length?'Selecione pelo menos uma categoria.':!actual?'Informe o valor real do depósito ou use a soma dos itens.':total===actual?'Valor do comprovante e soma dos itens conferem.':'Diferença a conferir: '+brl(Math.abs(total-actual))+'.';
  status.style.color=actual&&total!==actual?'#842728':'';
  $('useTotal').disabled=!total;$('useTotal').onclick=()=>{$('amount').value=moneyInput(total);paymentSummary();};
  syncChoices();
  syncContributionChoices();
 }
 function allocRow(g,initial={}){
  if(allocations().length>=20){tell('Limite de 20 itens por comprovante.',true);syncChoices();return;}
  const root=document.createElement('div');root.className='item allocation';root.dataset.group=g.id;
  root.innerHTML='<div class="flex"><h3>'+esc(g.title)+'</h3><button type="button" class="secondary remove">Remover item</button></div><div class="grid2"><div class="typeField"><label>Tipo de pagamento</label><select class="cat">'+g.cats.map(cat=>'<option>'+esc(cat)+'</option>').join('')+'</select></div><div><label>Valor pago (R$)</label><input class="part" inputmode="decimal" placeholder="50,00" required></div></div><div class="grid2"><div class="monthField"><label>Mês de referência</label><input class="month" type="month" min="2027-01" max="2027-12"></div><div class="eventField"><label>Nome da rifa ou evento</label><input class="event" maxlength="90"></div><div class="loanField" hidden><label>Empréstimo correspondente</label><select class="loan"><option value="">Selecione</option></select></div></div><div class="actions"><button type="button" class="secondary more">+ Outro item desta categoria</button></div>';
  const cat=root.querySelector('.cat'),part=root.querySelector('.part'),month=root.querySelector('.month'),event=root.querySelector('.event'),loan=root.querySelector('.loan');
  for(const l of data?.finance?.loans||[]){const option=document.createElement('option');option.value=l.id;option.textContent=l.issued_on+' • '+brl(l.principal_cents)+' • saldo '+brl(Number(l.principal_cents)-Number(l.principal_paid));loan.append(option);}loan.value=initial.loanId||'';
  cat.value=g.cats.includes(initial.category)?initial.category:g.cats[0];if(initial.amountCents)part.value=moneyInput(initial.amountCents);month.value=initial.competence||'';event.value=initial.eventName||'';
  root.querySelector('.typeField').hidden=g.cats.length===1;
  function fields(){const isEvent=['Rifa','Evento'].includes(cat.value);root.querySelector('.eventField').hidden=!isEvent;event.required=cat.value==='Evento';month.required=['Mensalidade','Juros de mensalidade','Juros por atraso','Pagamento de empréstimo','Juros de empréstimo'].includes(cat.value);if(!isEvent)event.value='';const isLoan=['Pagamento de empréstimo','Juros de empréstimo'].includes(cat.value);root.querySelector('.loanField').hidden=!isLoan;loan.required=isLoan;if(!isLoan)loan.value='';}
  fields();cat.onchange=()=>{fields();paymentSummary();};root.addEventListener('input',paymentSummary);root.addEventListener('change',paymentSummary);
  const fixed=[...contributionCategories,'Juros por atraso'].includes(cat.value);
  if(fixed){part.readOnly=true;month.readOnly=true;root.querySelector('.more').hidden=true;}
  root.querySelector('.remove').onclick=()=>{if(fixed&&$('paidOn').value>month.value+'-15'){for(const r of allocations())if([...contributionCategories,'Juros por atraso'].includes(r.querySelector('.cat').value)&&r.querySelector('.month').value===month.value)r.remove();}else root.remove();if(fixed){const total=allocations().reduce((s,r)=>{try{return s+cents(r.querySelector('.part').value);}catch{return s;}},0);$('amount').value=total?moneyInput(total):'';}paymentSummary();};root.querySelector('.more').onclick=()=>allocRow(g);
  $('allocationList').appendChild(root);paymentSummary();
 }
 $('paymentChoices').innerHTML=groups.filter(g=>!['mensalidade','juros-mensalidade','atraso'].includes(g.id)).map(g=>'<label class="payment-choice"><input type="checkbox" value="'+esc(g.id)+'"><span>'+esc(g.title)+'</span></label>').join('');
 $('paymentChoices').onchange=e=>{const g=groups.find(x=>x.id===e.target.value);if(!g)return;if(e.target.checked){if(!allocations().some(r=>r.dataset.group===g.id))allocRow(g);}else{for(const r of allocations())if(r.dataset.group===g.id)r.remove();}paymentSummary();};
 const contributionCategories=['Mensalidade','Juros de mensalidade'];
 $('contributionMonth').innerHTML='<option value="">Selecione o mês</option>'+Array.from({length:11},(_,i)=>'<option value="2027-'+String(i+1).padStart(2,'0')+'">'+new Intl.DateTimeFormat('pt-BR',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2027,i,1)))+'</option>').join('');
 function contributionLines(){
  const month=$('contributionMonth').value;
  const rows=contributionCategories.map(category=>{const o=(data?.finance?.obligations||[]).find(x=>x.competence===month&&x.category===category);return {category,competence:month,amountCents:o?Math.max(0,Number(o.amount_cents)-Number(o.paid_cents)):0,configured:!!o};});
  const paidOn=$('paidOn').value;
  if(month&&paidOn&&paidOn>month+'-15')rows.push({category:'Juros por atraso',competence:month,amountCents:Math.round(rows.reduce((s,x)=>s+x.amountCents,0)/10),configured:rows.every(x=>x.configured)});
  return rows;
 }
 function quotaSetupVisible(){
  const missing=!!data&&data.member.quotaCount==null;
  for(const id of ['legacyQuotaPanel','completeMyQuotas','completeProfileQuotas'])$(id).hidden=!missing;
  return missing;
 }
 function openQuotaSetup(){tab('submit');$('legacyQuotaPanel').scrollIntoView({behavior:'smooth',block:'center'});$('legacyQuotaCount').focus();}
 $('completeMyQuotas').onclick=openQuotaSetup;$('completeProfileQuotas').onclick=openQuotaSetup;
 function quotaSetupPreview(){
  const q=Number($('legacyQuotaCount').value),valid=Number.isInteger(q)&&q>=1&&q<=100;
  $('legacyQuotaPreview').textContent=valid?'Por mês: '+brl(q*7000)+' (jan–abr), '+brl(q*8000)+' (mai–ago), '+brl(q*9000)+' (set–nov). Total anual: '+brl(q*87000)+'. Sem atrasos.':'Informe um número inteiro de 1 a 100.';
  $('saveLegacyQuota').disabled=!valid;
 }
 $('legacyQuotaCount').addEventListener('input',quotaSetupPreview);quotaSetupPreview();
 $('saveLegacyQuota').onclick=async()=>{
  const q=Number($('legacyQuotaCount').value);if(!Number.isInteger(q)||q<1||q>100)return;
  if(!confirm('Confirma '+q+' cota(s) para 2027? Depois desta confirmação, apenas a administração poderá alterar.'))return;
  $('saveLegacyQuota').disabled=true;
  try{await api('me/initial-quotas','POST',{quotaCount:q,confirmed:true});await load();tab('submit');tell('Cotas registradas e mensalidades geradas. Selecione o mês e a data do depósito.');}
  catch(e){tell(e.message,true);}finally{quotaSetupPreview();}
 };
 function syncContributionChoices(){
  const month=$('contributionMonth').value;
  for(const [id,cat] of [['chooseMonthly','Mensalidade'],['chooseInterest','Juros de mensalidade']])$(id).checked=allocations().some(el=>el.querySelector('.cat').value===cat&&el.querySelector('.month').value===month);
 }
 function selectedContributionRows(rows,selected,late){
  const base=rows.filter(r=>contributionCategories.includes(r.category)&&r.amountCents>0);
  if(late&&selected.length)return rows.filter(r=>r.amountCents>0);
  return base.filter(r=>selected.includes(r.category));
 }
 function previewContribution(){
  const missing=quotaSetupVisible();
  const rows=contributionLines(),ready=rows.every(x=>x.configured),total=rows.reduce((s,x)=>s+x.amountCents,0);
  $('contributionPreview').textContent=!$('contributionMonth').value?'Selecione o mês para calcular.':missing?'Informe a quantidade de cotas abaixo para gerar os valores.':!ready?'Calendário indisponível. Atualize a página ou procure a administração.':rows.map(x=>x.category+': '+brl(x.amountCents)).join(' • ')+' • Saldo do mês: '+brl(total);
  const pending=(data?.finance?.calendar||[]).find(r=>r.month===$('contributionMonth').value)?.status==='Em conferência';if(pending)$('contributionPreview').textContent='Já existe comprovante para este mês em conferência.';
  const blocked=missing||!ready||!$('paidOn').value||pending;
  for(const [id,valueId,cat] of [['chooseMonthly','monthlyChoiceValue','Mensalidade'],['chooseInterest','interestChoiceValue','Juros de mensalidade']]){
   const row=rows.find(r=>r.category===cat);
   $(valueId).textContent=row?.configured?' — '+brl(row.amountCents):'';
   $(id).disabled=blocked||!row?.amountCents;
  }
  syncContributionChoices();
  $('contributionSelectionNote').textContent=pending?'Aguarde a conferência deste mês.':$('paidOn').value&&$('contributionMonth').value&&$('paidOn').value>$('contributionMonth').value+'-15'?'Em atraso, o saldo da mensalidade e dos juros deve ser quitado junto com o acréscimo de 10%.':'Marque o que está pagando. Os valores entram automaticamente no resumo.';
 }
 $('contributionMonth').onchange=previewContribution;
 $('paidOn').addEventListener('change',()=>{let removed=false;for(const el of allocations()){if([...contributionCategories,'Juros por atraso'].includes(el.querySelector('.cat').value)){el.remove();removed=true;}}if(removed){$('amount').value='';tell('Data alterada. Marque novamente os itens dos meses para recalcular os juros por atraso.');paymentSummary();}previewContribution();});
 function updateContributionChoices(){
  const month=$('contributionMonth').value,rows=contributionLines(),late=$('paidOn').value>month+'-15';
  const selected=[['chooseMonthly','Mensalidade'],['chooseInterest','Juros de mensalidade']].filter(([id])=>$(id).checked).map(([,cat])=>cat);
  if(!month||!$('paidOn').value||!rows.every(r=>r.configured)||(data?.finance?.calendar||[]).some(r=>r.month===month&&r.status==='Em conferência')){previewContribution();return;}
  const old=allocations().filter(el=>[...contributionCategories,'Juros por atraso'].includes(el.querySelector('.cat').value)&&el.querySelector('.month').value===month);
  const wanted=selectedContributionRows(rows,selected,late);
  if(allocations().length-old.length+wanted.length>20){tell('Limite de 20 itens por comprovante.',true);syncContributionChoices();return;}
  for(const el of old)el.remove();
  for(const row of wanted)allocRow(groupFor(row.category),row);
  const total=allocations().reduce((sum,el)=>{try{return sum+cents(el.querySelector('.part').value);}catch{return sum;}},0);
  $('amount').value=total?moneyInput(total):'';paymentSummary();
 }
 for(const id of ['chooseMonthly','chooseInterest'])$(id).onchange=()=>{if($(id).disabled)return;if($('paidOn').value>$('contributionMonth').value+'-15'&&!$(id).checked){$('chooseMonthly').checked=false;$('chooseInterest').checked=false;}updateContributionChoices();};

 previewContribution();
 $('amount').addEventListener('input',paymentSummary);
 function resetAllocations(){$('allocationList').replaceChildren();paymentSummary();}
 function openPayment(id){if(['mensalidade','juros-mensalidade','atraso'].includes(id)){tab('submit');$('contributionMonth').focus();return;}const g=groups.find(x=>x.id===id);if(!g)return;if(!allocations().some(r=>r.dataset.group===id))allocRow(g);tab('submit');}
 $('ledgerFilter').innerHTML='<option value="">Todas as categorias</option>'+groups.map(g=>'<option value="'+esc(g.id)+'">'+esc(g.title)+'</option>').join('')+'<option value="outros">Outros (anteriores)</option>';
 function renderLedger(){const filter=$('ledgerFilter').value,g=groups.find(x=>x.id===filter);const lines=(data?.ledger||[]).filter(l=>!filter||(g?g.cats.includes(l.category):l.category==='Outros'));$('ledgerRows').innerHTML=lines.map(l=>'<tr><td>'+esc(new Date(l.created_at).toLocaleDateString('pt-BR'))+'</td><td>'+esc(l.category)+'</td><td>'+esc([l.competence,l.event_name].filter(Boolean).join(' • ')||'—')+'</td><td>'+brl(l.amount_cents)+'</td></tr>').join('')||'<tr><td colspan="4">Nenhum lançamento confirmado nesta categoria.</td></tr>';}
 $('ledgerFilter').onchange=renderLedger;
 function renderMyCalendar(){
  const f=data?.finance||{},rows=f.calendar||[],tot=f.calendarTotals||{},month=f.today?.slice(0,7),current=rows.find(r=>r.month===month),q=data?.member?.quotaCount;
  $('myCalendarTotals').innerHTML=[['Cotas',q??'A confirmar'],['Previsto anual',brl(tot.expected)],['Contribuições conferidas',brl(tot.paid)],['Saldo base em aberto',brl(tot.balance)],['Em conferência',brl(tot.pending)],['Juros por atraso estimados',brl(tot.lateFee)]].map(([k,v])=>'<div class="stat">'+esc(k)+'<strong>'+esc(v)+'</strong></div>').join('');
  let notice=!q?'Complete sua quantidade de cotas para gerar o calendário.':!current?'Vencimento de janeiro a novembro, todo dia 15.':current.status==='Em conferência'?'Seu comprovante está em conferência. Aguarde a análise.':current.status==='Pago'?'O pagamento deste mês está confirmado.':current.status==='Em atraso'?'Existe saldo em atraso. Confira o valor atualizado antes de depositar.':'Seu pagamento vence dia 15. Após essa data, acréscimo de 10%.';
  if(current?.status==='A vencer'&&f.today){const day=Number(f.today.slice(-2));if(day===10)notice='Faltam cinco dias para o vencimento da mensalidade.';else if(day===14)notice='A mensalidade vence amanhã.';else if(day===15)notice='Hoje é o último dia para pagar sem o acréscimo de atraso.';}
  $('myPaymentNotice').textContent=notice;
  const root=$('myCalendarRows');root.innerHTML=rows.length?'<div class="scroller"><table><thead><tr><th>Mês</th><th>Mensalidade</th><th>Juros</th><th>Confirmado</th><th>A pagar</th><th>Situação</th><th></th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.month)+'</td><td>'+brl(r.monthly)+'</td><td>'+brl(r.interest)+'</td><td>'+brl(r.paid)+'</td><td>'+brl(r.status==='Em atraso'?r.totalDue:r.balance)+'</td><td>'+esc(r.status)+'</td><td>'+(!r.balance||['Em conferência','Incompleto'].includes(r.status)?'—':'<button type="button" class="secondary" data-pay-month="'+esc(r.month)+'">Informar</button>')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="help">O calendário será gerado ao confirmar suas cotas.</p>';
 }
 $('myCalendarRows').onclick=e=>{const b=e.target.closest('[data-pay-month]');if(!b)return;$('contributionMonth').value=b.dataset.payMonth;tab('submit');previewContribution();$('paidOn').focus();};
 function renderCategories(){
  const entries=(data?.receipts||[]).flatMap(r=>(r.allocations||[]).map(a=>({...a,status:r.status,paidOn:r.paid_on})));
  const sums=(g,status)=>(data?.categoryTotals||[]).filter(a=>g.cats.includes(a.category)&&a.status===status).reduce((n,a)=>n+Number(a.total||0),0);
  const scenario=data?.simulation;
  const simValue=(g,r)=>g.sim.reduce((n,k)=>n+Number(r[k]||0),0);
  $('categoryCards').innerHTML=groups.map(g=>'<button type="button" class="category-card" data-category="'+g.id+'" aria-pressed="'+(activeCategory===g.id)+'"><strong>'+esc(g.title)+'</strong><small>Conferido</small><span class="value">'+brl(sums(g,'approved'))+'</span><small>'+brl(sums(g,'pending'))+' pendente</small></button>').join('');
  const g=groups.find(x=>x.id===activeCategory);$('categoryDetail').hidden=!g;if(!g)return;
  $('categoryTitle').textContent=g.title;$('categoryExplanation').textContent=g.description;$('payCategory').onclick=()=>openPayment(g.id);
  const approved=sums(g,'approved'),pending=sums(g,'pending'),rejected=sums(g,'rejected');
  $('categoryStats').innerHTML=[['Conferido',approved],['Pendente',pending],['Correção solicitada',rejected]].map(([label,value])=>'<div class="stat">'+esc(label)+'<strong>'+brl(value)+'</strong></div>').join('');
  $('categoryRows').innerHTML=entries.filter(a=>g.cats.includes(a.category)).map(a=>'<tr><td>'+esc([a.competence,a.eventName].filter(Boolean).join(' • ')||String(a.paidOn).slice(0,10))+'</td><td>'+brl(a.amountCents)+'</td><td>'+status(a.status)+'</td></tr>').join('')||'<tr><td colspan="3">Nenhum pagamento informado.</td></tr>';
  renderFinance(g);
  let sr=(scenario?.rows||[]).filter(r=>simValue(g,r)>0||(g.id==='emprestimo'&&Number(r.loanReceived)>0));const total=sr.reduce((n,r)=>n+simValue(g,r),0);
  $('categorySimulation').innerHTML=scenario?.fictional?'<h3 style="margin-top:20px">Simulação — não é lançamento real</h3><p class="help">Total simulado: <strong>'+brl(total)+'</strong>'+(g.id==='emprestimo'?' • Recebido na simulação: '+brl(sr.reduce((n,r)=>n+Number(r.loanReceived||0),0)):'')+'</p><div class="scroller"><table><thead><tr><th>Mês</th><th>Pagamento simulado</th>'+(g.id==='emprestimo'?'<th>Recebido</th><th>Saldo devedor simulado</th>':'')+'</tr></thead><tbody>'+sr.map(r=>'<tr><td>'+esc(r.month)+'</td><td>'+brl(simValue(g,r))+'</td>'+(g.id==='emprestimo'?'<td>'+brl(r.loanReceived)+'</td><td>'+(r.loanClosingBalance==null?'—':brl(r.loanClosingBalance))+'</td>':'')+'</tr>').join('')+'</tbody></table></div>':'';
 }
 function renderFinance(g){
  const f=data?.finance||{},root=$('categoryFinance');root.replaceChildren();
  const table=(title,head,rows)=>'<h3 style="margin-top:20px">'+esc(title)+'</h3><div class="scroller"><table><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  if(['mensalidade','juros-mensalidade'].includes(g.id)){
   const rows=Array.from({length:11},(_,i)=>{const m='2027-'+String(i+1).padStart(2,'0'),o=(f.obligations||[]).find(x=>x.competence===m&&g.cats.includes(x.category));if(!o)return [m,'—','—','—','A configurar'];const outstanding=Number(o.amount_cents)-Number(o.paid_cents);return [m,o.due_on,String(o.quota_count),brl(o.amount_cents)+' / '+brl(o.paid_cents),outstanding===0?'Quitado':(o.due_on<f.today?'Em atraso':'Em aberto')+' • '+brl(outstanding)];});
   root.innerHTML=table('Calendário de janeiro a novembro',['Mês','Vencimento','Cotas','Devido / pago','Situação'],rows);
  }else if(g.id==='emprestimo'){
   const rows=(f.loans||[]).map(l=>[l.issued_on,l.due_on,brl(l.principal_cents),brl(l.principal_paid),brl(Number(l.principal_cents)-Number(l.principal_paid)),(Number(l.monthly_rate_bps)/100).toFixed(2)+'%']);
   root.innerHTML=rows.length?table('Empréstimos reais',['Concessão','Vencimento','Principal','Devolvido','Saldo','Taxa mensal'],rows):'<p class="help">Nenhum empréstimo real concedido.</p>';
  }else if(g.id==='juros-emprestimo'){
   const rows=(f.interest||[]).map(i=>[i.competence,(f.loans||[]).find(l=>l.id===i.loan_id)?.issued_on||'—',brl(i.amount_cents),brl(i.paid_cents),brl(Number(i.amount_cents)-Number(i.paid_cents))]);
   root.innerHTML=rows.length?table('Juros contratados e registrados',['Mês','Empréstimo de','Devido','Pago','Em aberto'],rows):'<p class="help">Nenhum juro real configurado.</p>';
  }
 }
 $('printStatement').onclick=()=>{tab('ledger');$('ledgerFilter').value='';renderLedger();window.print();};
 $('categoryCards').onclick=e=>{const b=e.target.closest('[data-category]');if(!b)return;activeCategory=b.dataset.category;renderCategories();$('categoryDetail').scrollIntoView({behavior:'smooth',block:'start'});};
 $('closeCategory').onclick=()=>{activeCategory='';renderCategories();};
 paymentSummary();
 function cents(s){
  let v=String(s||'').trim().replace(/^R\$\s*/,'').trim();
  if(/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(v))v=v.replace(/\./g,'').replace(',','.');
  else if(/^\d+(?:[,.]\d{1,2})?$/.test(v))v=v.replace(',','.');
  else throw Error('Valor ambíguo. Use 50,00 ou 50.00; para milhares, 1.000,00.');
  const n=Math.round(Number(v)*100);if(!Number.isSafeInteger(n)||n<1)throw Error('Valor inválido.');return n;
 }
 function readFile(file){return new Promise((resolve,reject)=>{
  const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Não foi possível ler o comprovante.'));reader.readAsDataURL(file);
 });}
 async function prepareFile(file) {
  const max=1024*1024;
  if (!file) throw Error('Selecione o comprovante.');
  if (!['image/jpeg','image/png','application/pdf'].includes(file.type)) throw Error('Use um arquivo JPG, PNG ou PDF.');
  if (file.size<=max) return {fileType:file.type,fileName:file.name,fileBase64:await readFile(file)};
  if (file.type==='application/pdf') throw Error('O PDF ultrapassa 1 MB. Envie uma versão menor.');
  const url=URL.createObjectURL(file);let img;
  try {img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Não foi possível abrir esta foto.'));i.src=url;});}
  finally {URL.revokeObjectURL(url);}
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('O navegador não permitiu preparar a imagem.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  let base64='';
  for(const quality of [0.82,0.68,0.52,0.38]){
   base64=canvas.toDataURL('image/jpeg',quality).split(',')[1]||'';
   if(Math.ceil(base64.length*3/4)<=max)break;
  }
  if(Math.ceil(base64.length*3/4)>max)throw Error('A foto ainda está muito grande. Faça um recorte mais próximo do comprovante.');
  return {fileType:'image/jpeg',fileName:file.name.replace(/\.(jpg|jpeg|png)$/i,'')+'.jpg',fileBase64:base64};
 }
 function resetCorrection() {
  correctingId='';$('receiptFile').disabled=false;$('receiptFile').required=true;
  $('cancelCorrection').hidden=true;$('sendReceipt').textContent='Enviar comprovante';
 }
 $('cancelCorrection').onclick=()=>{
  resetCorrection();$('receiptForm').reset();resetAllocations();
  tell('Correção cancelada. Você pode enviar um novo comprovante.');
 };
 $('receiptForm').onsubmit=async e=>{e.preventDefault();const btn=$('sendReceipt');btn.disabled=true;try{
  if(!document.querySelectorAll('.allocation').length)throw Error('Marque pelo menos uma categoria.');
  const amountCents=cents($('amount').value),allocations=[...document.querySelectorAll('.allocation')].map(el=>({
   category:el.querySelector('.cat').value,amountCents:cents(el.querySelector('.part').value),competence:el.querySelector('.month').value,eventName:el.querySelector('.event').value.trim(),loanId:el.querySelector('.loan').value||null
  }));
  if(allocations.reduce((sum,a)=>sum+a.amountCents,0)!==amountCents)throw Error('A soma dos itens deve ser igual ao valor real do depósito.');
  const receiptFile=correctingId?{}:await prepareFile($('receiptFile').files[0]);
  await api(correctingId?'receipt/correct':'receipt','POST',{...(correctingId?{receiptId:correctingId}:{}),paidOn:$('paidOn').value,amountCents,allocations,notes:$('notes').value,...receiptFile});
  $('receiptForm').reset();resetCorrection();resetAllocations();await load();tab('payments');tell('Informações recebidas e aguardando conferência administrativa.');
 }catch(err){tell(err.message,true);}finally{btn.disabled=false;}};
 function status(s){return s==='approved'?'<span class="tag ok">Aprovado</span>':s==='rejected'?'<span class="tag no">Correção solicitada</span>':'<span class="tag">Pendente</span>';}
 function payments(){
  const rows=data.receipts||[];$('receiptRows').innerHTML=rows.length?rows.map(r=>'<tr><td>'+esc(String(r.paid_on).slice(0,10))+'</td><td>'+brl(r.amount_cents)+'</td><td>'+esc((r.allocations||[]).map(x=>x.category).join(', '))+'</td><td>'+status(r.status)+(r.review_notes?'<small style="display:block">'+esc(r.review_notes)+'</small>':'')+(r.status==='rejected'?'<button type="button" class="secondary" data-correct="'+esc(r.id)+'" style="margin-top:7px">Corrigir informações</button>':'')+'</td></tr>').join(''):'<tr><td colspan="4">Nenhum comprovante registrado ainda.</td></tr>';
  $('approvedTotal').textContent=brl(data.approvedCents);
  let sim=$('memberSimulation');
  if(!sim){
   sim=document.createElement('section');sim.id='memberSimulation';sim.className='panel';$('tab-ledger').appendChild(sim);
  }
  const scenario=data.simulation;
  sim.hidden=!scenario;
  if(scenario){
   const rows=scenario.rows||[];
   const keys=['monthly','monthlyInterest','raffle','loanReceived','loanPrincipal','loanInterest'];
   const totals=Object.fromEntries(keys.map(k=>[k,rows.reduce((s,r)=>s+Number(r[k]||0),0)]));
   const outgoing=r=>Number(r.monthly||0)+Number(r.monthlyInterest||0)+Number(r.raffle||0)+Number(r.loanPrincipal||0)+Number(r.loanInterest||0);
   const paid=rows.reduce((s,r)=>s+outgoing(r),0);
   sim.innerHTML='<h2>'+esc(scenario.title)+'</h2><p class="help"><strong>SIMULAÇÃO — sem efeito financeiro.</strong> '+esc(scenario.assumptions)+'</p><div class="grid3"><div class="stat">Total de pagamentos fictícios<strong>'+brl(paid)+'</strong></div><div class="stat">Empréstimo recebido<strong>'+brl(totals.loanReceived)+'</strong></div><div class="stat">Saída líquida simulada<strong>'+brl(paid-totals.loanReceived)+'</strong></div></div><div class="scroller"><table><thead><tr><th>Mês</th><th>Mensalidade</th><th>Juros mensalidade</th><th>Rifa</th><th>Empréstimo recebido</th><th>Principal devolvido</th><th>Juros empréstimo</th><th>Pago no mês</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.month)+'</td>'+keys.map(k=>'<td>'+brl(r[k])+'</td>').join('')+'<td>'+brl(outgoing(r))+'</td></tr>').join('')+'<tr><th>Total</th>'+keys.map(k=>'<td><strong>'+brl(totals[k])+'</strong></td>').join('')+'<td><strong>'+brl(paid)+'</strong></td></tr></tbody></table></div>';
  }else sim.replaceChildren();

  $('pendingCount').textContent=rows.filter(x=>x.status==='pending').length;
  $('numbersCount').textContent=(data.numbers||[]).length;
  const lines=data.ledger||[], sums=new Map();
  for(const l of lines)sums.set(l.category,(sums.get(l.category)||0)+Number(l.amount_cents));
  $('ledgerByCategory').innerHTML=[...sums.entries()].map(([name,c])=>'<div class="stat">'+esc(name)+'<strong>'+brl(c)+'</strong></div>').join('')||'<p class="muted">Nenhum depósito aprovado ainda.</p>';
  renderLedger();renderCategories();
 }
 $('receiptRows').onclick=e=>{
  const button=e.target.closest('[data-correct]');if(!button)return;
  const r=(data?.receipts||[]).find(x=>x.id===button.dataset.correct&&x.status==='rejected');
  if(!r)return;
  correctingId=r.id;$('receiptFile').disabled=true;$('receiptFile').required=false;$('receiptFile').value='';
  $('cancelCorrection').hidden=false;$('sendReceipt').textContent='Reenviar para conferência';
  $('paidOn').value=String(r.paid_on).slice(0,10);
  $('amount').value=(Number(r.amount_cents)/100).toFixed(2).replace('.',',');
  $('allocationList').replaceChildren();
  for(const a of r.allocations||[]){const g=groupFor(a.category)||{id:'outros',title:'Outros (lançamento anterior)',cats:['Outros']};allocRow(g,a);}
  paymentSummary();
  $('notes').value=r.notes||'';tab('submit');
  tell('Corrija os dados informados. A imagem original será mantida e enviada novamente para conferência.');
 };
 function events(){
  const root=$('eventList');root.replaceChildren();
  for(const ev of data.events||[]){
   const occupied=new Set((data.occupied||[]).filter(x=>x.event_id===ev.id).map(x=>Number(x.number)));
   const mine=new Set((data.numbers||[]).filter(x=>x.event_id===ev.id).map(x=>Number(x.number)));
   const sel=selected.get(ev.id)||new Set();selected.set(ev.id,sel);
   const box=document.createElement('div');box.className='item';
   box.innerHTML='<h3>'+esc(ev.title)+'</h3><p>'+esc(ev.description||'')+'</p><p class="muted">Data: '+esc(ev.event_date?String(ev.event_date).slice(0,10):'A definir')+' • '+ev.total_numbers+' números • '+(ev.status==='open'?'Inscrições abertas':'Encerrado')+'</p><p><strong>Meus números:</strong> '+esc([...mine].sort((a,b)=>a-b).map(x=>String(x).padStart(3,'0')).join(', ')||'Nenhum')+'</p>';
   if(ev.status==='open'){
    const grid=document.createElement('div');grid.className='numbergrid';
    for(let n=1;n<=ev.total_numbers;n++){
     const b=document.createElement('button');b.type='button';b.textContent=String(n).padStart(3,'0');b.className='num'+(mine.has(n)?' mine':occupied.has(n)?' taken':sel.has(n)?' selected':'');
     if(occupied.has(n)){b.disabled=true;b.title=mine.has(n)?'Seu número':'Indisponível';}
     else b.onclick=()=>{if(sel.has(n))sel.delete(n);else sel.add(n);b.classList.toggle('selected',sel.has(n));};
     grid.appendChild(b);
    }
    box.appendChild(grid);
    const send=document.createElement('button');send.textContent='Confirmar números selecionados';send.onclick=async()=>{
     if(!sel.size)return tell('Escolha um ou mais números deste evento.',true);
     send.disabled=true;try{await api('numbers','POST',{eventId:ev.id,numbers:[...sel]});sel.clear();await load();tab('events');tell('Seus números foram confirmados com sucesso.');}
     catch(err){tell(err.message,true);await load();tab('events');}
     finally{send.disabled=false;}
    };box.appendChild(send);
   }root.appendChild(box);
  }if(!(data.events||[]).length)root.innerHTML='<p>Nenhum evento de 2027 foi aberto pela administração ainda.</p>';
 }
 async function loadRequests(){
  const x=await api('me/loan-requests');$('myLoanRequests').innerHTML=x.requests.length?x.requests.map(r=>'<div class="item"><strong>'+brl(r.amount_cents)+'</strong><p>'+esc(r.due_on+' • '+({pending:'Aguardando análise',approved:'Aprovado, aguardando desembolso',rejected:'Recusado',fulfilled:'Desembolsado'}[r.status]))+'</p><p>'+esc(r.review_notes||'')+'</p></div>').join(''):'<p>Nenhuma solicitação enviada.</p>';
 }
 $('requestLoanForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await api('me/loan-requests','POST',{amountCents:cents($('requestAmount').value),dueOn:$('requestDue').value,notes:$('requestNotes').value});$('requestLoanForm').reset();await loadRequests();tell('Solicitação encaminhada à administração.');}catch(err){tell(err.message,true);}finally{b.disabled=false;}};
 const memberPushNote=s=>{$('memberPushStatus').textContent=s;};
 async function memberRegistration(){if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw Error('Navegador sem suporte a notificações.');await navigator.serviceWorker.register('/sw.js',{scope:'/'});return navigator.serviceWorker.ready;}
 $('enableMemberPush').onclick=async()=>{try{if(await Notification.requestPermission()!=='granted')throw Error('Permissão não concedida.');const config=await api('me/reminders'),reg=await memberRegistration(),s=atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-config.publicKey.length%4)%4));let sub=await reg.pushManager.getSubscription();if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(s,c=>c.charCodeAt(0))});await api('me/reminders','POST',{subscription:sub.toJSON()});memberPushNote('Lembretes cadastrados. A entrega depende do navegador e do servidor disponível.');}catch(e){memberPushNote(e.message);}};
 $('disableMemberPush').onclick=async()=>{try{const reg=await memberRegistration(),sub=await reg.pushManager.getSubscription();if(sub)await api('me/reminders/disable','POST',{subscription:sub.toJSON()});memberPushNote('Lembretes deste cadastro desativados.');}catch(e){memberPushNote(e.message);}};
 async function load(){
  data=await api('me');$('loginArea').hidden=true;$('app').style.display='block';
  $('memberName').textContent=data.member.name.split(' ')[0];$('cpfLast4').textContent=data.member.cpfLast4;
  $('profileName').value=data.member.name;$('profileCpf').textContent=data.member.cpfLast4;$('profilePhone').value=data.member.phone;$('profileAddress').value=data.member.address;$('profileReference').value=data.member.reference||'';$('profileQuotaCount').value=data.member.quotaCount??'A confirmar';$('profilePixType').value=data.member.pixType||'';$('profilePixKey').value=data.member.pixKey||'';
  previewContribution();renderMyCalendar();payments();events();loadRequests().catch(e=>{$('myLoanRequests').textContent=e.message;});
 }
 if(!resetToken)load().catch(()=>{});})();
