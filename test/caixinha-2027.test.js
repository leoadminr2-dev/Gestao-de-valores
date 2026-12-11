'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cpfDigits,validDate,fileOk,parseReceipt,MAX_BYTES}=require('../caixinha-2027/api');

test('CPF válido e variações de pontuação',()=>{
 assert.equal(cpfDigits('529.982.247-25'),'52998224725');
 assert.equal(cpfDigits('52998224725'),'52998224725');
});
test('CPF inválido ou repetido não entra no cadastro',()=>{
 for(const cpf of ['111.111.111-11','123.456.789-00','00000000000','abc','123456789'])assert.equal(cpfDigits(cpf),'');
});
test('datas obrigatoriamente pertencem ao exercício de 2027 e são reais',()=>{
 assert.equal(validDate('2027-12-11'),true);
 assert.equal(validDate('2027-02-29'),false);
 assert.equal(validDate('2027-02-30'),false);
 assert.equal(validDate('2026-12-11'),false);
 assert.equal(validDate('2027-13-01'),false);
 assert.equal(validDate('2027-01-01'),true);
});
test('assinaturas reais dos anexos e tamanho',()=>{
 assert.equal(MAX_BYTES,1024*1024);
 assert.equal(fileOk(Buffer.from([255,216,255,0,0,0]),'image/jpeg'),true);
 assert.equal(fileOk(Buffer.from('%PDF-1.7 extra'), 'application/pdf'),true);
 assert.equal(fileOk(Buffer.from('not a PDF'), 'application/pdf'),false);
 assert.equal(fileOk(Buffer.from('hello'), 'text/plain'),false);
});
test('comprovantes de 2026 são bloqueados para não misturar exercícios',()=>{
 assert.throws(()=>parseReceipt({paidOn:'2026-11-03',amountCents:5000,allocations:[],fileType:'application/pdf'}),/2027/);
});
test('valor inválido é rejeitado',()=>{
 assert.throws(()=>parseReceipt({paidOn:'2027-01-10',amountCents:-1,allocations:[{category:'Mensalidade',amountCents:-1}],fileType:'application/pdf'}),/Valor inválido|data válida/);
});


test('associado pode corrigir rateio rejeitado e manter arquivo original',()=>{
 const data={paidOn:'2027-02-05',amountCents:10000,allocations:[
  {category:'Mensalidade',amountCents:5000,competence:'2027-02'},
  {category:'Rifa',amountCents:5000}
 ],notes:'Ajuste de finalidade'};
 const valid=parseReceipt(data,false,'2027-02-06');
 assert.equal(valid.cents,10000);
 assert.equal(valid.allocations.length,2);
 assert.equal(valid.notes,'Ajuste de finalidade');
 assert.equal(valid.bytes,undefined);
});
test('a correção recusa soma divergente, mês inválido e depósito futuro',()=>{
 const base={paidOn:'2027-02-05',amountCents:5000,allocations:[{category:'Mensalidade',amountCents:5000,competence:'2027-02'}]};
 assert.throws(()=>parseReceipt({...base,amountCents:6000},false,'2027-02-06'),/soma/);
 assert.throws(()=>parseReceipt({...base,allocations:[{category:'Mensalidade',amountCents:5000,competence:'2026-12'}]},false,'2027-02-06'),/competência/);
 assert.throws(()=>parseReceipt(base,false,'2027-02-04'),/data válida/);
});

