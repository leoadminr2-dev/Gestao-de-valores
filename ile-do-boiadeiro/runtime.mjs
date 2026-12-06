import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifySender,sendOwnerTest,findTemplate,createTemplate,sendTemplate} from './meta-romeu.mjs';

const table='romeu_ile_activation';

// One-time administrator-authorized welcome, restricted to the five existing CMS member IDs.
const welcomeId='ile-welcome-20261203';
const welcomeName='ile_boas_vindas_2026_v1';
const welcomeText="🌿 *AXÉ EM DIA — ILÊ DO BOIADEIRO*\n\nSejam todos muito bem-vindos!\n\nCriei essa conexão para facilitar nossa comunicação, fortalecer nossa união e manter todos informados sobre as atividades e obrigações do nosso Ilê.\n\nPor aqui, vocês receberão individualmente lembretes das obrigações, informativos sobre seus significados, checklists de preparação, orientações espirituais e avisos importantes.\n\nA proposta é usar a tecnologia a favor da nossa organização, respeitando nossas tradições, fundamentos e as orientações da nossa zeladora.\n\n📲 *Salve este número na sua agenda como Axé em Dia — Ilê do Boiadeiro*, para identificar e acompanhar nossos avisos.\n\nEm caso de dúvidas sobre os rituais, procure nossa mãe e zeladora. Para deixar de receber os avisos, responda SAIR ILE.\n\nCom carinho,\nLeonardo Moreira\n\n🤍 *Fé, amor e esperança.*\nAxé a todos!";
const welcomeMembers=new Set(['4945188b-e68c-4bc4-b2a7-ac1758bc0087','a5614e20-457c-4382-a5ba-df4455b717d0','7f85cbab-bf03-4374-85e9-be6a450494aa','2919f05e-97fe-44ff-90e1-1aca0458c78a','216f41c1-a073-4e35-973b-7abf72deb854']);
async function welcomeWix(path,body){
  if(!process.env.ILE_WIX_API_KEY)throw Error('WIX_KEY_MISSING');
  const r=await fetch('https://www.wixapis.com/data/v2/'+path,{method:'POST',headers:{Authorization:process.env.ILE_WIX_API_KEY,'wix-site-id':'7b167eea-7367-4a49-9c3b-390d84a2a1f6','Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('WIX_HTTP_'+r.status);
  return r.json();
}
async function welcomeRows(collection){
  const rows=[];
  for(let offset=0;offset<10000;offset+=100){
    const r=await welcomeWix('items/query',{dataCollectionId:collection,query:{paging:{limit:100,offset}},consistentRead:true});
    if(!Array.isArray(r.dataItems))throw Error('INVALID_WIX_QUERY');
    rows.push(...r.dataItems);
    if(r.dataItems.length<100)return rows;
  }
  throw Error('WIX_LIMIT');
}
function welcomePhone(row){
  let n=String(row.data.telefone||'').replace(/\D/g,'');
  if(n.length===11)n='55'+n;
  return /^55[1-9]\d9\d{8}$/.test(n)?n:null;
}
function welcomeEligible(row,all){
  const d=row.data,p=welcomePhone(row);
  return welcomeMembers.has(row.id)&&p&&all.filter(x=>welcomePhone(x)===p).length===1&&d.ativo===true&&d.consentimento===true&&!d.cancelamento&&!!d.dataConsentimento&&!!String(d.registroConsentimento||'').trim();
}
async function submitWelcome(){
  const token=process.env.ILE_META_ACCESS_TOKEN||process.env.META_ACCESS_TOKEN;
  if(!token)throw Error('META_ACCESS_TOKEN_MISSING');
  const r=await fetch('https://graph.facebook.com/v25.0/1289107583412877/message_templates',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({name:welcomeName,language:'pt_BR',category:'MARKETING',components:[{type:'BODY',text:welcomeText}]}),signal:AbortSignal.timeout(30000),redirect:'error'});
  if(!r.ok){const b=await r.json().catch(()=>({}));throw Error('META_HTTP_'+r.status+'_CODE_'+(Number(b.error?.code)||0));}
  const result=await r.json();if(!result.id)throw Error('TEMPLATE_ID_MISSING');return result;
}
async function welcomeUpdate(id,data){
 const r=await welcomeWix('bulk/items/update',{dataCollectionId:'IleEntregas',dataItems:[{id,data}],returnEntity:false});
 if(r.bulkActionMetadata?.totalSuccesses!==1)throw Error('WELCOME_AUDIT_UPDATE_FAILED');
}
async function runWelcome(pool,job){
  if(process.env.OUTBOUND_ENABLED!=='true')throw Error('OUTBOUND_DISABLED');
  let t=await findTemplate(welcomeName);
  if(!t){
    await submitWelcome();
    await pool.query("UPDATE "+table+" SET state='awaiting_approval',detail='WELCOME_SUBMITTED',updated_at=now() WHERE id=$1 AND state='processing'",[job.id]);
    return;
  }
  if(t.components?.length!==1||t.components[0].type!=='BODY'||t.components[0].text!==welcomeText)throw Error('WELCOME_TEMPLATE_MISMATCH');
  if(t.status!=='APPROVED'){
    const status=/^[A-Z_]+$/.test(t.status||'')?t.status:'UNKNOWN';
    const next=['PENDING','IN_APPEAL','PENDING_DELETION'].includes(status)?'awaiting_approval':'needs_review';
    await pool.query("UPDATE "+table+" SET state=$2,detail=$3,updated_at=now() WHERE id=$1 AND state='processing'",[job.id,next,'WELCOME_'+status]);
    return;
  }
  let accepted=0,review=0,skipped=0;
  for(const memberId of welcomeMembers){
    const all=await welcomeRows('IleMembros');
    const row=all.find(x=>x.id===memberId);
    if(!row||!welcomeEligible(row,all)){skipped++;continue;}
    const id='ile-welcome-'+memberId;
    const existing=(await welcomeRows('IleEntregas')).find(x=>x.id===id);
    if(existing){if(existing.data.situacao==='ACEITO_PROVEDOR')accepted++;else review++;continue;}
    const data={title:id,membroId:memberId,informativoId:welcomeId,situacao:'RESERVADO'};
    try{await welcomeWix('items',{dataCollectionId:'IleEntregas',dataItem:{id,data}});}catch{review++;continue;}
    let sent;
    try{sent=await sendTemplate(welcomePhone(row),{name:welcomeName,language:{code:'pt_BR'}});}
    catch{await welcomeUpdate(id,{...data,situacao:'REVISAR_ENVIO',erro:'PROVIDER_RESULT_UNKNOWN'});review++;continue;}
    await welcomeUpdate(id,{...data,situacao:'ACEITO_PROVEDOR',idProvedor:sent.id,dataEnvio:{$date:new Date().toISOString()}});accepted++;
  }
  await pool.query("UPDATE "+table+" SET state=$2,detail=$3,updated_at=now() WHERE id=$1 AND state='processing'",[job.id,review||skipped?'needs_review':'completed',JSON.stringify({accepted,review,skipped})]);
}


// Inbound greetings use the official customer-service window, never a private assistant session.
const recoveryId='ile-welcome-retry-tatiana-20261203';
const recoveryMember='4945188b-e68c-4bc4-b2a7-ac1758bc0087';
const directWelcome=welcomeText.replaceAll('AXÉ EM DIA','O CHAMADO').replaceAll('Axé em Dia','O Chamado')+'\n\nConheça a plataforma e baixe o toque oficial: https://headless-vbscehehakh-leoadminr2-140a.wix-site-host.com/#toque-chamado';
export function isIleGreeting(text){
  const s=String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[!?.,:]/g,' ').trim().replace(/\s+/g,' ');
  return /^(oi|ola|bom dia|boa tarde|boa noite)( (o chamado|ax[e] em dia|romeu|tudo bem))?$/.test(s)||/^(o chamado|ax[e] em dia)$/.test(s);
}
async function deliverWelcomeText(row,contextId){
  const id='ile-welcome-'+row.id;
  const prior=(await welcomeRows('IleEntregas')).find(x=>x.id===id);
  if(prior)return ['ACEITO_PROVEDOR','ENTREGUE','LIDO'].includes(prior.data.situacao)?'already_sent':'needs_review';
  const token=process.env.ILE_META_ACCESS_TOKEN||process.env.META_ACCESS_TOKEN;
  if(process.env.OUTBOUND_ENABLED!=='true'||!token)throw Error('OUTBOUND_DISABLED');
  await verifySender();
  const data={title:id,membroId:row.id,informativoId:welcomeId,situacao:'RESERVADO'};
  try{await welcomeWix('items',{dataCollectionId:'IleEntregas',dataItem:{id,data}});}catch{return 'needs_review';}
  let result;
  try{
    const body={messaging_product:'whatsapp',to:welcomePhone(row),type:'text',text:{body:directWelcome,preview_url:false}};
    if(contextId)body.context={message_id:contextId};
    const r=await fetch('https://graph.facebook.com/v25.0/1472253825969581/messages',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
    result=await r.json();
    if(!r.ok||!result.messages?.[0]?.id){
      await welcomeUpdate(id,{...data,situacao:'REVISAR_ENVIO',erro:'META_HTTP_'+r.status+'_CODE_'+(Number(result.error?.code)||0)});
      return 'needs_review';
    }
  }catch{await welcomeUpdate(id,{...data,situacao:'REVISAR_ENVIO',erro:'PROVIDER_RESULT_UNKNOWN'});return 'needs_review';}
  await welcomeUpdate(id,{...data,situacao:'ACEITO_PROVEDOR',idProvedor:result.messages[0].id,dataEnvio:{$date:new Date().toISOString()}});
  return 'sent';
}

export function ileRuntime(pool) {
  // O Chamado was retired by its owner. Leave the shared Romeu paths intact.
  return retiredIleRuntime();
}

function retiredIleRuntime() {
  return { start() {}, async receipt() {}, async greet() { return false; } };
}

// Historical implementation retained for an explicit rollback only.
function archivedIleRuntime(pool) {
  let busy=false, lastSlot='';
  async function receipt(s){
    const key=s.biz_opaque_callback_data;
    if(!s.id)return;
    if(!['sent','delivered','read','failed'].includes(s.status))return;
    await pool.query(`UPDATE ${table} SET state=$1, provider_id=$2, detail=$3, updated_at=now()
      WHERE kind='owner_test' AND (provider_id=$2 OR (id=$4 AND state='processing')) AND
      (state IN ('processing','accepted') OR (state='sent' AND $1 IN ('delivered','read','failed')) OR (state='delivered' AND $1='read'))`,
      [s.status,s.id,s.status==='failed'?'META_'+Number(s.errors?.[0]?.code||0):'',key||'']);
  }
  async function runJob(job){
    await verifySender();
    if(job.id===welcomeId)return runWelcome(pool,job);
    if(job.id===recoveryId){
      const all=await welcomeRows('IleMembros');
      const row=all.find(x=>x.id===recoveryMember);
      const result=row&&welcomeEligible(row,all)?await deliverWelcomeText(row):'not_eligible';
      await pool.query("UPDATE "+table+" SET state=$2,detail=$3,updated_at=now() WHERE id=$1 AND state='processing'",[job.id,['sent','already_sent'].includes(result)?'completed':'needs_review','WELCOME_'+result.toUpperCase()]);
      return;
    }
    if (job.kind === 'owner_test' && ['ile-validated-text-2961', 'ile-validated-audio-2961'].includes(job.id)) {
      if (process.env.OUTBOUND_ENABLED !== 'true') throw Error('OUTBOUND_DISABLED');
      const members = await welcomeRows('IleMembros');
      const member = members.find(row => row.id === recoveryMember);
      if (!member || !welcomeEligible(member, members) || welcomePhone(member).replace(/^\+/, '') !== '5521982342961') throw Error('RECIPIENT_MISMATCH');
      const media = job.id === 'ile-validated-audio-2961'
        ? {type: 'audio', audio: {link: 'https://music.wixstatic.com/mp3/df7a2f_e95b1c7465ac4c8197ef2d72b6407933.mp3'}}
        : {type: 'text', text: {body: 'Boa noite, Tatiana! Que a paz acompanhe sua família e que a esperança se renove a cada manhã. Este é o teste de O Chamado, do Ilê do Boiadeiro. Axé!'}};
      const response = await fetch('https://graph.facebook.com/v25.0/1472253825969581/messages', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: {Authorization: 'Bearer ' + (process.env.ILE_META_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN), 'Content-Type': 'application/json'},
        body: JSON.stringify({messaging_product: 'whatsapp', to: welcomePhone(member), biz_opaque_callback_data: job.id, ...media})
      });
      const result = await response.json();
      if (!response.ok) throw Error('META_CODE_' + Number(result.error?.code || 0));
      if (!result.messages?.[0]?.id) throw Error('MESSAGE_ID_MISSING');
      await pool.query(`UPDATE ${table} SET state='accepted', provider_id=$2, updated_at=now() WHERE id=$1 AND state='processing'`, [job.id, result.messages[0].id]);
      return;
    }
    if(job.kind==='owner_test'){
      if(process.env.OUTBOUND_ENABLED!=='true')throw Error('OUTBOUND_DISABLED');
      const id=await sendOwnerTest(job.id);
      await pool.query(`UPDATE ${table} SET state='accepted',provider_id=$2,updated_at=now() WHERE id=$1 AND state='processing'`,[job.id,id]);
      return;
    }
    const {templates}=JSON.parse(await readFile(new URL('./modelos-2027.json',import.meta.url),'utf8'));
    let completed=0;
    for(const {submission:t} of templates){
      const existing=await findTemplate(t.name);
      if(existing){
        const body=c=>c.components?.find(x=>x.type==='BODY')?.text;
        if(existing.category!==t.category||body(existing)!==body(t)||existing.components?.length!==2||!existing.components.some(x=>x.type==='HEADER'&&x.format==='IMAGE'))throw Error('TEMPLATE_MISMATCH_'+t.name);
      }else{
        const created=await createTemplate(t);
        if(!created.id)throw Error('TEMPLATE_ID_MISSING');
      }
      completed++;
      await pool.query(`UPDATE ${table} SET detail=$2,updated_at=now() WHERE id=$1`,[job.id,String(completed)]);
    }
    await pool.query(`UPDATE ${table} SET state='completed',updated_at=now() WHERE id=$1`,[job.id]);
  }
  async function tick(){
    if(busy)return;
    busy=true;
    try {
      const q=await pool.query(`UPDATE ${table} SET state='processing',updated_at=now() WHERE id=(
        SELECT id FROM ${table} WHERE (state='queued' OR (id='ile-welcome-retry-tatiana-20261203' AND state='awaiting_approval') OR (id='ile-welcome-20261203' AND state='awaiting_approval' AND updated_at<now()-interval '15 minutes')) AND expires_at>now() ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1
      ) RETURNING id,kind`);
      if(q.rowCount){
        const job=q.rows[0];
        try{await runJob(job);}
        catch(error){
          const reason=/^[A-Za-z_0-9]+$/.test(error.message)?error.message:'RESULT_UNKNOWN';
          await pool.query(`UPDATE ${table} SET state='needs_review',detail=concat_ws(' ',nullif(detail,''),$2),updated_at=now() WHERE id=$1 AND state='processing'`,[job.id,reason]);
        }
      }
      const slot=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).format(new Date());
      if(process.env.ILE_SEND_ENABLED==='true'&&process.env.ILE_WIX_API_KEY&&slot.endsWith('08')&&slot!==lastSlot){
        lastSlot=slot;
        const child=spawn(process.execPath,[fileURLToPath(new URL('./worker.mjs',import.meta.url)),'--send'],{stdio:'inherit'});
        child.on('error',()=>console.warn('ILE scheduler unavailable'));
      }
    }finally{busy=false;}
  }
  function start(){
    if(process.env.ILE_WIX_API_KEY){
      const worker=fileURLToPath(new URL("./worker.mjs",import.meta.url));
      const probe=spawn(process.execPath,[worker],{stdio:"inherit"});
      probe.on("error",()=>console.warn("ILE dry-run unavailable"));
    }
    const run=()=>tick().catch(()=>console.warn('ILE activation queue unavailable'));
    run();const timer=setInterval(run,30000);timer.unref();
  }
  async function greet(from,message){
    if(!isIleGreeting(message?.text?.body)||!message.id||!/^55[1-9]\d9\d{8}$/.test(from))return false;
    const time=Number(message.timestamp);
    if(!Number.isFinite(time)||time*1000<Date.now()-23*3600000||time*1000>Date.now()+300000)return false;
    const all=await welcomeRows('IleMembros');
    const row=all.find(x=>welcomePhone(x)===from);
    if(!row||!welcomeEligible(row,all))return false;
    const result=await deliverWelcomeText(row,message.id);
    console.info('ILE greeting '+result);
    return true;
  }
  return {start,receipt,greet};
}
