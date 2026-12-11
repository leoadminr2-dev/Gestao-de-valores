'use strict';
// Central do Associado 2027: isolada do aplicativo e dos registros de 2026.
const { Pool } = require('pg');
const { randomBytes, createHash, createHmac, scryptSync, timingSafeEqual } = require('node:crypto');
const {vapid,validatedSubscription,send,createPush}=require('./push');
const fin=require('./finance');
const ops=require('./operations');
const MAX_BYTES = 1024 * 1024;
const CATEGORIES = new Set(['Mensalidade','Juros de mensalidade','Juros por atraso','Rifa','Evento','Pagamento de empréstimo','Juros de empréstimo','Outros']);
const ID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const DATE_RE = /^2027-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH_RE = /^2027-(0[1-9]|1[0-2])$/;
const sha = x => createHash('sha256').update(x).digest('hex');
let pool;
const attempts = new Map();

function fail(message, status=400) { return Object.assign(new Error(message), { status }); }
function database() {
  const url = process.env.CAIXINHA27_DATABASE_URL;
  if (url) {
    let name;
    try { name = decodeURIComponent(new URL(url).pathname.slice(1)); } catch { throw fail('Conexão 2027 inválida.',503); }
    if (name !== 'caixinha_2027') throw fail('Conexão 2027 precisa usar o banco exclusivo.',503);
  }
  const pepper = process.env.ASSOCIATE27_PEPPER;
  if (!url || !pepper || pepper.length<32) throw fail('A Central 2027 ainda não foi configurada no servidor.',503);
  if (!pool) pool = new Pool({connectionString:url,max:3,connectionTimeoutMillis:7000,idleTimeoutMillis:15000});
  return pool;
}
function cpfDigits(input) {
  const x=String(input||'').replace(/\D/g,'');
  if (!/^\d{11}$/.test(x) || /^(\d)\1{10}$/.test(x)) return '';
  const dv=(n)=>{let s=0;for(let i=0;i<n;i++)s+=Number(x[i])*(n+1-i);let r=11-s%11;return r>9?0:r;};
  return Number(x[9])===dv(9)&&Number(x[10])===dv(10)?x:'';
}
function pixDetails(b) {
  const type=String(b.pixType||''), raw=String(b.pixKey||'').trim();
  if(!raw||raw.length>77)throw fail('Informe uma chave Pix válida.');
  let key=raw;
  if(type==='CPF'){key=cpfDigits(raw);}
  else if(type==='CNPJ'){key=raw.replace(/[.\-\/\s]/g,'').toUpperCase();if(!/^[A-Z0-9]{12}\d{2}$/.test(key))key='';}
  else if(type==='Telefone'){key=raw.replace(/[\s().-]/g,'');if(/^\d{11}$/.test(key))key='+55'+key;if(!/^\+55\d{11}$/.test(key))key='';}
  else if(type==='E-mail'){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key))key='';}
  else if(type==='Aleatória'){key=key.toLowerCase();if(!ID_RE.test(key))key='';}
  else key='';
  if(!key)throw fail('A chave Pix não corresponde ao tipo selecionado.');
  return {type,key};
}
function quotaCount(value){
  if((typeof value!=='number'&&typeof value!=='string')||!/^\d{1,3}$/.test(String(value).trim()))throw fail('Informe a quantidade de cotas (1 a 100).');
  const n=Number(value);if(!Number.isInteger(n)||n<1||n>100)throw fail('Informe a quantidade de cotas (1 a 100).');
  return n;
}
function profileDetails(b){
  const name=String(b.fullName||'').trim().replace(/\s+/g,' '),phone=String(b.phone||'').replace(/\D/g,''),address=String(b.address||'').trim().replace(/\s+/g,' '),reference=String(b.reference||'').trim().replace(/\s+/g,' ');
  if(name.length<5||name.length>120||name.split(' ').length<2)throw fail('Informe o nome completo.');
  if(!/^\d{10,11}$/.test(phone))throw fail('Informe telefone com DDD.');
  if(address.length<12||address.length>240)throw fail('Informe endereço completo, com número e cidade.');
  if(!reference||reference.length>240)throw fail('Informe o ponto de referência ou Sem referência.');
  const pix=pixDetails(b);
  return {name,phone,address,reference,pix};
}
async function saveProfile(db,id,details,actor,activeOnly=false){
  const before=await fin.memberLock(db,id);
  if(activeOnly&&before.status!=='active')throw fail('Cadastro não está ativo.',403);
  const {name,phone,address,reference,pix}=details;
  await db.query('UPDATE cx27.members SET full_name=$2,phone=$3,address=$4,address_reference=$5,pix_type=$6,pix_key=$7 WHERE id=$1',[id,name,phone,address,reference,pix.type,pix.key]);
  await fin.audit(db,'member',id,'profile-updated',actor);
}
function cpfHmac(cpf) { return createHmac('sha256',process.env.ASSOCIATE27_PEPPER).update(cpf).digest('hex'); }
function passHash(password, salt) { return scryptSync(password+process.env.ASSOCIATE27_PEPPER,Buffer.from(salt,'hex'),64).toString('hex'); }
function safeEqual(a,b) {
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
  return timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
function validInvite(token,expected,expiry,now=Date.now()) {
  return typeof token==='string' && /^[a-f0-9]{64}$/.test(token) && typeof expected==='string' && /^[a-f0-9]{64}$/.test(expected) && Number.isFinite(Date.parse(expiry)) && now<Date.parse(expiry) && safeEqual(sha(token),expected);
}
function rate(req,key,limit=15) {
  const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'local').split(',')[0].slice(0,80);
  const id=key+':'+ip, now=Date.now(), item=attempts.get(id)||{since:now,n:0};
  if(now-item.since>60000){item.since=now;item.n=0;}
  item.n++;attempts.set(id,item);if(attempts.size>4000)attempts.clear();
  if(item.n>limit)throw fail('Muitas tentativas. Aguarde um minuto.',429);
}
function fileOk(data,type) {
  if(type==='image/jpeg')return data.length>=3&&data[0]===255&&data[1]===216&&data[2]===255;
  if(type==='image/png')return data.length>=8&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(type==='application/pdf')return data.subarray(0,5).toString('ascii')==='%PDF-';
  return false;
}
function validDate(s) {
  if(!DATE_RE.test(s))return false;
  const d=new Date(s+'T12:00:00Z');
  return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
function parseReceipt(b, requireFile = true, today = fin.today()) {
  if(!b||typeof b!=='object')throw fail('Comprovante inválido.');
  const paidOn=String(b.paidOn||''), cents=Number(b.amountCents);
  if(!validDate(paidOn)||paidOn>today) throw fail('Informe a data válida do pagamento de 2027.');
  if(!Number.isSafeInteger(cents)||cents<1||cents>20000000)throw fail('Valor inválido.');
  if(!Array.isArray(b.allocations)||!b.allocations.length||b.allocations.length>20)throw fail('Informe de 1 a 20 finalidades.');
  let sum=0;
  const allocations=b.allocations.map(a=>{
    if(!a||typeof a!=='object')throw fail('Finalidade inválida.');
    const category=String(a.category||''), part=Number(a.amountCents), competence=String(a.competence||''), eventName=String(a.eventName||'').trim();
    if(!CATEGORIES.has(category)||!Number.isSafeInteger(part)||part<1)throw fail('Finalidade ou valor incorreto.');
    if(['Mensalidade','Juros de mensalidade','Juros por atraso','Pagamento de empréstimo','Juros de empréstimo'].includes(category)&&!MONTH_RE.test(competence))throw fail('Informe o mês de competência de 2027.');
    if((category==='Evento'&&!eventName)||(['Rifa','Evento'].includes(category)&&eventName.length>90))throw fail('Informe o nome do evento.');
    const loanId=fin.LOAN_CATEGORIES.includes(category)&&a.loanId?String(a.loanId):null;
    if(loanId&&!ID_RE.test(loanId))throw fail('Empréstimo inválido.');
    sum+=part;
    return {loanId,category,amountCents:part,competence:MONTH_RE.test(competence)?competence:null,eventName:['Rifa','Evento'].includes(category)&&eventName?eventName:null};
  });
  if(sum!==cents)throw fail('A soma das finalidades deve corresponder exatamente ao depósito.');
  if(!requireFile) return {paidOn,cents,allocations,notes:String(b.notes||'').trim().slice(0,800)};
  const mime=String(b.fileType||''), base64=String(b.fileBase64||'');
  if(base64.length>Math.ceil(MAX_BYTES*4/3)+10||!base64||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))throw fail('Arquivo inválido ou maior que 1 MB.',413);
  const bytes=Buffer.from(base64,'base64');
  if(bytes.length<50||bytes.length>MAX_BYTES||!fileOk(bytes,mime))throw fail('Use JPG, PNG ou PDF verdadeiro com até 1 MB.');
  return {paidOn,cents,allocations,mime,bytes,fileHash:sha(bytes),fileName:String(b.fileName||'comprovante').replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,80),notes:String(b.notes||'').trim().slice(0,800)};
}
function cookie(req) {
  const m=String(req.headers.cookie||'').match(/(?:^|;\s*)cx27=([A-Za-z0-9_-]{40,120})(?:;|$)/);
  return m?.[1]||'';
}
function setCookie(res,token,days) {
  res.setHeader('Set-Cookie','cx27='+token+'; Path=/api/2027; Max-Age='+Math.floor(days*86400)+'; HttpOnly; Secure; SameSite=Strict');
}
async function member(req,res,respond) {
  const key=cookie(req);
  if(!key){respond(res,401,{error:'Entre no seu cadastro para continuar.'});return null;}
  const q=await database().query(
    "SELECT m.id,m.full_name,m.cpf_last4,m.phone,m.address,m.address_reference,m.quota_count,m.pix_type,m.pix_key,m.status,s.expires_at FROM cx27.sessions s JOIN cx27.members m ON m.id=s.member_id WHERE s.token_hash=$1 AND s.expires_at>now() LIMIT 1",
    [sha(key)]);
  if(!q.rowCount||q.rows[0].status!=='active'){respond(res,401,{error:'Sessão inválida ou cadastro aguardando aprovação.'});return null;}
  return q.rows[0];
}
function createCaixinha27Api({getAccess,bodyJson,respond,headers}) {
  const push=createPush(database);
  if(process.env.NODE_ENV!=='test'&&process.env.CAIXINHA27_DATABASE_URL)push.kick(2000);
  async function admin(req,res) {
    const a=await getAccess(req);
    if(a.status!==200){respond(res,a.status,{error:'Apenas os responsáveis autenticados podem acessar a administração.'});return null;}
    return a;
  }
  async function handle(req,res,url) {
    try { await route(req,res,url); }
    catch(e) {
      if(e.code==='23505'){respond(res,409,{error:'Este cadastro, comprovante ou número já existe. Atualize e confira.'});return;}
      if(e.status){respond(res,e.status,{error:e.message});return;}
      console.error('Caixinha2027:',e.code||e.name||'erro');
      respond(res,503,{error:'Não foi possível concluir a operação. Nenhuma confirmação foi emitida.'});
    }
  }
  async function route(req,res,url) {
    const p=url.pathname;
    if(p==='/api/2027/ready'&&req.method==='GET'){
      try{const q=await database().query("SELECT current_database() AS db, count(*)::int AS tables FROM information_schema.tables WHERE table_schema='cx27' AND table_name IN ('members','sessions','receipts','ledger','events','event_numbers','member_simulations','admin_push_devices','admin_push_queue','monthly_obligations','loans','loan_interest_due','audit_log','password_resets','associate_roster','cash_entries','bank_entries','loan_requests','member_push_devices','member_push_sent')"); if(q.rows[0].db!=='caixinha_2027'||q.rows[0].tables!==20)throw fail('Banco 2027 incompleto.',503);respond(res,200,{ready:true,registrationOpen:process.env.CAIXINHA27_REGISTRATION_OPEN==='true'});}
      catch{respond(res,503,{ready:false});}
      return;
    }
    if(p==='/api/2027/register'&&req.method==='POST'){
      rate(req,'register',5);const b=await bodyJson(req);
      const invited=validInvite(b.invite,process.env.CAIXINHA27_FIRST_INVITE_HASH,process.env.CAIXINHA27_FIRST_INVITE_EXPIRY);
      if(!invited&&process.env.CAIXINHA27_REGISTRATION_OPEN!=='true')throw fail('Cadastros ainda não foram liberados ou convite inválido.',403);
      const {name,phone,address,reference,pix}=profileDetails(b),quotas=quotaCount(b.quotaCount),cpf=cpfDigits(b.cpf),pwd=String(b.password||'');
      if(!cpf)throw fail('CPF inválido.');
      if(pwd.length<10||pwd.length>128)throw fail('Crie uma senha de 10 a 128 caracteres.');
      const salt=randomBytes(16).toString('hex');
      const values=[name,cpfHmac(cpf),cpf.slice(-4),phone,address,salt,passHash(pwd,salt),pix.type,pix.key,reference,quotas];
      if(invited){
        const client=await database().connect();
        try{
          await client.query('BEGIN');
          await client.query('LOCK TABLE cx27.members IN SHARE ROW EXCLUSIVE MODE');
          const check=await client.query('SELECT EXISTS(SELECT 1 FROM cx27.members) AS used');
          if(check.rows[0].used)throw fail('Convite inicial já utilizado. Entre com seu CPF.',409);
          const created=await client.query("INSERT INTO cx27.members (full_name,cpf_hmac,cpf_last4,phone,address,password_salt,password_hash,pix_type,pix_key,address_reference,quota_count,status,approved_at,approved_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',now(),'convite-inicial') RETURNING id",values);
          await fin.syncContributions(client,created.rows[0].id,quotas,'convite-inicial');
          await client.query('COMMIT');
        }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
        respond(res,201,{success:true,active:true,message:'Cadastro ativado. Entre com seu CPF e senha.'});return;
      }
      await database().query('INSERT INTO cx27.members (full_name,cpf_hmac,cpf_last4,phone,address,password_salt,password_hash,pix_type,pix_key,address_reference,quota_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',values);
      respond(res,201,{success:true,message:'Cadastro recebido. O acesso será liberado após a conferência dos responsáveis.'});return;
    }
    if(p==='/api/2027/password/reset'&&req.method==='POST'){
      rate(req,'password-reset',5);
      const b=await bodyJson(req),token=String(b.token||''),pwd=String(b.password||'');
      if(!/^[a-f0-9]{64}$/.test(token)||pwd.length<10||pwd.length>128)throw fail('Convite inválido ou senha fora do padrão.');
      await fin.transaction(database(),async db=>{
        const q=await db.query("SELECT member_id FROM cx27.password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()",[sha(token)]);
        if(!q.rowCount)throw fail('Convite expirado ou já utilizado.',403);
        const m=await fin.memberLock(db,q.rows[0].member_id);if(m.status!=='active')throw fail('Cadastro não está ativo.',403);
        const claimed=await db.query('UPDATE cx27.password_resets SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() RETURNING member_id',[sha(token)]);
        if(!claimed.rowCount)throw fail('Convite expirado ou já utilizado.',403);
        const salt=randomBytes(16).toString('hex');await db.query('UPDATE cx27.members SET password_salt=$2,password_hash=$3 WHERE id=$1',[m.id,salt,passHash(pwd,salt)]);
        await db.query('UPDATE cx27.password_resets SET used_at=now() WHERE member_id=$1 AND used_at IS NULL',[m.id]);
        await db.query('DELETE FROM cx27.sessions WHERE member_id=$1',[m.id]);
        await fin.audit(db,'member',m.id,'password-reset','associated-member');
      });
      setCookie(res,'',0);respond(res,200,{success:true});return;
    }
    if(p==='/api/2027/login'&&req.method==='POST'){
      rate(req,'login',12);const b=await bodyJson(req),cpf=cpfDigits(b.cpf),pwd=String(b.password||'');
      if(!cpf||pwd.length>128){respond(res,401,{error:'CPF ou senha inválidos.'});return;}
      const q=await database().query('SELECT id,status,password_salt,password_hash FROM cx27.members WHERE cpf_hmac=$1 LIMIT 1',[cpfHmac(cpf)]);
      const record=q.rows[0];
      if(!record||!safeEqual(passHash(pwd,record.password_salt),record.password_hash)){respond(res,401,{error:'CPF ou senha inválidos.'});return;}
      if(record.status!=='active'){respond(res,403,{error:record.status==='pending'?'Cadastro aguardando aprovação.':'Acesso suspenso. Contate os responsáveis.'});return;}
      const token=randomBytes(32).toString('base64url');
      await database().query("INSERT INTO cx27.sessions (token_hash,member_id,expires_at) VALUES ($1,$2,now()+interval '14 days')",[sha(token),record.id]);
      setCookie(res,token,14);respond(res,200,{success:true});return;
    }
    if(p==='/api/2027/logout'&&req.method==='POST'){
      const k=cookie(req);if(k)await database().query('DELETE FROM cx27.sessions WHERE token_hash=$1',[sha(k)]);
      setCookie(res,'',0);respond(res,200,{success:true});return;
    }
    if(p.startsWith('/api/2027/admin/')){
      rate(req,'admin',80);
      const a=await admin(req,res);if(!a)return;
      const email=String(a.email||'').trim().toLowerCase();
      if(p==='/api/2027/admin/push'&&req.method==='GET'){
        const admins=String(process.env.ALLOWED_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
        const q=await database().query('SELECT count(*) FILTER(WHERE admin_email=$1)::int AS devices,count(DISTINCT admin_email)::int AS covered FROM cx27.admin_push_devices WHERE admin_email=ANY($2::text[])',[email,admins]);
        respond(res,200,{publicKey:vapid().publicKey,devices:q.rows[0].devices,covered:q.rows[0].covered,required:admins.length});return;
      }
      if(p==='/api/2027/admin/push/subscribe'&&req.method==='POST'){
        const b=await bodyJson(req),s=validatedSubscription(b.subscription),db=database();
        const q=await db.query("INSERT INTO cx27.admin_push_devices(admin_email,endpoint,subscription) SELECT $1,$2,$3::jsonb WHERE (SELECT count(*) FROM cx27.admin_push_devices WHERE admin_email=$1)<8 OR EXISTS(SELECT 1 FROM cx27.admin_push_devices WHERE endpoint=$2 AND admin_email=$1) ON CONFLICT(endpoint) DO UPDATE SET subscription=EXCLUDED.subscription,updated_at=now() WHERE cx27.admin_push_devices.admin_email=EXCLUDED.admin_email RETURNING id",[email,s.endpoint,JSON.stringify(s)]);
        if(!q.rowCount)throw fail('Limite de aparelhos ou inscrição vinculada ao outro responsável. Desative a inscrição anterior.',409);
        push.kick();respond(res,200,{success:true});return;
      }
      if(p==='/api/2027/admin/push/test'&&req.method==='POST'){
        const b=await bodyJson(req),s=validatedSubscription(b.subscription);
        const q=await database().query('SELECT subscription FROM cx27.admin_push_devices WHERE admin_email=$1 AND endpoint=$2',[email,s.endpoint]);
        if(!q.rowCount)throw fail('Ative as notificações deste aparelho primeiro.',409);
        try{await send(q.rows[0].subscription,'test','cx27-test');}
        catch(e){if([404,410].includes(e.statusCode))await database().query('DELETE FROM cx27.admin_push_devices WHERE admin_email=$1 AND endpoint=$2',[email,s.endpoint]);throw fail('O provedor não aceitou o teste. Reative as notificações e tente novamente.',503);}
        respond(res,200,{success:true});return;
      }
      if(p==='/api/2027/admin/push/unsubscribe'&&req.method==='POST'){
        const b=await bodyJson(req),s=validatedSubscription(b.subscription);
        await database().query('DELETE FROM cx27.admin_push_devices WHERE admin_email=$1 AND endpoint=$2',[email,s.endpoint]);
        respond(res,200,{success:true});return;
      }
      if(p==='/api/2027/admin/summary'&&req.method==='GET'){
        const q=await database().query("SELECT (SELECT count(*)::int FROM cx27.members WHERE status='active') AS active,(SELECT count(*)::int FROM cx27.receipts WHERE status='pending') AS pending,(SELECT coalesce(sum(amount_cents),0)::text FROM cx27.ledger) AS received");const row=q.rows[0];respond(res,200,{activeMembers:row.active,pendingCount:row.pending,receivedCents:row.received});return;
      }
      if(p==='/api/2027/admin/operations'&&req.method==='GET'){respond(res,200,await ops.operations(database()));return;}
      if(p==='/api/2027/admin/cash'&&req.method==='POST'){respond(res,201,await ops.addCash(database(),await bodyJson(req),email));return;}
      if(p==='/api/2027/admin/bank-import'&&req.method==='POST'){respond(res,200,await ops.importBank(database(),await bodyJson(req),email));return;}
      if(p==='/api/2027/admin/loan-request'&&req.method==='POST'){respond(res,200,await ops.reviewRequest(database(),await bodyJson(req),email));return;}
      if(p==='/api/2027/admin/finance'&&req.method==='GET'){respond(res,200,await fin.dashboard(database()));return;}
      if(p==='/api/2027/admin/obligations'&&req.method==='POST'){respond(res,200,await fin.setObligations(database(),await bodyJson(req),email));return;}
      if(p==='/api/2027/admin/loan'&&req.method==='POST'){respond(res,201,await fin.issueLoan(database(),await bodyJson(req),email));return;}
      if(p==='/api/2027/admin/loan-interest'&&req.method==='POST'){respond(res,200,await fin.setLoanInterest(database(),await bodyJson(req),email));return;}
      if(p==='/api/2027/admin/password-reset'&&req.method==='POST'){
        const b=await bodyJson(req);if(!ID_RE.test(String(b.memberId||''))||b.identityConfirmed!==true)throw fail('Confirme a identidade presencialmente ou por contato conhecido.');
        const token=randomBytes(32).toString('hex');
        await fin.transaction(database(),async db=>{
          const m=await fin.memberLock(db,b.memberId);if(m.status!=='active')throw fail('Cadastro não está ativo.',409);
          await db.query('UPDATE cx27.password_resets SET used_at=now() WHERE member_id=$1 AND used_at IS NULL',[m.id]);
          await db.query("INSERT INTO cx27.password_resets(token_hash,member_id,expires_at,created_by) VALUES($1,$2,now()+interval '30 minutes',$3)",[sha(token),m.id,email]);
          await fin.audit(db,'member',m.id,'password-reset-issued',email);
        });
        respond(res,200,{url:'https://gestao-de-valores-particular.onrender.com/caixinha-2027#redefinir='+token,expiresMinutes:30});return;
      }
      if(p==='/api/2027/admin/audit'&&req.method==='GET'){
        const q=await database().query('SELECT entity,entity_id,action,actor,details,created_at FROM cx27.audit_log ORDER BY id DESC LIMIT 200');respond(res,200,{entries:q.rows});return;
      }
      if(p==='/api/2027/admin/roster'&&req.method==='GET'){
        const q=await database().query('SELECT id,full_name,quota_count,member_id FROM cx27.associate_roster ORDER BY full_name');respond(res,200,{entries:q.rows});return;
      }
      if(p==='/api/2027/admin/dashboard'&&req.method==='GET'){
        push.kick();
        const db=database(),[members,receipts,events,numbers,pending]=await Promise.all([
          db.query('SELECT id,full_name,cpf_last4,phone,address,address_reference,quota_count,pix_type,pix_key,status,created_at,approved_at FROM cx27.members ORDER BY created_at DESC LIMIT 500'),
          db.query('SELECT r.id,r.member_id,m.full_name,r.paid_on,r.amount_cents,r.allocations,r.status,r.notes,r.review_notes,r.submitted_at,r.reviewed_by,r.bank_reference FROM cx27.receipts r JOIN cx27.members m ON m.id=r.member_id ORDER BY (r.status=\'pending\') DESC,r.submitted_at DESC LIMIT 600'),
          db.query('SELECT * FROM cx27.events ORDER BY created_at DESC LIMIT 80'),
          db.query('SELECT n.event_id,n.number,n.member_id,m.full_name FROM cx27.event_numbers n JOIN cx27.members m ON m.id=n.member_id ORDER BY n.event_id,n.number LIMIT 10000'),
          db.query("SELECT count(*)::int AS total FROM cx27.receipts WHERE status='pending'")
        ]);
        respond(res,200,{members:members.rows,receipts:receipts.rows,events:events.rows,numbers:numbers.rows,pendingCount:pending.rows[0].total,adminEmail:email});return;
      }
      if(p==='/api/2027/admin/member/quotas'&&req.method==='POST'){
        const b=await bodyJson(req);if(!ID_RE.test(String(b.memberId||'')))throw fail('Associado inválido.');
        const quotas=quotaCount(b.quotaCount);
        await fin.transaction(database(),async db=>{
          const member=await fin.memberLock(db,b.memberId);if(member.status!=='active')throw fail('Aprove o cadastro antes de confirmar as cotas.',409);
          const old=(await db.query('SELECT quota_count FROM cx27.members WHERE id=$1',[b.memberId])).rows[0].quota_count;
          await db.query('UPDATE cx27.members SET quota_count=$2 WHERE id=$1',[b.memberId,quotas]);
          if(old!==quotas)await fin.audit(db,'member',b.memberId,'quota-updated',email,{before:old,after:quotas});
          await fin.syncContributions(db,b.memberId,quotas,email);
        });
        respond(res,200,{success:true});return;
      }
      if(p==='/api/2027/admin/member/profile'&&req.method==='POST'){
        const b=await bodyJson(req);if(!ID_RE.test(String(b.memberId||'')))throw fail('Associado inválido.');
        const details=profileDetails(b),quotas=quotaCount(b.quotaCount);
        await fin.transaction(database(),async db=>{
          await saveProfile(db,b.memberId,details,email);
          const old=(await db.query('SELECT quota_count FROM cx27.members WHERE id=$1',[b.memberId])).rows[0].quota_count;
          await db.query('UPDATE cx27.members SET quota_count=$2 WHERE id=$1',[b.memberId,quotas]);
          if(old!==quotas)await fin.audit(db,'member',b.memberId,'quota-updated',email,{before:old,after:quotas});
          const status=(await db.query('SELECT status FROM cx27.members WHERE id=$1',[b.memberId])).rows[0].status;
          if(status==='active')await fin.syncContributions(db,b.memberId,quotas,email);
        });
        respond(res,200,{success:true});return;
      }
      if(p==='/api/2027/admin/member'&&req.method==='POST'){
        const b=await bodyJson(req);
        if(!ID_RE.test(String(b.memberId||''))||!['active','blocked'].includes(b.status))throw fail('Dados inválidos.');
        await fin.transaction(database(),async db=>{
          const before=await fin.memberLock(db,b.memberId);
          if(b.status==='active'){
            const old=(await db.query('SELECT quota_count FROM cx27.members WHERE id=$1',[b.memberId])).rows[0].quota_count;
            const quotas=quotaCount(b.quotaCount??old);
            if(old!==quotas){await db.query('UPDATE cx27.members SET quota_count=$2 WHERE id=$1',[b.memberId,quotas]);await fin.audit(db,'member',b.memberId,'quota-updated',email,{before:old,after:quotas});}
            await fin.syncContributions(db,b.memberId,quotas,email);
          }
          await db.query("UPDATE cx27.members SET status=$2,approved_at=CASE WHEN $2='active' THEN now() ELSE approved_at END,approved_by=$3 WHERE id=$1",[b.memberId,b.status,a.email]);
          if(b.status==='blocked')await db.query('DELETE FROM cx27.sessions WHERE member_id=$1',[b.memberId]);
          await fin.audit(db,'member',b.memberId,'status',email,{before:before.status,after:b.status});
        });respond(res,200,{success:true});return;
      }
      if(p==='/api/2027/admin/review'&&req.method==='POST'){
        const b=await bodyJson(req),id=String(b.receiptId||''),decision=String(b.decision||''),notes=String(b.notes||'').trim();
        if(!ID_RE.test(id)||!['approved','rejected'].includes(decision)||notes.length<8||notes.length>500)throw fail('Informe decisão e justificativa com 8 a 500 caracteres.');
        const client=await database().connect();
        try {
          await client.query('BEGIN');
          await ops.lock(client);
          const q=await client.query('SELECT id,member_id,allocations,status,paid_on::text,amount_cents,file_sha256 FROM cx27.receipts WHERE id=$1 FOR UPDATE',[id]);
          if(!q.rowCount||q.rows[0].status!=='pending')throw fail('Comprovante inexistente ou já conferido.',409);
          const r=q.rows[0];
          const bankRef=decision==='approved'?fin.bankReference(b.bankReference):null;
          if(decision==='approved'){
            const duplicate=await client.query("SELECT 1 FROM cx27.cash_entries WHERE bank_reference=$1 UNION ALL SELECT 1 FROM cx27.loans WHERE bank_reference=$1",[bankRef]);if(duplicate.rowCount)throw fail('Identificador bancário já contabilizado.',409);
            await fin.validateApproval(client,r);
            for(const [i,line] of r.allocations.entries()) await client.query('INSERT INTO cx27.ledger (member_id,receipt_id,line_index,category,amount_cents,competence,event_name,approved_by,loan_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
              [r.member_id,r.id,i,line.category,line.amountCents,line.competence,line.eventName,a.email,line.loanId||null]);
          }
          await client.query('UPDATE cx27.receipts SET status=$2,review_notes=$3,reviewed_at=now(),reviewed_by=$4,bank_reference=$5 WHERE id=$1',[id,decision,notes,a.email,bankRef]);
          await fin.audit(client,'receipt',id,decision,email,{notes,amountCents:r.amount_cents,allocations:r.allocations,bankReference:bankRef});
          await client.query('COMMIT');
          respond(res,200,{success:true,status:decision,recorded:decision==='approved'});
        } catch(e){await client.query('ROLLBACK');throw e;}
        finally{client.release();}
        return;
      }
      if(p==='/api/2027/admin/receipt-file'&&req.method==='GET'){
        const id=String(url.searchParams.get('id')||'');
        if(!ID_RE.test(id))throw fail('Identificador inválido.');
        const q=await database().query('SELECT mime,file_bytes FROM cx27.receipts WHERE id=$1',[id]);
        if(!q.rowCount){respond(res,404,{error:'Arquivo não encontrado.'});return;}
        headers(res,q.rows[0].mime);res.setHeader('Content-Disposition','attachment; filename="comprovante-2027-'+id+(q.rows[0].mime==='application/pdf'?'.pdf':q.rows[0].mime==='image/png'?'.png':'.jpg')+'"');
        res.writeHead(200);res.end(q.rows[0].file_bytes);return;
      }
      if(p==='/api/2027/admin/event'&&req.method==='POST'){
        const b=await bodyJson(req),title=String(b.title||'').trim(),description=String(b.description||'').trim(),date=String(b.eventDate||'');
        const total=Number(b.totalNumbers);
        if(title.length<5||title.length>120||description.length>500||!Number.isInteger(total)||total<1||total>500||date&&!validDate(date))throw fail('Informe evento, data e quantidade de números válidos (1 a 500).');
        const q=await database().query('INSERT INTO cx27.events (title,description,event_date,total_numbers) VALUES($1,$2,$3,$4) RETURNING id',[title,description,date||null,total]);
        respond(res,201,{success:true,id:q.rows[0].id});return;
      }
      if(p==='/api/2027/admin/event-status'&&req.method==='POST'){
        const b=await bodyJson(req);
        if(!ID_RE.test(String(b.eventId||''))||!['open','closed'].includes(b.status))throw fail('Evento inválido.');
        const q=await database().query('UPDATE cx27.events SET status=$2 WHERE id=$1 RETURNING id',[b.eventId,b.status]);
        respond(res,q.rowCount?200:404,{success:q.rowCount>0});return;
      }
      respond(res,404,{error:'Rota administrativa desconhecida.'});return;
    }
    const m=await member(req,res,respond);if(!m)return;
    if(p==='/api/2027/me/loan-requests'&&req.method==='GET'){const q=await database().query('SELECT id,amount_cents,due_on::text,notes,status,review_notes,created_at FROM cx27.loan_requests WHERE member_id=$1 ORDER BY created_at DESC',[m.id]);respond(res,200,{requests:q.rows});return;}
    if(p==='/api/2027/me/loan-requests'&&req.method==='POST'){rate(req,'loan-request',5);respond(res,201,await ops.requestLoan(database(),m.id,await bodyJson(req)));return;}
    if(p==='/api/2027/me/reminders'&&req.method==='GET'){respond(res,200,{publicKey:vapid().publicKey});return;}
    if(p==='/api/2027/me/reminders'&&req.method==='POST'){const b=await bodyJson(req),s=validatedSubscription(b.subscription);const q=await database().query('INSERT INTO cx27.member_push_devices(member_id,endpoint,subscription) VALUES($1,$2,$3::jsonb) ON CONFLICT(endpoint) DO UPDATE SET subscription=EXCLUDED.subscription WHERE cx27.member_push_devices.member_id=EXCLUDED.member_id RETURNING id',[m.id,s.endpoint,JSON.stringify(s)]);if(!q.rowCount)throw fail('Dispositivo já associado a outra conta.',409);push.kick();respond(res,200,{success:true});return;}
    if(p==='/api/2027/me/reminders/disable'&&req.method==='POST'){const b=await bodyJson(req),s=validatedSubscription(b.subscription);await database().query('DELETE FROM cx27.member_push_devices WHERE member_id=$1 AND endpoint=$2',[m.id,s.endpoint]);respond(res,200,{success:true});return;}
    if(p==='/api/2027/me/initial-quotas'&&req.method==='POST'){
      rate(req,'initial-quotas',5);const b=await bodyJson(req),q=quotaCount(b.quotaCount);
      if(b.confirmed!==true)throw fail('Confirme a quantidade de cotas.');
      respond(res,200,await fin.transaction(database(),db=>fin.initializeMemberQuotas(db,m.id,q)));return;
    }
    if(p==='/api/2027/me/profile'&&req.method==='POST'){
      rate(req,'update-profile',5);const details=profileDetails(await bodyJson(req));
      await fin.transaction(database(),db=>saveProfile(db,m.id,details,m.id,true));
      respond(res,200,{success:true});return;
    }
    if(p==='/api/2027/me/pix'&&req.method==='POST'){
      rate(req,'update-pix',5);const pix=pixDetails(await bodyJson(req));
      await fin.transaction(database(),async db=>{
        await db.query('UPDATE cx27.members SET pix_type=$2,pix_key=$3 WHERE id=$1',[m.id,pix.type,pix.key]);
        await fin.audit(db,'member',m.id,'pix-updated',m.id);
      });
      respond(res,200,{success:true});return;
    }
    if(p==='/api/2027/me'&&req.method==='GET'){
      const db=database();
      // Repair missing obligations for approved accounts with a known quota count.
      m.quota_count=await fin.ensureMemberCalendar(db,m.id);
      const [receipts,ledger,approved,events,numbers,occupied,simulation,categoryTotals,finance]=await Promise.all([
        db.query('SELECT id,amount_cents,paid_on,allocations,notes,status,review_notes,submitted_at FROM cx27.receipts WHERE member_id=$1 ORDER BY submitted_at DESC LIMIT 100',[m.id]),
        db.query('SELECT category,amount_cents,competence,event_name,created_at FROM cx27.ledger WHERE member_id=$1 ORDER BY created_at DESC LIMIT 300',[m.id]),
        db.query('SELECT coalesce(sum(amount_cents),0)::bigint AS total FROM cx27.ledger WHERE member_id=$1',[m.id]),
        db.query('SELECT id,title,description,event_date,total_numbers,status FROM cx27.events ORDER BY created_at DESC LIMIT 50'),
        db.query('SELECT event_id,number FROM cx27.event_numbers WHERE member_id=$1 ORDER BY number',[m.id]),
        db.query('SELECT event_id,number FROM cx27.event_numbers'),
        db.query('SELECT scenario FROM cx27.member_simulations WHERE member_id=$1',[m.id]),
        db.query("SELECT a->>'category' AS category,r.status,coalesce(sum((a->>'amountCents')::bigint),0)::text AS total FROM cx27.receipts r CROSS JOIN LATERAL jsonb_array_elements(r.allocations) a WHERE r.member_id=$1 GROUP BY a->>'category',r.status",[m.id]),fin.getFinance(db,m.id)
      ]);
      respond(res,200,{member:{name:m.full_name,cpfLast4:m.cpf_last4,phone:m.phone,address:m.address,reference:m.address_reference,quotaCount:m.quota_count,pixType:m.pix_type,pixKey:m.pix_key},receipts:receipts.rows,ledger:ledger.rows,approvedCents:approved.rows[0].total,events:events.rows,numbers:numbers.rows,occupied:occupied.rows,simulation:simulation.rows[0]?.scenario||null,categoryTotals:categoryTotals.rows,finance});return;
    }
    if(p==='/api/2027/receipt/correct'&&req.method==='POST'){
      rate(req,'receipt-correct',10);
      const b=await bodyJson(req), id=String(b.receiptId||'');
      if(!ID_RE.test(id))throw fail('Comprovante inválido.');
      const r=parseReceipt(b,false);
      for(const line of r.allocations){if(fin.LOAN_CATEGORIES.includes(line.category)&&!line.loanId)throw fail('Selecione o empréstimo correspondente.');if(line.loanId){const q=await database().query('SELECT id FROM cx27.loans WHERE id=$1 AND member_id=$2',[line.loanId,m.id]);if(!q.rowCount)throw fail('Empréstimo inválido.');}}
      await fin.transaction(database(),async db=>{
        const before=(await db.query("SELECT id,paid_on,amount_cents,allocations,notes,review_notes,reviewed_by,reviewed_at FROM cx27.receipts WHERE id=$1 AND member_id=$2 AND status='rejected' FOR UPDATE",[id,m.id])).rows[0];
        if(!before)throw fail('Somente comprovantes rejeitados podem ser corrigidos pelo titular.',409);
        await fin.validateNewReceipt(db,m.id,r,id);
        await db.query("UPDATE cx27.receipts SET paid_on=$3,amount_cents=$4,allocations=$5::jsonb,notes=$6,status='pending',review_notes=NULL,reviewed_by=NULL,reviewed_at=NULL WHERE id=$1 AND member_id=$2",[id,m.id,r.paidOn,r.cents,JSON.stringify(r.allocations),r.notes]);
        await fin.audit(db,'receipt',id,'resubmit',m.id,{before,after:{paidOn:r.paidOn,amountCents:r.cents,allocations:r.allocations,notes:r.notes}});
      });
      push.kick();respond(res,200,{success:true,status:'pending',message:'Correção recebida. O comprovante original foi mantido para nova conferência.'});return;
    }
    if(p==='/api/2027/receipt'&&req.method==='POST'){
      rate(req,'receipt',10);const r=parseReceipt(await bodyJson(req));
      const db=database();
      for(const line of r.allocations){if(fin.LOAN_CATEGORIES.includes(line.category)&&!line.loanId)throw fail('Selecione o empréstimo correspondente.');if(line.loanId){const q=await db.query('SELECT id FROM cx27.loans WHERE id=$1 AND member_id=$2',[line.loanId,m.id]);if(!q.rowCount)throw fail('Empréstimo inválido.');}}
      const count=await db.query("SELECT count(*)::integer AS total FROM cx27.receipts WHERE member_id=$1 AND submitted_at>now()-interval '30 days'",[m.id]);
      if(Number(count.rows[0].total)>=40)throw fail('Limite de envios atingido neste mês. Contate os responsáveis.',429);
      const size=await db.query("SELECT pg_total_relation_size('cx27.receipts')::bigint AS bytes");
      if(Number(size.rows[0].bytes)>180*1024*1024)throw fail('Limite seguro de armazenamento atingido.',507);
      const q=await fin.transaction(db,async tx=>{
        await fin.validateNewReceipt(tx,m.id,r);
        return tx.query('INSERT INTO cx27.receipts (member_id,paid_on,amount_cents,allocations,notes,mime,filename,file_bytes,file_sha256) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9) RETURNING id,status',[m.id,r.paidOn,r.cents,JSON.stringify(r.allocations),r.notes,r.mime,r.fileName,r.bytes,r.fileHash]);
      });
      push.kick();respond(res,201,{success:true,id:q.rows[0].id,status:'pending',message:'Comprovante recebido para conferência. O saldo oficial ainda não mudou.'});return;
    }
    if(p==='/api/2027/numbers'&&req.method==='POST'){
      rate(req,'numbers',12);const b=await bodyJson(req);
      const id=String(b.eventId||''), nums=b.numbers;
      if(!ID_RE.test(id)||!Array.isArray(nums)||!nums.length||nums.length>500||!nums.every(x=>Number.isInteger(x)&&x>=1&&x<=500)||new Set(nums).size!==nums.length)throw fail('Selecione números válidos, sem repetição.');
      const client=await database().connect();
      try{
        await client.query('BEGIN');
        const ev=await client.query('SELECT id,total_numbers,status,event_date::text AS event_date FROM cx27.events WHERE id=$1 FOR UPDATE',[id]);
        if(!ev.rowCount||ev.rows[0].status!=='open'||ev.rows[0].event_date&&String(ev.rows[0].event_date).slice(0,10)<new Date().toISOString().slice(0,10))throw fail('Evento não disponível.',409);
        if(nums.some(n=>n>ev.rows[0].total_numbers))throw fail('Número fora da faixa deste evento.');
        for(const n of nums)await client.query('INSERT INTO cx27.event_numbers (event_id,number,member_id) VALUES($1,$2,$3)',[id,n,m.id]);
        await client.query('COMMIT');respond(res,201,{success:true,numbers:nums,message:'Números registrados para este associado.'});
      }catch(e){await client.query('ROLLBACK');if(e.code==='23505')throw fail('Um dos números acabou de ser escolhido. Atualize a lista.',409);throw e;}
      finally{client.release();}
      return;
    }
    respond(res,404,{error:'Rota não encontrada.'});
  }
  return {handle};
}
module.exports={quotaCount,profileDetails,pixDetails,createCaixinha27Api,cpfDigits,parseReceipt,fileOk,validDate,validInvite,MAX_BYTES};