test('banco 2027 exclusivo: cadastro, sessão, comprovante, lançamento e números em transação revertida', {skip:!process.env.CAIXINHA27_DATABASE_URL}, async()=>{
 const {Pool}=require('pg');
 const {randomBytes}=require('node:crypto');
 const pool=new Pool({connectionString:process.env.CAIXINHA27_DATABASE_URL,connectionTimeoutMillis:15000});
 let db;
 try {
  db=await pool.connect();
  assert.equal((await db.query('SELECT current_database() AS db')).rows[0].db,'caixinha_2027');
  await db.query('BEGIN');
  const h=()=>randomBytes(32).toString('hex');
  const member=(await db.query("INSERT INTO cx27.members(full_name,cpf_hmac,cpf_last4,phone,address,password_salt,password_hash) VALUES('TESTE AUTOMATIZADO', $1,'0000','00000000000','ENDERECO SINTETICO', $2,$3) RETURNING id,status",[h(),h().slice(0,32),h()+h()])).rows[0];
  assert.equal(member.status,'pending');
  await db.query("UPDATE cx27.members SET status='active' WHERE id=$1",[member.id]);
  await db.query("INSERT INTO cx27.sessions(token_hash,member_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[h(),member.id]);
  const receipt=(await db.query("INSERT INTO cx27.receipts(member_id,paid_on,amount_cents,allocations,mime,filename,file_bytes,file_sha256) VALUES($1,'2027-01-01',100,'[]','application/pdf','test.pdf',$2,$3) RETURNING id,status",[member.id,Buffer.from('%PDF-TESTE'),h()])).rows[0];
  assert.equal(receipt.status,'pending');
  await db.query("INSERT INTO cx27.ledger(member_id,receipt_id,line_index,category,amount_cents,approved_by) VALUES($1,$2,0,'Mensalidade',100,'teste')",[member.id,receipt.id]);
  await db.query("UPDATE cx27.receipts SET status='approved' WHERE id=$1",[receipt.id]);
  assert.equal(Number((await db.query('SELECT sum(amount_cents) AS total FROM cx27.ledger WHERE member_id=$1',[member.id])).rows[0].total),100);
  const event=(await db.query("INSERT INTO cx27.events(title,total_numbers) VALUES('TESTE AUTOMATIZADO',5) RETURNING id")).rows[0];
  await db.query("INSERT INTO cx27.event_numbers(event_id,number,member_id) VALUES($1,1,$2)",[event.id,member.id]);
  await db.query('SAVEPOINT duplicate_number');
  await assert.rejects(db.query("INSERT INTO cx27.event_numbers(event_id,number,member_id) VALUES($1,1,$2)",[event.id,member.id]),{code:'23505'});
  await db.query('ROLLBACK TO SAVEPOINT duplicate_number');
 } finally {
  if(db){try{await db.query('ROLLBACK');}finally{db.release();}}
  await pool.end();
 }
});


test('convite inicial exige segredo aleatório correto e não expirado',()=>{
 const {validInvite}=require('../caixinha-2027/api');const {createHash}=require('node:crypto');
 const token='a'.repeat(64), hash=createHash('sha256').update(token).digest('hex'), now=Date.parse('2027-01-01T00:00:00Z');
 assert.equal(validInvite(token,hash,'2027-01-02T00:00:00Z',now),true);
 for(const bad of ['', 'b'.repeat(64),null])assert.equal(validInvite(bad,hash,'2027-01-02T00:00:00Z',now),false);
 assert.equal(validInvite(token,hash,'2027-01-01T00:00:00Z',now),false);
 assert.equal(validInvite(token,hash,'invalid',now),false);
});

test('pagamento combinado das cinco categorias preserva referências e total',()=>{
 const allocations=[
 {category:'Mensalidade',amountCents:5000,competence:'2027-02'},
 {category:'Juros de mensalidade',amountCents:2000,competence:'2027-02'},
 {category:'Rifa',amountCents:1000,competence:'2027-02',eventName:'Rifa fevereiro'},
 {category:'Pagamento de empréstimo',amountCents:12500,competence:'2027-02'},
 {category:'Juros de empréstimo',amountCents:20000,competence:'2027-02'}
 ];
 const base={paidOn:'2027-02-15',amountCents:40500,allocations};
 const valid=parseReceipt(base,false,'2027-02-15');
 assert.equal(valid.cents,40500);assert.equal(valid.allocations.length,5);
 assert.equal(valid.allocations[2].eventName,'Rifa fevereiro');
 assert.equal(valid.allocations[3].competence,'2027-02');
 assert.throws(()=>parseReceipt({...base,amountCents:40501},false,'2027-02-15'),/soma/);
 assert.throws(()=>parseReceipt({...base,allocations:allocations.map((a,i)=>i===3?{...a,competence:''}:a)},false,'2027-02-15'),/competência/);
});
test('portal expõe cinco categorias, seleção de pagamento e resumo único',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'../caixinha-2027/associado.html'),'utf8');
 const js=fs.readFileSync(path.join(__dirname,'../caixinha-2027/associado.js'),'utf8');
 for(const id of ['categoryCards','categoryDetail','paymentChoices','allocationList','allocationTotal','paymentSummaryLines','paymentMatch','ledgerFilter','receiptFile'])assert.ok(html.includes('id="'+id+'"'),id);
 for(const title of ['Mensalidade','Juros da mensalidade','Rifas e eventos','Empréstimo / devolução','Juros do empréstimo'])assert.ok(js.includes(title),title);
 assert.ok(js.includes("data?.categoryTotals"));assert.ok(js.includes("A soma dos itens deve ser igual ao valor real do depósito."));
});

