'use strict';
const fin=require('./finance');
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const day=v=>{const s=String(v||'');if(!/^2027-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s+'T12:00:00Z').toISOString().slice(0,10)!==s)throw fail('Informe uma data válida de 2027.');return s;};
const note=(v,min=3,max=300)=>{const s=String(v||'').trim();if(s.length<min||s.length>max)throw fail('Informe uma descrição válida.');return s;};
async function lock(db){await db.query("SELECT pg_advisory_xact_lock(2712027)");}
function reconcile(records,bank){
 const key=x=>String(x.bank_reference||'').trim().toUpperCase(),by=new Map();
 for(const r of records){const k=key(r);if(!by.has(k))by.set(k,[]);by.get(k).push(r);}
 const seen=new Set(),rows=bank.map(b=>{const k=key(b),matches=by.get(k)||[];seen.add(k);const r=matches[0];return {...b,status:!matches.length?'Sem registro':matches.length!==1?'Referência duplicada':r.direction!==b.direction||Number(r.amount_cents)!==Number(b.amount_cents)||r.entry_on!==b.entry_on?'Divergente':'Conciliado'};});
 return [...rows,...records.filter(r=>!seen.has(key(r))).map(r=>({...r,status:'Sem extrato'}))];
}
function splitCents(total,members){
 const q=members.reduce((s,m)=>s+Number(m.quota_count||0),0);if(!q||!Number.isSafeInteger(total)||total<0)return [];
 const list=members.filter(m=>Number(m.quota_count)>0).map(m=>({id:m.id,quotas:Number(m.quota_count),share:Math.floor(total*Number(m.quota_count)/q),remainder:(total*Number(m.quota_count))%q}));
 let left=total-list.reduce((s,m)=>s+m.share,0);
 list.sort((a,b)=>b.remainder-a.remainder||a.id.localeCompare(b.id));for(let i=0;i<left;i++)list[i].share++;
 return list;
}
async function operations(db){
 const cash=(await db.query("SELECT id,kind,entry_on::text,amount_cents,description,bank_reference FROM cx27.cash_entries ORDER BY entry_on,id")).rows;
 const bank=(await db.query("SELECT id,entry_on::text,direction,amount_cents,bank_reference FROM cx27.bank_entries ORDER BY entry_on,id")).rows;
 const received=(await db.query("SELECT r.id,r.paid_on::text AS entry_on,r.amount_cents,r.bank_reference,'credit' AS direction FROM cx27.receipts r WHERE r.status='approved'")).rows;
 const loans=(await db.query("SELECT id,issued_on::text AS entry_on,principal_cents AS amount_cents,bank_reference,'debit' AS direction FROM cx27.loans")).rows;
 const records=[...received,...loans,...cash.filter(x=>x.kind!=='opening').map(x=>({...x,direction:x.kind==='income'?'credit':'debit'}))];
 const rows=reconcile(records,bank);
 const sum=(xs)=>xs.reduce((s,x)=>s+Number(x.amount_cents),0);
 const opening=sum(cash.filter(x=>x.kind==='opening')),income=sum(cash.filter(x=>x.kind==='income')),expense=sum(cash.filter(x=>x.kind==='expense'));
 const balance=opening+sum(received)+income-sum(loans)-expense;
 const reserved=Number((await db.query("SELECT COALESCE(sum(amount_cents),0)::text AS n FROM cx27.loan_requests WHERE status='approved'")).rows[0].n);
 const requests=(await db.query("SELECT r.id,r.member_id,m.full_name,r.amount_cents,r.due_on::text,r.notes,r.status,r.review_notes,r.created_at FROM cx27.loan_requests r JOIN cx27.members m ON m.id=r.member_id ORDER BY r.created_at DESC")).rows;
 const members=(await db.query("SELECT m.id,m.full_name,m.quota_count,COALESCE(sum(l.amount_cents) FILTER(WHERE l.category='Mensalidade'),0)::text AS capital FROM cx27.members m LEFT JOIN cx27.ledger l ON l.member_id=m.id GROUP BY m.id ORDER BY m.full_name")).rows;
 const totals=(await db.query("SELECT category,sum(amount_cents)::text AS amount FROM cx27.ledger GROUP BY category")).rows;
 const result=totals.filter(x=>['Juros de mensalidade','Juros por atraso','Juros de empréstimo','Rifa','Evento','Outros'].includes(x.category)).reduce((s,x)=>s+Number(x.amount),0)+income-expense;
 return {cash,bank,reconciliation:rows,requests,members,opening,income,expense,balance,reserved,available:balance-reserved,result,capital:members.reduce((s,m)=>s+Number(m.capital),0),openingConfirmed:cash.some(x=>x.kind==='opening'),unmatched:rows.filter(r=>r.status!=='Conciliado').length};
}
async function addCash(pool,b,actor){
 const kind=String(b.kind),entry=day(b.entryOn),amount=fin.cents(Number(b.amountCents)),description=note(b.description),ref=kind==='opening'?null:fin.bankReference(b.bankReference);
 if(!['opening','income','expense'].includes(kind)||kind==='opening'&&entry!=='2027-01-01'||entry>fin.today()||b.confirmed!==true)throw fail('Confirme uma movimentação real; saldo inicial em 01/01/2027.');
 return fin.transaction(pool,async db=>{await lock(db);if(ref){const q=await db.query("SELECT 1 FROM cx27.receipts WHERE bank_reference=$1 UNION ALL SELECT 1 FROM cx27.loans WHERE bank_reference=$1",[ref]);if(q.rowCount)throw fail('Referência já contabilizada.',409);}
 const x=await db.query('INSERT INTO cx27.cash_entries(kind,entry_on,amount_cents,description,bank_reference,actor) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[kind,entry,amount,description,ref,actor]);await fin.audit(db,'cash',x.rows[0].id,'record',actor,{kind,amount,entry});return {success:true};});
}
async function importBank(pool,b,actor){
 if(!Array.isArray(b.entries)||!b.entries.length||b.entries.length>200)throw fail('Informe de 1 a 200 linhas.');
 const entries=b.entries.map(e=>({entry:day(e.entryOn),direction:e.direction,amount:fin.cents(Number(e.amountCents)),ref:fin.bankReference(e.bankReference)}));
 if(entries.some(e=>!['credit','debit'].includes(e.direction)||e.entry>fin.today()))throw fail('Data ou direção inválida.');
 if(new Set(entries.map(e=>e.ref)).size!==entries.length)throw fail('Referências repetidas no arquivo.');
 return fin.transaction(pool,async db=>{await lock(db);let count=0;for(const e of entries){const r=await db.query('INSERT INTO cx27.bank_entries(entry_on,direction,amount_cents,bank_reference,actor) VALUES($1,$2,$3,$4,$5) ON CONFLICT(bank_reference) DO NOTHING RETURNING id',[e.entry,e.direction,e.amount,e.ref,actor]);if(r.rowCount)count++;else{const old=(await db.query('SELECT entry_on::text,direction,amount_cents FROM cx27.bank_entries WHERE bank_reference=$1',[e.ref])).rows[0];if(old.entry_on!==e.entry||old.direction!==e.direction||Number(old.amount_cents)!==e.amount)throw fail('Extrato divergente para referência existente.',409);}}await fin.audit(db,'bank','2027','import',actor,{count});return {success:true,count};});
}
async function requestLoan(pool,memberId,b){
 const amount=fin.cents(Number(b.amountCents)),due=day(b.dueOn),notes=note(b.notes,3,500);
 if(due<fin.today())throw fail('Vencimento anterior à data atual.');
 return fin.transaction(pool,async db=>{const m=await fin.memberLock(db,memberId);if(m.status!=='active')throw fail('Cadastro não ativo.',403);const q=(await db.query('SELECT quota_count FROM cx27.members WHERE id=$1',[memberId])).rows[0].quota_count;if(!q)throw fail('Confirme suas cotas antes de solicitar.',409);const x=await db.query('INSERT INTO cx27.loan_requests(member_id,amount_cents,due_on,notes) VALUES($1,$2,$3,$4) RETURNING id',[memberId,amount,due,notes]);await fin.audit(db,'loan_request',x.rows[0].id,'request',memberId);return {success:true};});
}
async function reviewRequest(pool,b,actor){
 if(!fin.ID.test(String(b.id||''))||!['approved','rejected'].includes(b.decision))throw fail('Decisão inválida.');
 const notes=note(b.notes,3,500);
 return fin.transaction(pool,async db=>{await lock(db);const r=(await db.query("SELECT * FROM cx27.loan_requests WHERE id=$1 FOR UPDATE",[b.id])).rows[0];if(!r||r.status!=='pending')throw fail('Solicitação já analisada.',409);
 if(b.decision==='approved'){const o=await operations(db);if(!o.openingConfirmed&&o.bank.length===0)throw fail('Registre e confira o saldo antes de aprovar.',409);if(o.unmatched>0)throw fail('Concilie as movimentações antes de aprovar.',409);if(o.available<Number(r.amount_cents))throw fail('Saldo disponível insuficiente.',409);}
 await db.query('UPDATE cx27.loan_requests SET status=$2,review_notes=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$1',[b.id,b.decision,notes,actor]);await fin.audit(db,'loan_request',b.id,b.decision,actor);return {success:true};});
}
module.exports={day,lock,reconcile,splitCents,operations,addCash,importBank,requestLoan,reviewRequest};
