import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifySender,sendOwnerTest,findTemplate,createTemplate} from './meta-romeu.mjs';

const table='romeu_ile_activation';
export function ileRuntime(pool) {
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
        SELECT id FROM ${table} WHERE state='queued' AND expires_at>now() ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1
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
  return {start,receipt};
}