test('web push restrito a provedores públicos com chaves válidas',()=>{
 const {validatedSubscription,vapid}=require('../caixinha-2027/push');
 const {createECDH}=require('node:crypto');
 const key=createECDH('prime256v1');key.generateKeys();
 const keys={p256dh:key.getPublicKey().toString('base64url'),auth:Buffer.alloc(16,1).toString('base64url')};
 const valid={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys};
 assert.deepEqual(validatedSubscription(valid),valid);
 for(const endpoint of ['http://fcm.googleapis.com/fcm/send/x','https://127.0.0.1/x','https://fcm.googleapis.com.evil.test/x','https://fcm.googleapis.com:444/x','https://user@fcm.googleapis.com/x'])assert.throws(()=>validatedSubscription({...valid,endpoint}));
 assert.throws(()=>validatedSubscription({...valid,keys:{...keys,auth:'invalid'}}));
 const old=process.env.ASSOCIATE27_PEPPER;
 try{process.env.ASSOCIATE27_PEPPER='synthetic-test-secret-'.repeat(3);const v=vapid();assert.equal(Buffer.from(v.publicKey,'base64url').length,65);assert.equal(Buffer.from(v.privateKey,'base64url').length,32);assert.equal(v.publicKey,vapid().publicKey);}
 finally{if(old===undefined)delete process.env.ASSOCIATE27_PEPPER;else process.env.ASSOCIATE27_PEPPER=old;}
});
test('new and resubmitted receipts queue alerts to both registered devices in a rollback-only transaction',{skip:!process.env.CAIXINHA27_DATABASE_URL},async()=>{
 const {Pool}=require('pg');const {randomBytes}=require('node:crypto');
 const pool=new Pool({connectionString:process.env.CAIXINHA27_DATABASE_URL,connectionTimeoutMillis:15000});
 let db;
 try{
  db=await pool.connect();await db.query('BEGIN');const h=()=>randomBytes(32).toString('hex');
  const devices=[];
  for(let i=0;i<2;i++){const d=await db.query("INSERT INTO cx27.admin_push_devices(admin_email,endpoint,subscription) VALUES($1,$2,'{}') RETURNING id",['test-'+h()+'@example.invalid','https://fcm.googleapis.com/fcm/send/'+h()]);devices.push(d.rows[0].id);}
  const m=await db.query("INSERT INTO cx27.members(full_name,cpf_hmac,cpf_last4,phone,address,password_salt,password_hash) VALUES('TESTE ALERTAS',$1,'0000','00000000000','ENDERECO SINTETICO',$2,$3) RETURNING id",[h(),h().slice(0,32),h()+h()]);
  const r=await db.query("INSERT INTO cx27.receipts(member_id,paid_on,amount_cents,allocations,mime,filename,file_bytes,file_sha256) VALUES($1,'2027-02-01',100,'[]','application/pdf','test.pdf',$2,$3) RETURNING id,status",[m.rows[0].id,Buffer.from('%PDF-TESTE'),h()]);
  const id=r.rows[0].id;
  const count=async()=>Number((await db.query('SELECT count(*) AS n FROM cx27.admin_push_queue WHERE receipt_id=$1 AND device_id=ANY($2::uuid[])',[id,devices])).rows[0].n);
  assert.equal(r.rows[0].status,'pending');assert.equal(await count(),2);
  await db.query("UPDATE cx27.receipts SET status='approved' WHERE id=$1",[id]);assert.equal(await count(),2);
  await db.query("UPDATE cx27.receipts SET status='rejected' WHERE id=$1",[id]);
  await db.query("UPDATE cx27.receipts SET status='pending' WHERE id=$1",[id]);assert.equal(await count(),4);
 }finally{if(db){try{await db.query('ROLLBACK');}finally{db.release();}}await pool.end();}
});

test('valores monetários aceitam separador decimal sem multiplicar por cem',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const src=fs.readFileSync(path.join(__dirname,'../caixinha-2027/associado.js'),'utf8');
 const fn=src.slice(src.indexOf(' function cents(s){'),src.indexOf(' function readFile(file)'));
 const parse=vm.runInNewContext('('+fn.trim()+')');
 for(const [value,expected] of [['50,00',5000],['50.00',5000],['50',5000],['1.000,00',100000]])assert.equal(parse(value),expected);
 for(const value of ['1.000','50.000','5.00.0','-50','0'])assert.throws(()=>parse(value));
});
test('referência bancária normalizada e vínculo de empréstimo preservados',()=>{
 const fin=require('../caixinha-2027/finance');assert.equal(fin.bankReference(' abc 123 '),'ABC123');assert.throws(()=>fin.bankReference('x'));
 const id='00000000-0000-4000-8000-000000000001';
 const x=parseReceipt({paidOn:'2027-02-01',amountCents:100,allocations:[{category:'Pagamento de empréstimo',amountCents:100,competence:'2027-02',loanId:id}]},false,'2027-02-01');
 assert.equal(x.allocations[0].loanId,id);assert.throws(()=>parseReceipt({paidOn:'2027-02-01',amountCents:100,allocations:[null]},false,'2027-02-01'));
});
test('financeiro real limita pagamentos e empréstimos por associado, com reversão de dados de teste',{skip:!process.env.CAIXINHA27_DATABASE_URL},async()=>{
 const {Pool}=require('pg'),{randomBytes}=require('node:crypto'),fin=require('../caixinha-2027/finance');
 const pool=new Pool({connectionString:process.env.CAIXINHA27_DATABASE_URL,connectionTimeoutMillis:15000});
 let db;
 try{db=await pool.connect();await db.query('BEGIN');const h=()=>randomBytes(32).toString('hex');
 const m=(await db.query("INSERT INTO cx27.members(full_name,cpf_hmac,cpf_last4,phone,address,password_salt,password_hash,status) VALUES('TESTE FINANCEIRO',$1,'0000','00000000000','ENDERECO SINTETICO',$2,$3,'active') RETURNING id",[h(),h().slice(0,32),h()+h()])).rows[0].id;
 await db.query("INSERT INTO cx27.monthly_obligations(member_id,competence,category,amount_cents,due_on,updated_by) VALUES($1,'2027-02','Mensalidade',5000,'2027-02-10','teste')",[m]);
 const loan=(await db.query("INSERT INTO cx27.loans(member_id,issued_on,principal_cents,monthly_rate_bps,due_on,bank_reference,notes,created_by) VALUES($1,'2027-01-01',100000,2000,'2027-09-01',$2,'teste sintetico','teste') RETURNING id",[m,h()])).rows[0].id;
 await db.query("INSERT INTO cx27.loan_interest_due(loan_id,competence,amount_cents,updated_by) VALUES($1,'2027-02',20000,'teste')",[loan]);
 const r={member_id:m,paid_on:'2027-02-10',allocations:[{category:'Mensalidade',competence:'2027-02',amountCents:5000},{category:'Pagamento de empréstimo',competence:'2027-02',amountCents:12500,loanId:loan},{category:'Juros de empréstimo',competence:'2027-02',amountCents:20000,loanId:loan}]};
 await fin.validateApproval(db,r);
 await assert.rejects(fin.validateApproval(db,{...r,allocations:[{...r.allocations[0],amountCents:5001}]}),/supera/);
 await assert.rejects(fin.validateApproval(db,{...r,allocations:[{...r.allocations[1],amountCents:100001}]}),/supera/);
 await assert.rejects(fin.validateApproval(db,{...r,allocations:[{...r.allocations[2],amountCents:20001}]}),/Juros/);
 await assert.rejects(fin.validateApproval(db,{...r,allocations:[{...r.allocations[1],loanId:null}]}),/empréstimo/);
 const fileHash=h(),ref=h();const receipt=(await db.query("INSERT INTO cx27.receipts(member_id,paid_on,amount_cents,allocations,mime,filename,file_bytes,file_sha256,status,bank_reference) VALUES($1,'2027-02-10',5000,'[]','application/pdf','test.pdf',$2,$3,'approved',$4) RETURNING id",[m,Buffer.from('%PDF-TESTE'),fileHash,ref])).rows[0].id;
 await db.query("INSERT INTO cx27.ledger(member_id,receipt_id,line_index,category,amount_cents,competence,approved_by) VALUES($1,$2,0,'Mensalidade',5000,'2027-02','teste')",[m,receipt]);
 await assert.rejects(fin.validateApproval(db,{...r,allocations:[r.allocations[0]]}),/supera/);
 await db.query('SAVEPOINT duplicate_file');
 await assert.rejects(db.query("INSERT INTO cx27.receipts(member_id,paid_on,amount_cents,allocations,mime,filename,file_bytes,file_sha256) VALUES($1,'2027-02-10',9999,'[]','application/pdf','test.pdf',$2,$3)",[m,Buffer.from('%PDF-TESTE'),fileHash]),{code:'23505'});
 await db.query('ROLLBACK TO SAVEPOINT duplicate_file');
 await db.query('SAVEPOINT duplicate_bank');
 await assert.rejects(db.query("INSERT INTO cx27.receipts(member_id,paid_on,amount_cents,allocations,mime,filename,file_bytes,file_sha256,status,bank_reference) VALUES($1,'2027-02-10',9999,'[]','application/pdf','test.pdf',$2,$3,'approved',$4)",[m,Buffer.from('%PDF-TESTE'),h(),ref]),{code:'23505'});
 await db.query('ROLLBACK TO SAVEPOINT duplicate_bank');
 await fin.audit(db,'member',m,'test','teste');
 const state=await fin.getFinance(db,m);assert.equal(Number(state.obligations[0].paid_cents),5000);assert.equal(Number(state.loans[0].principal_cents),100000);
 }finally{if(db){try{await db.query('ROLLBACK');}finally{db.release();}}await pool.end();}
});

