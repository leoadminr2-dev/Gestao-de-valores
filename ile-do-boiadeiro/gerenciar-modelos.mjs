// Auditoria e submissão de modelos, sem disparar mensagens.
// Executar em ambiente privado com credenciais da conta autorizada.
import {readFile} from 'node:fs/promises';
import {verifySender,findTemplate,createTemplate} from './meta-romeu.mjs';
const cfg=JSON.parse(await readFile(new URL('./modelos-2027.json',import.meta.url),'utf8'));
const env=process.env;
const submit=process.argv.includes('--submit');
const approved=new Set((env.ILE_LEADERSHIP_APPROVED_IDS||'').split(',').map(s=>s.trim()).filter(Boolean));
function checkDrafts(){
 if(cfg.templates.length!==30)throw Error('DRAFT_COUNT');
 const names=new Set();
 for(const {submission:s} of cfg.templates){
  if(!/^ile_[a-z0-9_]+$/.test(s.name)||names.has(s.name)||s.language!=='pt_BR'||s.components.length!==2||s.components[0].format!=='IMAGE'||!/^https:\/\/static\.wixstatic\.com\/media\//.test(s.components[0].example.header_url[0])||s.components[1].text.length>1024)throw Error('INVALID_DRAFT');
  names.add(s.name);
 }
 return names.size;
}
async function main(){
 const count=checkDrafts();
 if(process.argv.includes('--validate')){console.log(JSON.stringify({drafts:count,mode:'offline_validation'}));return}
 const phone=await verifySender();
 const compatible=env.ILE_SENDER_PROFILE_CONFIRMED==='true'&&!!env.ILE_EXPECTED_VERIFIED_NAME&&phone.verified_name===env.ILE_EXPECTED_VERIFIED_NAME;
 console.log(JSON.stringify({senderLocated:true,identityConfirmed:compatible,mode:submit?'submit_templates_only':'audit'}));
 if(submit&&(!compatible||env.ILE_TEMPLATE_SUBMISSION_ENABLED!=='true'||approved.size===0))throw Error('SUBMISSION_NOT_AUTHORIZED');
 for(const item of cfg.templates){
  const s=item.submission;
  const existing=await findTemplate(s.name);
  if(existing){const b=existing.components?.find(c=>c.type==='BODY'),h=existing.components?.find(c=>c.type==='HEADER');const contentMatches=existing.name===s.name&&existing.language===s.language&&b?.text===s.components[1].text&&h?.format==='IMAGE'&&!existing.components?.some(c=>c.type==='BUTTONS'||c.type==='FOOTER');console.log(JSON.stringify({name:s.name,status:existing.status,contentMatches}));if(submit&&!contentMatches)process.exitCode=1;continue}
  if(!submit||!approved.has(item.informativoId)){console.log(JSON.stringify({name:s.name,status:'NOT_SUBMITTED'}));continue}
  const created=await createTemplate(s);
  console.log(JSON.stringify({name:s.name,status:created.status||'SUBMITTED'}));
 }
}
main().catch(e=>{console.error('ILE_TEMPLATES',/^[A-Z0-9_]+$/.test(e.message)?e.message:'REQUEST_FAILED');process.exitCode=1});
