// Auditoria e submissão de modelos, sem disparar mensagens.
// Executar em ambiente privado com credenciais da conta autorizada.
import {readFile} from 'node:fs/promises';
const cfg=JSON.parse(await readFile(new URL('./modelos-2027.json',import.meta.url),'utf8'));
const env=process.env;
const submit=process.argv.includes('--submit');
const key=env.ILE_YCLOUD_API_KEY;
const waba=env.ILE_YCLOUD_WABA_ID;
const sender=env.ILE_YCLOUD_SENDER_NUMBER;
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
async function request(path,method='GET',body){
 const r=await fetch('https://api.ycloud.com/v2/whatsapp/'+path,{method,headers:{'X-API-Key':key,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
 if(r.status===404&&method==='GET'&&path.startsWith('templates/'))return null;
 if(!r.ok)throw Error('PROVIDER_HTTP_'+r.status);
 return r.json();
}
async function main(){
 const count=checkDrafts();
 if(process.argv.includes('--validate')){console.log(JSON.stringify({drafts:count,mode:'offline_validation'}));return}
 if(!key||!waba||!/^\+\d{10,15}$/.test(sender||''))throw Error('MISSING_PRIVATE_CONFIG');
 const base='phoneNumbers/'+encodeURIComponent(waba)+'/'+encodeURIComponent(sender);
 const phone=await request(base);
 const profile=await request(base+'/profile');
 if(!phone||!profile||phone.wabaId!==waba||phone.phoneNumber!==sender)throw Error('SENDER_ACCOUNT_MISMATCH');
 const compatible=phone.codeVerificationStatus==='VERIFIED'&&['APPROVED','AVAILABLE_WITHOUT_REVIEW'].includes(profile.nameStatus)&&env.ILE_SENDER_PROFILE_CONFIRMED==='true'&&!!env.ILE_EXPECTED_VERIFIED_NAME&&profile.verifiedName===env.ILE_EXPECTED_VERIFIED_NAME;
 console.log(JSON.stringify({senderLocated:true,codeVerification:phone.codeVerificationStatus,quality:phone.qualityRating,profileStatus:profile.nameStatus,identityConfirmed:compatible,mode:submit?'submit_templates_only':'audit'}));
 if(submit&&(!compatible||env.ILE_TEMPLATE_SUBMISSION_ENABLED!=='true'||approved.size===0))throw Error('SUBMISSION_NOT_AUTHORIZED');
 for(const item of cfg.templates){
  const s=item.submission;
  const existing=await request('templates/'+encodeURIComponent(waba)+'/'+encodeURIComponent(s.name)+'/'+encodeURIComponent(s.language));
  if(existing){const b=existing.components?.find(c=>c.type==='BODY'),h=existing.components?.find(c=>c.type==='HEADER');const contentMatches=existing.name===s.name&&existing.language===s.language&&b?.text===s.components[1].text&&h?.format==='IMAGE'&&!existing.components?.some(c=>c.type==='BUTTONS'||c.type==='FOOTER');console.log(JSON.stringify({name:s.name,status:existing.status,contentMatches}));if(submit&&!contentMatches)process.exitCode=1;continue}
  if(!submit||!approved.has(item.informativoId)){console.log(JSON.stringify({name:s.name,status:'NOT_SUBMITTED'}));continue}
  const created=await request('templates','POST',{...s,wabaId:waba});
  console.log(JSON.stringify({name:s.name,status:created.status||'SUBMITTED'}));
 }
}
main().catch(e=>{console.error('ILE_TEMPLATES',/^[A-Z0-9_]+$/.test(e.message)?e.message:'REQUEST_FAILED');process.exitCode=1});