test('administração unificada mantém endereço do associado e redireciona legado sem misturar exercícios',()=>{
 const fs=require('node:fs'),path=require('node:path'),read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
 const server=read('server.js'),root=read('index.html'),admin=read('caixinha-2027/admin.html'),ui=read('app-ui.js'),secure=read('secure-client.js'),sw=read('sw.js');
 assert.ok(server.includes("'/gestao/2027':'caixinha-2027/admin.html'"));
 assert.ok(server.includes("'/caixinha-2027':'caixinha-2027/associado.html'"));
 assert.ok(server.includes("Location:'/gestao/2027'"));assert.ok(server.includes('Registros de 2027 devem ser geridos no exercício 2027.'));
 assert.ok(root.includes('href="/gestao/2027"'));assert.ok(ui.includes('Conferir 2027'));assert.ok(!ui.includes('<option value="2027"'));
 assert.ok(secure.includes("request('/api/2027/admin/summary')"));assert.ok(secure.includes("location.replace(target)"));assert.ok(secure.includes('Conclua a sincronização'));
 assert.ok(sw.includes('/gestao/2027#conferencia'));
 const sections=['financeiro','associados','conferencia','mensalidades','emprestimos','eventos','auditoria','notificacoes'];
 for(const s of sections){assert.ok(admin.includes('data-section="'+s+'"'),s);assert.ok(admin.includes('data-admin-panel="'+s+'"'),s);}
 for(const id of ['receipt','members','obligationForm','loanForm','interestForm','eventForm','enablePush','auditRefresh','financePrint'])assert.ok(admin.includes(id),id);
});
test('resumo administrativo de 2027 recusa visitante não autenticado',async()=>{
 const {createCaixinha27Api}=require('../caixinha-2027/api');
 let result;
 const api=createCaixinha27Api({getAccess:async()=>({status:401}),bodyJson:async()=>({}),respond:(_res,status,data)=>{result={status,data};},headers:()=>{}});
 await api.handle({method:'GET',headers:{},socket:{remoteAddress:'127.0.0.91'}},{},new URL('https://example.invalid/api/2027/admin/summary'));
 assert.equal(result.status,401);assert.ok(!('receivedCents' in result.data));
});

