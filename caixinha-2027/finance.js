'use strict';
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MONTH=/^2027-(0[1-9]|1[0-2])$/;
const CONTRIBUTIONS=['Mensalidade','Juros de mensalidade'];
const LATE_CATEGORY='Juros por atraso';
const LOAN_RATE_BPS=2000;
const LOAN_CATEGORIES=['Pagamento de empréstimo','Juros de empréstimo'];
function fail(message,status=400){return Object.assign(new Error(message),{status});}
function bankReference(value){
 const v=String(value||'').trim().toUpperCase().replace(/\s+/g,'');
 if(!/^[A-Z0-9_.:/-]{6,100}$/.test(v))throw fail('Informe o identificador único da transação no extrato bancário (6 a 100 caracteres).');
 return v;
}
function cents(value,allowZero=false){
 if(!Number.isSafeInteger(value)||value<(allowZero?0:1)||value>20000000)throw fail('Valor inválido.');return value;
}
function dateOK(value){if(!/^2027-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T12:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===value;}
function today(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
async function audit(db,entity,id,action,actor,details={}){
 await db.query('INSERT INTO cx27.audit_log(entity,entity_id,action,actor,details) VALUES($1,$2,$3,$4,$5::jsonb)',[entity,String(id),action,actor,JSON.stringify(details)]);
}
async function memberLock(db,id){const q=await db.query('SELECT id,status FROM cx27.members WHERE id=$1 FOR UPDATE',[id]);if(!q.rowCount)throw fail('Associado não encontrado.',404);return q.rows[0];}
async function transaction(pool,fn){const db=await pool.connect();try{await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return result;}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
// Calendar by competence; pending receipts do not count as cash or confirmed payments.
function contributionCalendar(obligations,pending,asOf){
 const by=new Map();
 for(const o of obligations){
  const key=o.member_id+'|'+o.competence;
  if(!by.has(key))by.set(key,{memberId:o.member_id,month:o.competence,due:o.due_on,quotas:Number(o.quota_count),monthly:0,interest:0,paid:0,pending:0,parts:0});
  const x=by.get(key);x.parts++;
  if(o.category==='Mensalidade')x.monthly+=Number(o.amount_cents);else if(o.category==='Juros de mensalidade')x.interest+=Number(o.amount_cents);
  x.paid+=Number(o.paid_cents);
 }
 for(const p of pending){const x=by.get(p.member_id+'|'+p.competence);if(x)x.pending+=Number(p.amount_cents);}
 return [...by.values()].sort((a,b)=>a.month.localeCompare(b.month)||a.memberId.localeCompare(b.memberId)).map(x=>{
  const expected=x.monthly+x.interest,balance=Math.max(0,expected-x.paid),late=x.due<asOf&&balance>0,fee=late?Math.round(balance/10):0;
  const status=x.parts!==2?'Incompleto':!balance?'Pago':x.pending>0?'Em conferência':late?'Em atraso':'A vencer';
  return {...x,expected,balance,lateFee:fee,totalDue:balance+fee,status};
 });
}
function calendarTotals(rows){
 const sum=k=>rows.reduce((s,r)=>s+Number(r[k]||0),0);
 const late=rows.filter(r=>r.status==='Em atraso');
 return {expected:sum('expected'),paid:sum('paid'),balance:sum('balance'),pending:sum('pending'),lateFee:late.reduce((s,r)=>s+r.lateFee,0),overdue:late.reduce((s,r)=>s+r.balance,0),overdueMembers:new Set(late.map(r=>r.memberId)).size,overdueMonths:late.length,paidMonths:rows.filter(r=>r.status==='Pago').length,reviewMonths:rows.filter(r=>r.status==='Em conferência').length};
}
async function getFinance(db,id=null){
 const filter=id?[id]:[];
 const q=await db.query("SELECT o.member_id,o.competence,o.category,o.amount_cents,o.due_on::text,o.quota_count,COALESCE(p.paid,0)::text AS paid_cents FROM cx27.monthly_obligations o LEFT JOIN LATERAL (SELECT sum(amount_cents) paid FROM cx27.ledger WHERE member_id=o.member_id AND category=o.category AND competence=o.competence) p ON true "+(id?'WHERE o.member_id=$1 ':'')+"ORDER BY o.competence,o.category",filter);
 const l=await db.query("SELECT l.id,l.member_id,l.issued_on::text,l.principal_cents,l.monthly_rate_bps,l.due_on::text,COALESCE(p.principal_paid,0)::text AS principal_paid,COALESCE(p.interest_paid,0)::text AS interest_paid FROM cx27.loans l LEFT JOIN LATERAL (SELECT sum(amount_cents) FILTER(WHERE category='Pagamento de empréstimo') principal_paid,sum(amount_cents) FILTER(WHERE category='Juros de empréstimo') interest_paid FROM cx27.ledger WHERE loan_id=l.id) p ON true "+(id?'WHERE l.member_id=$1 ':'')+"ORDER BY l.issued_on,l.id",filter);
 const i=await db.query("SELECT i.loan_id,i.competence,i.amount_cents,COALESCE(p.paid,0)::text AS paid_cents FROM cx27.loan_interest_due i JOIN cx27.loans l ON l.id=i.loan_id LEFT JOIN LATERAL (SELECT sum(amount_cents) paid FROM cx27.ledger WHERE loan_id=i.loan_id AND category='Juros de empréstimo' AND competence=i.competence) p ON true "+(id?'WHERE l.member_id=$1 ':'')+"ORDER BY i.competence",filter);
 const pending=(await db.query("SELECT r.member_id,a->>'competence' AS competence,sum((a->>'amountCents')::bigint)::text AS amount_cents FROM cx27.receipts r CROSS JOIN LATERAL jsonb_array_elements(r.allocations) a WHERE r.status='pending' AND a->>'category' IN ('Mensalidade','Juros de mensalidade') "+(id?'AND r.member_id=$1 ':'')+"GROUP BY r.member_id,a->>'competence'",filter)).rows;
 const asOf=today(),calendar=contributionCalendar(q.rows,pending,asOf);
 return {obligations:q.rows,loans:l.rows,interest:i.rows,today:asOf,calendar,calendarTotals:calendarTotals(calendar)};
}
async function dashboard(db){
 const finance=await getFinance(db);
 const categories=(await db.query("SELECT category,sum(amount_cents)::text AS total FROM cx27.ledger GROUP BY category ORDER BY category")).rows;
 const months=(await db.query("SELECT to_char(r.paid_on,'YYYY-MM') AS month,l.category,sum(l.amount_cents)::text AS total FROM cx27.ledger l JOIN cx27.receipts r ON r.id=l.receipt_id GROUP BY 1,2 ORDER BY 1,2")).rows;
 const totals=(await db.query("SELECT (SELECT COALESCE(sum(amount_cents),0)::text FROM cx27.ledger) AS received,(SELECT COALESCE(sum(principal_cents),0)::text FROM cx27.loans) AS issued,(SELECT count(*)::int FROM cx27.receipts WHERE status='pending') AS pending,(SELECT COALESCE(sum(amount_cents),0)::text FROM cx27.receipts WHERE status='pending') AS pending_cents")).rows[0];
 return {...finance,categories,months,totals};
}
function contributionAmount(competence,category,quotaCount){
 const q=Number(quotaCount),m=Number(String(competence).slice(5));
 if(!MONTH.test(competence)||m>11||!CONTRIBUTIONS.includes(category)||!Number.isInteger(q)||q<1||q>100)throw fail('Competência, categoria ou cotas inválidas.');
 return q*(category==='Mensalidade'?5000:m<=4?2000:m<=8?3000:4000);
}
async function syncContributions(db,id,q,actor){
 const existing=(await db.query('SELECT competence,category,amount_cents,due_on::text,quota_count FROM cx27.monthly_obligations WHERE member_id=$1',[id])).rows;
 const protectedMonths=new Set((await db.query("SELECT DISTINCT a->>'competence' AS competence FROM cx27.receipts r CROSS JOIN LATERAL jsonb_array_elements(r.allocations) a WHERE r.member_id=$1 AND r.status IN ('pending','approved') AND a->>'category' IN ('Mensalidade','Juros de mensalidade') UNION SELECT DISTINCT competence FROM cx27.ledger WHERE member_id=$1 AND category IN ('Mensalidade','Juros de mensalidade')",[id])).rows.map(x=>x.competence));
 let changed=0;
 for(let m=1;m<=11;m++){
  const competence='2027-'+String(m).padStart(2,'0');
  if(protectedMonths.has(competence))continue;
  const due=competence+'-15';
  for(const category of CONTRIBUTIONS){
   const old=existing.find(x=>x.competence===competence&&x.category===category),amount=contributionAmount(competence,category,q);
   if(old&&Number(old.amount_cents)===amount&&Number(old.quota_count)===q&&old.due_on===due)continue;
   await db.query('INSERT INTO cx27.monthly_obligations(member_id,competence,category,amount_cents,due_on,quota_count,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(member_id,competence,category) DO UPDATE SET amount_cents=EXCLUDED.amount_cents,quota_count=EXCLUDED.quota_count,due_on=EXCLUDED.due_on,updated_by=EXCLUDED.updated_by,updated_at=now()',[id,competence,category,amount,due,q,actor]);
   changed++;
  }
 }
 if(changed)await audit(db,'member',id,'contributions-synced',actor,{quotaCount:q,count:changed});
}
// Existing approved accounts created before quotas became mandatory may declare them once.
async function initializeMemberQuotas(db,id,q){
 if(!Number.isInteger(q)||q<1||q>100)throw fail('Informe de 1 a 100 cotas.');
 const m=await memberLock(db,id);if(m.status!=='active')throw fail('Cadastro não está ativo.',403);
 const old=(await db.query('SELECT quota_count FROM cx27.members WHERE id=$1',[id])).rows[0].quota_count;
 if(old!==null)throw fail('Cotas já definidas. Alterações somente pela administração.',409);
 const history=(await db.query("SELECT EXISTS(SELECT 1 FROM cx27.monthly_obligations WHERE member_id=$1 UNION ALL SELECT 1 FROM cx27.receipts WHERE member_id=$1 AND status IN ('pending','approved') UNION ALL SELECT 1 FROM cx27.ledger WHERE member_id=$1) AS present",[id])).rows[0].present;
 if(history)throw fail('Cadastro possui histórico financeiro. Solicite a conferência das cotas pela administração.',409);
 await db.query('UPDATE cx27.members SET quota_count=$2 WHERE id=$1',[id,q]);
 await audit(db,'member',id,'initial-quota-declared',id,{before:null,after:q});
 await syncContributions(db,id,q,id);
 return {success:true,quotaCount:q};
}
async function ensureMemberCalendar(pool,id){
 return transaction(pool,async db=>{
  const m=await memberLock(db,id);
  const q=(await db.query('SELECT quota_count FROM cx27.members WHERE id=$1',[id])).rows[0].quota_count;
  if(m.status==='active'&&q!==null)await syncContributions(db,id,q,'calendar-repair');
  return q;
 });
}
async function setObligations(pool,b,actor){
 if(!ID.test(String(b.memberId||'')))throw fail('Associado inválido.');
 const q=Number(b.quotaCount);if(!Number.isInteger(q)||q<1||q>100)throw fail('Quantidade de cotas inválida.');
 if(!Array.isArray(b.items)||!b.items.length||b.items.length>22)throw fail('Informe de 1 a 22 obrigações.');
 const items=b.items.map(i=>{if(!MONTH.test(i.competence)||i.competence==='2027-12'||!CONTRIBUTIONS.includes(i.category)||!dateOK(i.dueOn)||!i.dueOn.startsWith(i.competence))throw fail('Competência ou vencimento inválido.');return {...i,dueOn:i.competence+'-15',amountCents:contributionAmount(i.competence,i.category,q)};});
 if(new Set(items.map(i=>i.category+i.competence)).size!==items.length)throw fail('Competências duplicadas.');
 return transaction(pool,async db=>{const member=await memberLock(db,b.memberId);const stored=(await db.query('SELECT quota_count FROM cx27.members WHERE id=$1',[b.memberId])).rows[0].quota_count;if(member.status!=='active'||stored!==q)throw fail('Confirme a quantidade de cotas no cadastro antes de configurar mensalidades.',409);for(const i of items){
 const paid=Number((await db.query('SELECT COALESCE(sum(amount_cents),0) AS paid FROM cx27.ledger WHERE member_id=$1 AND category=$2 AND competence=$3',[b.memberId,i.category,i.competence])).rows[0].paid);
 if(i.amountCents<paid)throw fail('O valor devido não pode ficar abaixo do já recebido.',409);
 const before=(await db.query('SELECT amount_cents,due_on,quota_count FROM cx27.monthly_obligations WHERE member_id=$1 AND competence=$2 AND category=$3',[b.memberId,i.competence,i.category])).rows[0]||null;
 const protectedMonth=(await db.query("SELECT EXISTS(SELECT 1 FROM cx27.receipts r CROSS JOIN LATERAL jsonb_array_elements(r.allocations) a WHERE r.member_id=$1 AND r.status IN ('pending','approved') AND a->>'competence'=$2 AND a->>'category' IN ('Mensalidade','Juros de mensalidade') UNION ALL SELECT 1 FROM cx27.ledger WHERE member_id=$1 AND competence=$2 AND category IN ('Mensalidade','Juros de mensalidade')) AS protected",[b.memberId,i.competence])).rows[0].protected;
 if(protectedMonth&&(!before||Number(before.amount_cents)!==i.amountCents||Number(before.quota_count)!==q))throw fail('Competência com pagamento informado: valores e cotas anteriores preservados.',409);
 await db.query('INSERT INTO cx27.monthly_obligations(member_id,competence,category,amount_cents,due_on,quota_count,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(member_id,competence,category) DO UPDATE SET amount_cents=EXCLUDED.amount_cents,due_on=EXCLUDED.due_on,quota_count=EXCLUDED.quota_count,updated_by=EXCLUDED.updated_by,updated_at=now()',[b.memberId,i.competence,i.category,i.amountCents,i.dueOn,q,actor]);
 await audit(db,'obligation',b.memberId,'set',actor,{before,after:i,quotaCount:q});
 }return {success:true,count:items.length};});
}
async function issueLoan(pool,b,actor){
 if(!ID.test(String(b.memberId||''))||!dateOK(b.issuedOn)||b.issuedOn>today()||!dateOK(b.dueOn)||b.dueOn<b.issuedOn)throw fail('Informe datas válidas e um desembolso já realizado.');
 const principal=cents(b.principalCents),rate=LOAN_RATE_BPS,ref=bankReference(b.bankReference),notes=String(b.notes||'').trim();
 if(!Number.isInteger(rate)||rate<0||rate>10000||notes.length<8||notes.length>800)throw fail('Informe a taxa contratada e a justificativa (8 a 800 caracteres).');
 return transaction(pool,async db=>{await db.query("SELECT pg_advisory_xact_lock(2712027)");const m=await memberLock(db,b.memberId);if(m.status!=='active')throw fail('Associado não está ativo.',409);
 const duplicate=await db.query("SELECT 1 FROM cx27.cash_entries WHERE bank_reference=$1 UNION ALL SELECT 1 FROM cx27.receipts WHERE bank_reference=$1",[ref]);if(duplicate.rowCount)throw fail('Identificador bancário já contabilizado.',409);
 const requestId=b.requestId||null;
 if(requestId){if(!ID.test(requestId))throw fail('Solicitação inválida.');const r=(await db.query('SELECT *,due_on::text AS due_text FROM cx27.loan_requests WHERE id=$1 FOR UPDATE',[requestId])).rows[0];if(!r||r.status!=='approved'||r.member_id!==b.memberId||Number(r.amount_cents)!==principal||r.due_text!==b.dueOn)throw fail('Solicitação não corresponde ao desembolso.',409);}
 const x=await db.query('INSERT INTO cx27.loans(member_id,issued_on,principal_cents,monthly_rate_bps,due_on,bank_reference,notes,created_by,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',[b.memberId,b.issuedOn,principal,rate,b.dueOn,ref,notes,actor,requestId]);
 if(requestId)await db.query("UPDATE cx27.loan_requests SET status='fulfilled' WHERE id=$1",[requestId]);
 await audit(db,'loan',x.rows[0].id,'issue',actor,{memberId:b.memberId,principalCents:principal,monthlyRateBps:rate,issuedOn:b.issuedOn,dueOn:b.dueOn});return {success:true,id:x.rows[0].id};});
}
async function setLoanInterest(pool,b,actor){
 const amount=cents(b.amountCents,true);if(!ID.test(String(b.loanId||''))||!MONTH.test(b.competence))throw fail('Empréstimo ou mês inválido.');
 return transaction(pool,async db=>{
 const l=(await db.query('SELECT member_id,issued_on::text,due_on::text FROM cx27.loans WHERE id=$1',[b.loanId])).rows[0];if(!l)throw fail('Empréstimo não encontrado.',404);
 await memberLock(db,l.member_id);if(b.competence<l.issued_on.slice(0,7)||b.competence>l.due_on.slice(0,7))throw fail('Mês fora do período contratado.');
 const paid=Number((await db.query("SELECT COALESCE(sum(amount_cents),0) AS paid FROM cx27.ledger WHERE loan_id=$1 AND category='Juros de empréstimo' AND competence=$2",[b.loanId,b.competence])).rows[0].paid);
 if(amount<paid)throw fail('Juros inferiores aos valores já pagos.',409);
 const before=(await db.query('SELECT amount_cents FROM cx27.loan_interest_due WHERE loan_id=$1 AND competence=$2',[b.loanId,b.competence])).rows[0]||null;
 await db.query('INSERT INTO cx27.loan_interest_due(loan_id,competence,amount_cents,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(loan_id,competence) DO UPDATE SET amount_cents=EXCLUDED.amount_cents,updated_by=EXCLUDED.updated_by,updated_at=now()',[b.loanId,b.competence,amount,actor]);
 await audit(db,'loan',b.loanId,'interest-set',actor,{competence:b.competence,before,amountCents:amount});return {success:true};});
}
function lateAmount(balance,competence,paidOn){
 if(!MONTH.test(competence)||competence==='2027-12'||!dateOK(paidOn))throw fail('Data ou competência inválida.');
 return paidOn>competence+'-15'?Math.round(balance/10):0;
}
function validateContributionSubmission(obligations,allocations,paidOn){
 for(const category of CONTRIBUTIONS){
  const months=new Set(allocations.filter(x=>x.category===category).map(x=>x.competence));
  for(const month of months){
   const row=obligations.find(x=>x.category===category&&x.competence===month);
   if(!row)throw fail('Confirme as cotas com a administração antes de informar '+month+'.',409);
   const total=allocations.filter(x=>x.category===category&&x.competence===month).reduce((s,x)=>s+x.amountCents,0);
   if(total>Number(row.amount_cents)-Number(row.paid_cents))throw fail('Pagamento supera a obrigação em aberto.',409);
  }
 }
 validateLatePayment(obligations,allocations,paidOn);
}
async function validateNewReceipt(db,id,r,excludeId=null){
 const member=await memberLock(db,id);
 if(member.status!=='active')throw fail('Cadastro não está ativo.',403);
 const months=[...new Set(r.allocations.filter(x=>CONTRIBUTIONS.includes(x.category)||x.category===LATE_CATEGORY).map(x=>x.competence))];
 if(!months.length)return;
 const finance=await getFinance(db,id);
 validateContributionSubmission(finance.obligations,r.allocations,r.paidOn);
 const clash=await db.query("SELECT 1 FROM cx27.receipts r CROSS JOIN LATERAL jsonb_array_elements(r.allocations) a WHERE r.member_id=$1 AND r.status='pending' AND ($3::uuid IS NULL OR r.id<>$3::uuid) AND a->>'category' IN ('Mensalidade','Juros de mensalidade','Juros por atraso') AND a->>'competence'=ANY($2::text[]) LIMIT 1",[id,months,excludeId]);
 if(clash.rowCount)throw fail('Já existe comprovante aguardando conferência para um dos meses. Aguarde a análise antes de enviar outro.',409);
}
function validateLatePayment(obligations,allocations,paidOn){
 const months=new Set(allocations.filter(x=>CONTRIBUTIONS.includes(x.category)||x.category===LATE_CATEGORY).map(x=>x.competence));
 for(const month of months){
  const rows=obligations.filter(x=>x.competence===month&&CONTRIBUTIONS.includes(x.category));
  const lines=allocations.filter(x=>x.competence===month);
  const fee=lines.filter(x=>x.category===LATE_CATEGORY).reduce((s,x)=>s+x.amountCents,0);
  const base=lines.filter(x=>CONTRIBUTIONS.includes(x.category)).reduce((s,x)=>s+x.amountCents,0);
  if(!base){if(fee)throw fail('Juros por atraso devem acompanhar a mensalidade.',409);continue;}
  const balance=rows.reduce((s,x)=>s+Math.max(0,Number(x.amount_cents)-Number(x.paid_cents)),0);
  if(!rows.length)throw fail('Mensalidade não configurada para '+month+'.',409);
  const expected=lateAmount(balance,month,paidOn);
  if(expected&&base!==balance)throw fail('Pagamento em atraso deve quitar o saldo da mensalidade e dos juros do mês.',409);
  if(fee!==expected)throw fail('Juros por atraso de '+month+': confira o acréscimo único de 10% sobre o saldo em aberto.',409);
 }
}
async function validateApproval(db,r){
 await memberLock(db,r.member_id);
 const finance=await getFinance(db,r.member_id);
 const totals=new Map();
 for(const line of r.allocations){
 if(!CONTRIBUTIONS.includes(line.category)&&!LOAN_CATEGORIES.includes(line.category))continue;
 const key=JSON.stringify([line.category,line.competence,line.loanId||null]);
 totals.set(key,(totals.get(key)||0)+cents(line.amountCents));
 }
 // Principal limits across all months in the same receipt.
 const principalByLoan=new Map();
 for(const [key,amount] of totals){
 const [category,month,loanId]=JSON.parse(key);
 if(CONTRIBUTIONS.includes(category)){
 const o=finance.obligations.find(x=>x.category===category&&x.competence===month);
 if(!o)throw fail('Configure a obrigação antes de aprovar '+category+' de '+month+'.',409);
 if(amount>Number(o.amount_cents)-Number(o.paid_cents))throw fail('Pagamento supera a obrigação em aberto.',409);
 }else{
 const l=finance.loans.find(x=>x.id===loanId);if(!l||month<l.issued_on.slice(0,7)||String(r.paid_on).slice(0,10)<l.issued_on)throw fail('Vincule o pagamento a um empréstimo válido do associado.',409);
 if(category==='Pagamento de empréstimo')principalByLoan.set(loanId,(principalByLoan.get(loanId)||0)+amount);
 else {const i=finance.interest.find(x=>x.loan_id===loanId&&x.competence===month);if(!i||amount>Number(i.amount_cents)-Number(i.paid_cents))throw fail('Juros não configurados ou superiores ao valor em aberto.',409);}
 }
 }
 validateLatePayment(finance.obligations,r.allocations,String(r.paid_on).slice(0,10));
 for(const [id,amount] of principalByLoan){const l=finance.loans.find(x=>x.id===id);if(amount>Number(l.principal_cents)-Number(l.principal_paid))throw fail('Devolução supera o saldo devedor.',409);}
}
module.exports={initializeMemberQuotas,ensureMemberCalendar,contributionCalendar,calendarTotals,validateContributionSubmission,validateNewReceipt,LOAN_RATE_BPS,lateAmount,validateLatePayment,contributionAmount,syncContributions,ID,MONTH,LOAN_CATEGORIES,bankReference,cents,today,audit,transaction,memberLock,getFinance,dashboard,setObligations,issueLoan,setLoanInterest,validateApproval};
