'use strict';
const webpush=require('web-push');
const {createHmac,createECDH}=require('node:crypto');
const TITLE='Caixinha 2027';
const BODY='Há comprovantes aguardando conferência. Toque para abrir a administração.';
function allowedAdmins(){return String(process.env.ALLOWED_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);}
function vapid(){
 const pepper=process.env.ASSOCIATE27_PEPPER;
 if(!pepper||pepper.length<32)throw Object.assign(new Error('Notificações não configuradas.'),{status:503});
 const ec=createECDH('prime256v1');let privateKey;
 for(let i=0;i<10;i++){try{privateKey=createHmac('sha256',pepper).update('cx27:webpush:v1:'+i).digest();ec.setPrivateKey(privateKey);break;}catch(e){if(i===9)throw e;}}
 return {subject:'https://gestao-de-valores-particular.onrender.com',publicKey:ec.getPublicKey().toString('base64url'),privateKey:privateKey.toString('base64url')};
}
function validatedSubscription(s){
 if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2048)throw Object.assign(new Error('Inscrição inválida.'),{status:400});
 let url;try{url=new URL(s.endpoint);}catch{}
 const host=url?.hostname||'';
 if(!url||url.protocol!=='https:'||url.port||url.username||url.password||url.hash||!(host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host==='android.googleapis.com'||host==='notify.windows.com'||host.endsWith('.notify.windows.com'))||!url.pathname||url.pathname==='/')throw Object.assign(new Error('Provedor de notificações não suportado.'),{status:400});
 const p=s.keys?.p256dh,a=s.keys?.auth;
 if(typeof p!=='string'||typeof a!=='string'||!/^[A-Za-z0-9_-]{87}$/.test(p)||!/^[A-Za-z0-9_-]{22}$/.test(a)||Buffer.from(p,'base64url').length!==65||Buffer.from(p,'base64url')[0]!==4||Buffer.from(a,'base64url').length!==16)throw Object.assign(new Error('Chaves de inscrição inválidas.'),{status:400});
 return {endpoint:url.href,keys:{p256dh:p,auth:a}};
}
async function send(subscription,kind='receipt',tag='cx27-review'){
 const s=validatedSubscription(subscription);
 await webpush.sendNotification(s,JSON.stringify({title:TITLE,body:kind==='test'?'Notificações ativadas neste celular.':kind==='member'?'Consulte seu calendário de pagamentos.':BODY,tag,url:kind==='member'?'/caixinha-2027':'/gestao/2027#conferencia'}),{vapidDetails:vapid(),TTL:86400,urgency:'high',timeout:8000});
}
function createPush(db){
 let running=false,timer=null,rerun=false;
 function kick(delay=0){if(running&&delay===0){rerun=true;return;}if(timer)clearTimeout(timer);timer=setTimeout(()=>{timer=null;drain().catch(e=>{console.error('CX27 push worker:',e.code||e.name);kick(60000);});},delay);timer.unref?.();}
 async function drain(){
  if(running)return;running=true;
  try{
   const pool=db();
   // No personal or financial data in the push; cancel obsolete notifications.
   await pool.query("UPDATE cx27.admin_push_queue q SET state='cancelled' FROM cx27.receipts r WHERE q.receipt_id=r.id AND q.state='pending' AND (r.status<>'pending' OR q.created_at<now()-interval '24 hours')");
   // A new device receives outstanding receipts and pending reviews are reminded daily while the server runs.
   await pool.query("INSERT INTO cx27.admin_push_queue(receipt_id,device_id) SELECT r.id,d.id FROM cx27.receipts r CROSS JOIN cx27.admin_push_devices d WHERE r.status='pending' AND NOT EXISTS(SELECT 1 FROM cx27.admin_push_queue q WHERE q.receipt_id=r.id AND q.device_id=d.id AND (q.state='pending' OR q.created_at>now()-interval '24 hours')) LIMIT 100");
   const jobs=await pool.query("WITH claim AS (SELECT id FROM cx27.admin_push_queue WHERE state='pending' AND next_attempt<=now() ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED), leased AS (UPDATE cx27.admin_push_queue q SET next_attempt=now()+interval '2 minutes',attempts=attempts+1 FROM claim WHERE q.id=claim.id RETURNING q.*) SELECT l.*,d.subscription,d.admin_email FROM leased l JOIN cx27.admin_push_devices d ON d.id=l.device_id");
   await Promise.all(jobs.rows.map(async j=>{
    if(!allowedAdmins().includes(j.admin_email)){await pool.query("UPDATE cx27.admin_push_queue SET state='cancelled' WHERE id=$1",[j.id]);return;}
    try{await send(j.subscription,'receipt','cx27-review-'+j.receipt_id);await pool.query("UPDATE cx27.admin_push_queue SET state='sent' WHERE id=$1",[j.id]);}
    catch(e){
     if([404,410].includes(e.statusCode)){await pool.query('DELETE FROM cx27.admin_push_devices WHERE id=$1',[j.device_id]);return;}
     const permanent=[400,401,403,413].includes(e.statusCode)||j.attempts>=5;
     await pool.query("UPDATE cx27.admin_push_queue SET state=$2,next_attempt=now()+($3::int * interval '1 second') WHERE id=$1",[j.id,permanent?'failed':'pending',Math.min(900,30*Math.pow(2,j.attempts-1))]);
     console.error('CX27 push delivery:',e.statusCode||e.code||e.name);
    }
   }));
   // Lembrete genérico, uma entrega por dispositivo e dia; sem dados financeiros na tela bloqueada.
   const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   if(/^2027-(0[1-9]|1[01])-(10|14|15|16)$/.test(day)){
    const jobs=await pool.query("SELECT d.id,d.subscription FROM cx27.member_push_devices d JOIN cx27.members m ON m.id=d.member_id WHERE m.status='active' AND EXISTS(SELECT 1 FROM cx27.monthly_obligations o WHERE o.member_id=m.id AND o.competence=$1 AND o.amount_cents>COALESCE((SELECT sum(l.amount_cents) FROM cx27.ledger l WHERE l.member_id=o.member_id AND l.category=o.category AND l.competence=o.competence),0)) AND NOT EXISTS(SELECT 1 FROM cx27.receipts r CROSS JOIN LATERAL jsonb_array_elements(r.allocations) a WHERE r.member_id=m.id AND r.status='pending' AND a->>'competence'=$1 AND a->>'category' IN ('Mensalidade','Juros de mensalidade')) AND NOT EXISTS(SELECT 1 FROM cx27.member_push_sent s WHERE s.device_id=d.id AND s.reminder_on=$2) LIMIT 100",[day.slice(0,7),day]);
    for(const job of jobs.rows){const claim=await pool.query('INSERT INTO cx27.member_push_sent(device_id,reminder_on) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING device_id',[job.id,day]);if(!claim.rowCount)continue;try{await send(job.subscription,'member','cx27-member');}catch(e){if([404,410].includes(e.statusCode))await pool.query('DELETE FROM cx27.member_push_devices WHERE id=$1',[job.id]);else await pool.query('DELETE FROM cx27.member_push_sent WHERE device_id=$1 AND reminder_on=$2',[job.id,day]);}}
   }
   const next=await pool.query("SELECT extract(epoch FROM (min(next_attempt)-now()))::float8 AS seconds FROM cx27.admin_push_queue WHERE state='pending'");
   const seconds=next.rows[0]?.seconds;if(seconds!==null&&seconds!==undefined)kick(Math.max(1000,Math.min(900000,seconds*1000)));else kick(3600000);
  }finally{running=false;if(rerun){rerun=false;kick();}}
 }
 return {kick};
}
module.exports={vapid,validatedSubscription,send,createPush};