test('lista importada preserva nomes e cotas sem criar contas ou cobranças',()=>{
 const fs=require('node:fs'),path=require('node:path'),read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
 const sql=read('caixinha-2027/roster-schema.sql'),api=read('caixinha-2027/api.js'),html=read('caixinha-2027/admin.html');
 assert.ok(sql.includes('quota_count'));assert.ok(sql.includes('member_id uuid UNIQUE'));assert.ok(!sql.includes('cpf_hmac'));assert.ok(!sql.includes('password_hash'));
 assert.ok(!api.includes("'/api/2027/admin/roster/link'"));const js=read('caixinha-2027/admin.js');assert.ok(!js.includes('data-roster-link'));assert.ok(!html.includes('Vínculo de cadastro'));assert.ok(js.includes('matches.length===1&&sameName.length===1'));
 assert.ok(html.includes('id="rosterRows"'));assert.ok(html.includes('id="rosterSearch"'));
});
test('lista importada não é acessível sem autenticação administrativa',async()=>{
 const {createCaixinha27Api}=require('../caixinha-2027/api');let result;
 const api=createCaixinha27Api({getAccess:async()=>({status:401}),bodyJson:async()=>({}),respond:(_res,status,data)=>{result={status,data};},headers:()=>{}});
 await api.handle({method:'GET',headers:{},socket:{remoteAddress:'127.0.0.93'}},{},new URL('https://example.invalid/api/2027/admin/roster'));
 assert.equal(result.status,401);assert.ok(!('entries' in result.data));
});

 test('Pix: normaliza telefone e aceita os formatos previstos',()=>{const {pixDetails}=require('../caixinha-2027/api');assert.deepEqual(pixDetails({pixType:'Telefone',pixKey:'(21) 99999-0000'}),{type:'Telefone',key:'+5521999990000'});assert.equal(pixDetails({pixType:'E-mail',pixKey:'teste@example.com'}).key,'teste@example.com');assert.equal(pixDetails({pixType:'Aleatória',pixKey:'123e4567-e89b-12d3-a456-426614174000'}).type,'Aleatória');assert.throws(()=>pixDetails({pixType:'CPF',pixKey:'123'}));assert.throws(()=>pixDetails({}));});

test('cadastro completo exige referência e normaliza dados sem alterar CPF',()=>{const {profileDetails}=require('../caixinha-2027/api');const b={fullName:'Pessoa Exemplo',phone:'(21) 99999-0000',address:'Rua Exemplo 100, Rio de Janeiro',reference:'Próximo à escola',pixType:'E-mail',pixKey:'exemplo@example.com'};assert.equal(profileDetails(b).reference,b.reference);assert.equal(profileDetails(b).phone,'21999990000');assert.throws(()=>profileDetails({...b,reference:''}));assert.throws(()=>profileDetails({...b,fullName:'X'}));});
test('edição administrativa de cadastro exige autenticação',async()=>{const {createCaixinha27Api}=require('../caixinha-2027/api');let result;const api=createCaixinha27Api({getAccess:async()=>({status:401}),bodyJson:async()=>({}),respond:(_res,status,data)=>{result={status,data};},headers:()=>{}});await api.handle({method:'POST',headers:{},socket:{remoteAddress:'127.0.0.94'}},{},new URL('https://example.invalid/api/2027/admin/member/profile'));assert.equal(result.status,401);});

test('quantidade cadastral de cotas aceita somente inteiros de 1 a 100',()=>{const {quotaCount}=require('../caixinha-2027/api');assert.equal(quotaCount('3'),3);assert.equal(quotaCount(100),100);for(const x of [null,undefined,'',0,-1,1.5,101,true,{},'2e1'])assert.throws(()=>quotaCount(x));});

test('regra de contribuições 2027 por cota: mensalidade fixa e juros por faixa',()=>{const f=require('../caixinha-2027/finance');let total=0;for(let m=1;m<=11;m++){const month='2027-'+String(m).padStart(2,'0');assert.equal(f.contributionAmount(month,'Mensalidade',3),15000);const interest=m<=4?6000:m<=8?9000:12000;assert.equal(f.contributionAmount(month,'Juros de mensalidade',3),interest);total+=15000+interest;}assert.equal(total,261000);assert.throws(()=>f.contributionAmount('2027-12','Mensalidade',1));});

test('vencimento dia 15 e acréscimo único de 10% sobre saldo mensal',()=>{const f=require('../caixinha-2027/finance');assert.equal(f.lateAmount(7000,'2027-01','2027-01-15'),0);assert.equal(f.lateAmount(7000,'2027-01','2027-01-16'),700);assert.equal(f.lateAmount(24000,'2027-05','2027-06-01'),2400);assert.equal(f.LOAN_RATE_BPS,2000);const rows=[{competence:'2027-01',category:'Mensalidade',amount_cents:5000,paid_cents:0},{competence:'2027-01',category:'Juros de mensalidade',amount_cents:2000,paid_cents:0}];const allocations=rows.map(o=>({competence:o.competence,category:o.category,amountCents:o.amount_cents}));assert.throws(()=>f.validateLatePayment(rows,allocations,'2027-01-16'),/10%/);f.validateLatePayment(rows,[...allocations,{competence:'2027-01',category:'Juros por atraso',amountCents:700}],'2027-01-16');});

test('calendário financeiro distingue previsto, confirmado, atraso e conferência',()=>{const f=require('../caixinha-2027/finance');const rows=[];for(const month of ['2027-01','2027-02','2027-03'])for(const category of ['Mensalidade','Juros de mensalidade'])rows.push({member_id:'a',competence:month,due_on:month+'-15',quota_count:2,category,amount_cents:category==='Mensalidade'?10000:4000,paid_cents:month==='2027-01'?(category==='Mensalidade'?10000:4000):0});const c=f.contributionCalendar(rows,[{member_id:'a',competence:'2027-02',amount_cents:14000}],'2027-03-16');assert.deepEqual(c.map(x=>x.status),['Pago','Em conferência','Em atraso']);assert.equal(c[2].lateFee,1400);const total=f.calendarTotals(c);assert.equal(total.expected,42000);assert.equal(total.paid,14000);assert.equal(total.pending,14000);assert.equal(total.overdue,14000);assert.equal(total.overdueMembers,1);});
test('envio de contribuição rejeita competência inexistente e excesso',()=>{const f=require('../caixinha-2027/finance');const line={category:'Mensalidade',competence:'2027-01',amountCents:5000};assert.throws(()=>f.validateContributionSubmission([], [line],'2027-01-10'),/confirme/i);assert.throws(()=>f.validateContributionSubmission([{category:line.category,competence:line.competence,amount_cents:5000,paid_cents:100}], [line],'2027-01-10'),/supera/);});

test('confirmação isolada de cotas exige autenticação administrativa',async()=>{const {createCaixinha27Api}=require('../caixinha-2027/api');let result;const api=createCaixinha27Api({getAccess:async()=>({status:401}),bodyJson:async()=>({}),respond:(_res,status,data)=>{result={status,data};},headers:()=>{}});await api.handle({method:'POST',headers:{},socket:{remoteAddress:'127.0.0.95'}},{},new URL('https://example.invalid/api/2027/admin/member/quotas'));assert.equal(result.status,401);});

test('conciliação detecta valores divergentes e extrato ausente',()=>{const {reconcile}=require('../caixinha-2027/operations');const a={bank_reference:'PIX123',entry_on:'2027-01-15',direction:'credit',amount_cents:7000};assert.equal(reconcile([a],[a])[0].status,'Conciliado');assert.equal(reconcile([a],[{...a,amount_cents:7100}])[0].status,'Divergente');assert.equal(reconcile([a],[])[0].status,'Sem extrato');assert.equal(reconcile([],[a])[0].status,'Sem registro');assert.equal(reconcile([a,a],[a])[0].status,'Referência duplicada');});
test('rateio conserva todos os centavos e respeita as cotas',()=>{const {splitCents}=require('../caixinha-2027/operations');const members=[{id:'a',quota_count:1},{id:'b',quota_count:2},{id:'c',quota_count:3}];for(let i=0;i<1000;i++){const rows=splitCents(i,members);assert.equal(rows.reduce((s,m)=>s+m.share,0),i);}assert.deepEqual(splitCents(0,[]),[]);});
test('operações administrativas exigem autenticação',async()=>{const {createCaixinha27Api}=require('../caixinha-2027/api');let result;const api=createCaixinha27Api({getAccess:async()=>({status:401}),bodyJson:async()=>({}),respond:(_res,status,data)=>{result={status,data};},headers:()=>{}});for(const p of ['operations','cash','bank-import','loan-request']){await api.handle({method:'POST',headers:{},socket:{remoteAddress:'127.0.0.96'}},{},new URL('https://example.invalid/api/2027/admin/'+p));assert.equal(result.status,401);}});

test('homologação SQL integrada de calendário, duplicidade, caixa e conciliação com rollback',{skip:!process.env.CAIXINHA27_DATABASE_URL},async()=>{
 const {Pool}=require('pg'),{randomBytes}=require('node:crypto'),fin=require('../caixinha-2027/finance'),ops=require('../caixinha-2027/operations');
 const pool=new Pool({connectionString:process.env.CAIXINHA27_DATABASE_URL,connectionTimeoutMillis:15000});let db;
 try{
 db=await pool.connect();await db.query('BEGIN');const h=()=>randomBytes(32).toString('hex');
 const before=await ops.operations(db);
 const m=(await db.query("INSERT INTO cx27.members(full_name,cpf_hmac,cpf_last4,phone,address,password_salt,password_hash,status,quota_count) VALUES('TESTE HOMOLOGACAO',$1,'0000','00000000000','ENDERECO SINTETICO',$2,$3,'active',3) RETURNING id",[h(),h().slice(0,32),h()+h()])).rows[0].id;
 await fin.syncContributions(db,m,3,'teste');
 let finance=await fin.getFinance(db,m);assert.equal(finance.obligations.length,22);assert.equal(finance.calendarTotals.expected,261000);assert.equal(finance.calendar[0].expected,21000);assert.equal(finance.calendar[0].due,'2027-01-15');
 const lines=[{category:'Mensalidade',competence:'2027-01',amountCents:15000},{category:'Juros de mensalidade',competence:'2027-01',amountCents:6000},{category:'Juros por atraso',competence:'2027-01',amountCents:2100}];
 const draft={paidOn:'2027-01-16',allocations:lines};await fin.validateNewReceipt(db,m,draft);
 const receipt=(await db.query("INSERT INTO cx27.receipts(member_id,paid_on,amount_cents,allocations,mime,filename,file_bytes,file_sha256) VALUES($1,'2027-01-16',23100,$2::jsonb,'application/pdf','synthetic.pdf',$3,$4) RETURNING id",[m,JSON.stringify(lines),Buffer.from('%PDF-TESTE'),h()])).rows[0].id;
 await assert.rejects(fin.validateNewReceipt(db,m,draft),/aguardando/);
 await fin.validateApproval(db,{member_id:m,paid_on:'2027-01-16',allocations:lines});
 const ref=h().toUpperCase();await db.query("UPDATE cx27.receipts SET status='approved',bank_reference=$2 WHERE id=$1",[receipt,ref]);
 for(const [i,line] of lines.entries())await db.query('INSERT INTO cx27.ledger(member_id,receipt_id,line_index,category,amount_cents,competence,approved_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[m,receipt,i,line.category,line.amountCents,line.competence,'teste']);
 await db.query("INSERT INTO cx27.bank_entries(entry_on,direction,amount_cents,bank_reference,actor) VALUES('2027-01-16','credit',23100,$1,'teste')",[ref]);
 const expense=h().toUpperCase();await db.query("INSERT INTO cx27.cash_entries(kind,entry_on,amount_cents,description,bank_reference,actor) VALUES('expense','2027-01-16',100,'TESTE',$1,'teste')",[expense]);
 await db.query("INSERT INTO cx27.bank_entries(entry_on,direction,amount_cents,bank_reference,actor) VALUES('2027-01-16','debit',100,$1,'teste')",[expense]);
 const after=await ops.operations(db);assert.equal(after.balance-before.balance,23000);assert.equal(after.result-before.result,8000);assert.equal(after.capital-before.capital,15000);assert.equal(after.reconciliation.find(x=>x.bank_reference===ref).status,'Conciliado');assert.equal(after.reconciliation.find(x=>x.bank_reference===expense).status,'Conciliado');
 finance=await fin.getFinance(db,m);assert.equal(finance.calendar[0].status,'Pago');assert.equal(finance.calendar[0].balance,0);await fin.syncContributions(db,m,4,'teste');finance=await fin.getFinance(db,m);assert.equal(finance.calendar[0].quotas,3);assert.equal(finance.calendar[1].quotas,4);
 const request=(await db.query("INSERT INTO cx27.loan_requests(member_id,amount_cents,due_on,notes) VALUES($1,10000,'2027-02-15','TESTE') RETURNING id",[m])).rows[0].id;assert.ok((await ops.operations(db)).requests.some(r=>r.id===request&&r.status==='pending'));
 await db.query('SAVEPOINT duplicate_request');await assert.rejects(db.query("INSERT INTO cx27.loan_requests(member_id,amount_cents,due_on,notes) VALUES($1,20000,'2027-03-15','TESTE')",[m]),{code:'23505'});await db.query('ROLLBACK TO SAVEPOINT duplicate_request');
 }finally{if(db){try{await db.query('ROLLBACK');}finally{db.release();}}await pool.end();}
});

test('cadastro legado ativo sem cotas: primeira declaração gera 22 obrigações e não permite segunda alteração',{skip:!process.env.CAIXINHA27_DATABASE_URL},async()=>{
 const {Pool}=require('pg'),{randomBytes}=require('node:crypto'),fin=require('../caixinha-2027/finance');
 const pool=new Pool({connectionString:process.env.CAIXINHA27_DATABASE_URL,connectionTimeoutMillis:15000});let db;
 try{db=await pool.connect();await db.query('BEGIN');const h=()=>randomBytes(32).toString('hex');
 const id=(await db.query("INSERT INTO cx27.members(full_name,cpf_hmac,cpf_last4,phone,address,password_salt,password_hash,status) VALUES('TESTE LEGADO SEM COTAS',$1,'0000','00000000000','ENDERECO SINTETICO',$2,$3,'active') RETURNING id",[h(),h().slice(0,32),h()+h()])).rows[0].id;
 const before=await fin.getFinance(db,id);assert.equal(before.obligations.length,0);
 await assert.rejects(fin.initializeMemberQuotas(db,id,0),/1 a 100/);
 await fin.initializeMemberQuotas(db,id,2);
 const after=await fin.getFinance(db,id);assert.equal(after.obligations.length,22);assert.equal(after.calendar.length,11);assert.equal(after.calendar[0].expected,14000);assert.equal(after.calendar[4].expected,16000);assert.equal(after.calendar[8].expected,18000);assert.equal(after.calendarTotals.expected,174000);
 await assert.rejects(fin.initializeMemberQuotas(db,id,3),/já definidas/);
 await fin.syncContributions(db,id,2,'teste');assert.equal((await fin.getFinance(db,id)).obligations.length,22);
 await fin.validateNewReceipt(db,id,{paidOn:'2027-01-15',allocations:[{category:'Mensalidade',competence:'2027-01',amountCents:10000},{category:'Juros de mensalidade',competence:'2027-01',amountCents:4000}]});
 }finally{if(db){try{await db.query('ROLLBACK');}finally{db.release();}}await pool.end();}
});
test('regressão da interface: cadastro sem cotas mostra ação de correção e após carregar calendário habilita mensalidade',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const js=fs.readFileSync(path.join(__dirname,'../caixinha-2027/associado.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'../caixinha-2027/associado.html'),'utf8');
 for(const id of ['legacyQuotaPanel','legacyQuotaCount','saveLegacyQuota','completeMyQuotas','completeProfileQuotas','chooseMonthly','chooseInterest'])assert.ok(html.includes('id="'+id+'"'));
 const elements={};const $=id=>elements[id]??=( {value:'',hidden:true,disabled:false,textContent:'',addEventListener(){}} );
 $('contributionMonth').value='2027-01';$('paidOn').value='2027-01-15';
 const context=vm.createContext({$,allocations:()=>[],data:{member:{quotaCount:null},finance:{obligations:[],calendar:[]}},contributionCategories:['Mensalidade','Juros de mensalidade'],brl:n=>'R$ '+(n/100).toFixed(2),tab(){},confirm:()=>true});
 const extract=(start,end)=>js.slice(js.indexOf(start),js.indexOf(end));
 vm.runInContext(extract(' function contributionLines(){',' function quotaSetupVisible(){')+extract(' function quotaSetupVisible(){',' function openQuotaSetup(){') +extract(' function syncContributionChoices(){',' function previewContribution(){')+extract(' function previewContribution(){'," $('contributionMonth').onchange=previewContribution;"),context);
 vm.runInContext('previewContribution()',context);assert.equal($('legacyQuotaPanel').hidden,false);assert.equal($('chooseMonthly').disabled,true);assert.equal($('chooseInterest').disabled,true);assert.match($('contributionPreview').textContent,/Informe a quantidade/);
 context.data={member:{quotaCount:2},finance:{calendar:[],obligations:[{category:'Mensalidade',competence:'2027-01',amount_cents:10000,paid_cents:0},{category:'Juros de mensalidade',competence:'2027-01',amount_cents:4000,paid_cents:0}]}};
 vm.runInContext('previewContribution()',context);assert.equal($('legacyQuotaPanel').hidden,true);assert.equal($('chooseMonthly').disabled,false);assert.equal($('chooseInterest').disabled,false);assert.match($('monthlyChoiceValue').textContent,/100\.00/);assert.match($('interestChoiceValue').textContent,/40\.00/);assert.match($('contributionPreview').textContent,/140\.00/);
 $('paidOn').value='2027-01-16';vm.runInContext('previewContribution()',context);assert.match($('contributionPreview').textContent,/154\.00/);
});

test('seleção individual de mensalidade e juros e quitação conjunta em atraso',()=>{const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');const js=fs.readFileSync(path.join(__dirname,'../caixinha-2027/associado.js'),'utf8');const ctx=vm.createContext({contributionCategories:['Mensalidade','Juros de mensalidade']});vm.runInContext(js.slice(js.indexOf(' function selectedContributionRows('),js.indexOf(' function previewContribution(){')),ctx);const rows=[{category:'Mensalidade',amountCents:10000},{category:'Juros de mensalidade',amountCents:4000},{category:'Juros por atraso',amountCents:1400}];const choose=(selected,late)=>Array.from(ctx.selectedContributionRows(rows,selected,late),x=>x.amountCents);assert.deepEqual(choose(['Mensalidade'],false),[10000]);assert.deepEqual(choose(['Juros de mensalidade'],false),[4000]);assert.deepEqual(choose(['Mensalidade','Juros de mensalidade'],false),[10000,4000]);assert.deepEqual(choose(['Mensalidade'],true),[10000,4000,1400]);assert.deepEqual(choose([],true),[]);});

test('cliques simulados nas caixas atualizam o resumo sem duplicar competências',()=>{const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');const js=fs.readFileSync(path.join(__dirname,'../caixinha-2027/associado.js'),'utf8');const elements={},$=id=>elements[id]??={value:'',checked:false,disabled:false};let allocated=[];const make=(r)=>({querySelector:s=>({value:s==='.cat'?r.category:s==='.month'?r.competence:String(r.amountCents)}),remove(){allocated=allocated.filter(x=>x!==this);}});const categories=['Mensalidade','Juros de mensalidade'];$('contributionMonth').value='2027-01';$('paidOn').value='2027-01-15';const rows=[{category:categories[0],competence:'2027-01',amountCents:10000,configured:true},{category:categories[1],competence:'2027-01',amountCents:4000,configured:true}];const ctx=vm.createContext({$,contributionCategories:categories,allocations:()=>allocated,data:{finance:{calendar:[]}},contributionLines:()=>rows,groupFor:cat=>cat,allocRow:(g,r)=>allocated.push(make(r)),cents:Number,moneyInput:String,previewContribution(){},paymentSummary(){},tell(){}});const pick=(s,e)=>js.slice(js.indexOf(s),js.indexOf(e,js.indexOf(s)));vm.runInContext(pick(' function syncContributionChoices(){',' function previewContribution(){')+pick(' function updateContributionChoices(){','\n previewContribution();'),ctx);$('chooseMonthly').checked=true;$('chooseMonthly').onchange();assert.equal($('amount').value,'10000');$('chooseInterest').checked=true;$('chooseInterest').onchange();assert.equal($('amount').value,'14000');assert.equal(allocated.length,2);$('chooseMonthly').checked=false;$('chooseMonthly').onchange();assert.equal($('amount').value,'4000');assert.equal(allocated.length,1);$('chooseInterest').checked=false;$('chooseInterest').onchange();assert.equal($('amount').value,'');assert.equal(allocated.length,0);});
