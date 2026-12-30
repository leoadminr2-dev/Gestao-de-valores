import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const s=fs.readFileSync(new URL('../app.mjs',import.meta.url),'utf8');
const block=s.slice(s.indexOf('const nameWords='),s.indexOf('function plan(s,txt'));
const cov=s.slice(s.indexOf('function coverage9('),s.indexOf('function dayCoverage('));
const env={crypto,Date,structuredClone,console};
const prefix=`
const clean=v=>String(v??'').normalize('NFD').replace(/[\\u0300-\\u036f*_\\u2060-\\u206f]/g,'').trim().toUpperCase().replace(/[ \\t]+/g,' ');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const turns=['MANHA','TARDE','NOITE'];
const keyOf=(d,t)=>d+'-'+t;
const count=(map,c)=>Object.values(map).filter(v=>v===c).length;
const personName=v=>String(v).trim();
const placeholderName=v=>!String(v||'').trim()||String(v).trim()==='00';
const reportedHours=v=>String(v).trim();
const authority=()=>null;
`;
vm.createContext(env);
vm.runInContext(prefix+block+cov+`globalThis.api={guidePrompt,guideAnswer,guideFill,guidePriorProtected,reconciledIdentity,guideBatchItem,guideText,autoApply,autoMatch,coverage9,dayParity,carryImportedRoster,reconcileReferenceRoster};`,env);
const {api}=env;
function row(id,name,turn='MANHA',scale='12X36',parity='PAR'){return {id,name,turn,scale,parity,days:Array(31).fill('')}}
function state(rows){return {month:'2026-12',rows,done:{},guides:{},aliases:{},issues:{},autoReview:{},closed:{},audit:[]}}
function guide(s,tasks,{day=28,scope='MANHA',complete=false,turns=['MANHA']}={}){
 const group={day,scope,turns,complete,owner:false,actor:'actor'};
 const g={month:s.month,by:'Supervisão',from:'test-sender',stamp:1,resolved:0,groups:{[day+'|'+scope]:group},tasks, deferred:[]};
 s.guides.actor=g;return {g,group}
}
function task(id,name,kind='person',stage='status',code=null){return {key:'28|MANHA|'+kind+'|'+id+'|'+name+'|'+code,day:28,scope:'MANHA',kind,stage,id:kind==='identity'?undefined:id,name,code,candidates:kind==='identity'?[id]:undefined}}
test('status batch confirms selected rows only and permits partial reply',()=>{
 const s=state([row(1,'ANA SILVA'),row(2,'JOAO SOUSA'),row(3,'MARIA LIMA')]);
 const {g}=guide(s,[task(1,'ANA SILVA'),task(2,'JOAO SOUSA'),task(3,'MARIA LIMA')]);
 const msg=api.guidePrompt(s,g);assert.match(msg,/Resolver em bloco/);const token=g.batch.token;
 assert.match(api.guideAnswer(s,g,'BLOCO '+token+' 1=P 3=FO',2),/2 registro/);
 assert.equal(s.done['28-MANHA'].map[1],'P');assert.equal(s.done['28-MANHA'].map[3],'FO');assert.equal(s.done['28-MANHA'].map[2],undefined);assert.equal(g.tasks.length,1)
});
test('TODOS P is explicit and ordinary 1 only answers one',()=>{
 const s=state([row(1,'ANA SILVA'),row(2,'JOAO SOUSA')]);const {g}=guide(s,[task(1,'ANA SILVA'),task(2,'JOAO SOUSA')]);api.guidePrompt(s,g);
 api.guideAnswer(s,g,'1',2);assert.equal(s.done['28-MANHA'].map[1],'P');assert.equal(s.done['28-MANHA'].map[2],undefined);
 const q=state([row(1,'ANA SILVA'),row(2,'JOAO SOUSA')]);const {g:h}=guide(q,[task(1,'ANA SILVA'),task(2,'JOAO SOUSA')]);api.guidePrompt(q,h);api.guideAnswer(q,h,'BLOCO '+h.batch.token+' TODOS P',2);assert.equal(q.done['28-MANHA'].map[2],'P');
});
test('stale token cannot apply changes',()=>{
 const s=state([row(1,'ANA SILVA'),row(2,'JOAO SOUSA')]);const {g}=guide(s,[task(1,'ANA SILVA'),task(2,'JOAO SOUSA')]);api.guidePrompt(s,g);
 assert.match(api.guideAnswer(s,g,'BLOCO 000000 TODOS P',2),/bloco mudou/);assert.equal(Object.keys(s.done).length,0)
});
test('changed status blocks entire stale batch',()=>{
 const s=state([row(1,'ANA SILVA'),row(2,'JOAO SOUSA')]);const {g}=guide(s,[task(1,'ANA SILVA'),task(2,'JOAO SOUSA')]);api.guidePrompt(s,g);const token=g.batch.token;s.rows[1].manual={28:{code:'FE'}};
 assert.match(api.guideAnswer(s,g,'BLOCO '+token+' TODOS P',2),/Nenhum lançamento/);assert.equal(Object.keys(s.done).length,0)
});
test('unique identity proposals can be affirmed with exact batch token',()=>{
 const s=state([row(1,'ANA DE SOUZA'),row(2,'JOAO DA SILVA')]);const {g}=guide(s,[task(1,'ANA SOUSA','identity','identity','FN'),task(2,'JOAO SILVA','identity','identity','FO')]);api.guidePrompt(s,g);
 assert.equal(g.batch.mode,'identity');assert.match(api.guideAnswer(s,g,'CONFIRMAR BLOCO '+g.batch.token,2),/2 registro/);assert.equal(s.done['28-MANHA'].map[1],'FN');assert.equal(s.done['28-MANHA'].map[2],'FO')
});
test('ambiguous identity cannot enter batch',()=>{
 const s=state([row(1,'ANA SOUZA'),row(2,'ANA SILVA'),row(3,'JOAO SILVA')]);const a=task(1,'ANA','identity','identity','P');a.candidates=[1,2];const {g}=guide(s,[a,task(3,'JOAO SILVA','identity','identity','P')]);api.guidePrompt(s,g);assert.equal(g.batch,undefined)
});
test('same exact recorded status closes only matching obsolete review',()=>{
 const s=state([row(1,'ANA DE SOUZA')]);s.rows[0].days[27]='FO';s.autoReview[28]={1:'Confirmar ANA SOUZA'};const t=task(1,'ANA SOUZA','identity','identity','FO');const {g}=guide(s,[t]);assert.equal(api.reconciledIdentity(s,g,t),true);assert.equal(s.autoReview[28][1],undefined)
});
test('same name does not resolve wrong-turn or contradictory status',()=>{
 const s=state([row(1,'ANA SOUZA','NOITE')]);s.rows[0].days[27]='FO';const {g}=guide(s,[task(1,'ANA SOUZA','identity','identity','P')]);assert.equal(api.reconciledIdentity(s,g,g.tasks[0]),false);
 s.rows[0].turn='MANHA';assert.equal(api.reconciledIdentity(s,g,g.tasks[0]),false);
});
test('ongoing FE/IN/DES is not automatic P after complete report',()=>{
 const s=state([row(1,'ANA SOUZA'),row(2,'JOAO SILVA'),row(3,'MARIA LIMA'),row(4,'PEDRO RIBEIRO')]);
 s.rows[0].days[26]='FE';s.rows[1].days[26]='IN';s.rows[2].days[26]='DES';s.rows[3].days[26]='FO';
 const {g,group}=guide(s,[],{complete:true});api.guideFill(s,g,group);
 assert.equal(s.done['28-MANHA'].map[4],'P');for(let i=1;i<=3;i++)assert.equal(s.done['28-MANHA'].map[i],undefined);
});
test('batch parser accepts exact commands',()=>{assert(api.guideText('CONFIRMAR BLOCO ABC123'));assert(api.guideText('BLOCO ABC123 1=P 2=FO'));assert(!api.guideText('CONFIRMAR BLOCO ABC'))});
test('exact full name outranks a conflicting remembered alias',()=>{
 const s=state([row(1,'ANA PEREIRA DA SILVA'),row(2,'ANA PEREIRA SOUZA')]);
 s.aliases['MANHA|ANA PEREIRA DA SILVA']=2;
 assert.equal(api.autoMatch(s,s.rows,{name:'ANA PEREIRA DA SILVA',code:'P'},{scopeTurns:['MANHA'],parity:'PAR'}).match.id,1)
});
test('scoped aliases do not bleed into another shift',()=>{
 const s=state([row(1,'MARIA SOUZA','NOITE'),row(2,'MARIA DA SILVA','MANHA')]);
 s.aliases['NOITE|MARIA S']=1;
 assert.equal(api.autoMatch(s,s.rows,{name:'MARIA S',code:'FO'},{scopeTurns:['MANHA'],parity:'PAR'}).match,null)
});
test('automatic apply does not convert absent previous protected person into P after complete report',()=>{
 const s=state([row(1,'ANA SOUZA'),row(2,'JOAO SILVA'),row(3,'MARIA LIMA')]);s.rows[0].days[26]='FE';s.rows[1].days[26]='IN';
 const p={day:28,scope:'MANHA',scopeTurns:['MANHA'],parity:'PAR',items:[],complete:true,notes:[]};
 const res=api.autoApply(s,p,'Gestão','actor','test-sender',1,true);
 assert.equal(res.counts.P,1);assert.equal(s.done['28-MANHA'].map[3],'P');assert.equal(s.done['28-MANHA'].map[1],undefined)
});

test('presença repetida em outro turno não cria uma segunda ficha nem pendência',()=>{
 const s=state([row(1,'ANA SILVA','NOITE')]);s.rows[0].days[27]='P';const {g}=guide(s,[task(1,'ANA SILVA','identity','name','P')]);assert.equal(api.reconciledIdentity(s,g,g.tasks[0]),true);api.guidePrompt(s,g);assert.equal(g.tasks.length,0);assert.equal(s.rows[0].turn,'NOITE');assert.equal(Object.keys(s.done).length,0);
});
test('grafia única no efetivo nominal lança P sem formulário e sem duplicar',()=>{
 const s=state([row(1,'MANOEL MESSIAS')]);const {g}=guide(s,[task(1,'MANUEL MESSIAS','identity','identity','P')]);api.guidePrompt(s,g);assert.equal(s.done['28-MANHA'].map[1],'P');assert.equal(g.tasks.length,0);
});
test('homônimos: função de encarregado do SRA diferencia a pessoa no posto',()=>{
 const s=state([row(1,'FABIO SILVA SOUZA','NOITE'),row(2,'FABIO SILVA ALVES','NOITE')]);s.referencePeople={month:s.month,rows:[{name:s.rows[0].name,job:'ASG',active:true},{name:s.rows[1].name,job:'ENCARREGADO DE LIMPEZA',active:true}]};
 const p={day:28,scope:'NOITE',scopeTurns:['NOITE'],parity:'PAR'};
 assert.equal(api.autoMatch(s,s.rows,{name:'FABIO SILVA',code:'P',context:{role:'ENCARREGADO',post:'PUBLICA'}},p).match.id,2)
});
test('contexto aprendido não troca homônimos entre postos e plantões',()=>{
 const s=state([row(1,'ANTONIO CARLOS SOUZA','NOITE'),row(2,'ANTONIO CARLOS ALVES','NOITE')]);
 s.reportPositions={'NOITE|PAR|PATIO|PATIO|2|ANTONIO CARLOS':{id:2,fullName:s.rows[1].name,month:s.month,day:26,hours:'10:00–22:00'}};
 const p={day:28,scope:'NOITE',scopeTurns:['NOITE'],parity:'PAR'};
 assert.equal(api.autoMatch(s,s.rows,{name:'ANTONIO CARLOS',code:'P',context:{role:'PATIO',post:'PATIO',slot:'2'}},p).match.id,2);
 assert.equal(api.autoMatch(s,s.rows,{name:'ANTONIO CARLOS',code:'P',context:{role:'PATIO',post:'PATIO',slot:'1'}},p).match,null);
});
test('varredura não espera a primeira dúvida para resolver grafia única',()=>{
 const s=state([row(1,'JOSE LIMA'),row(2,'JOSE SILVA'),row(3,'MANOEL MESSIAS')]);const a=task(1,'JOSE','identity','identity','P');a.candidates=[1,2];const {g}=guide(s,[a,task(3,'MANUEL MESSIAS','identity','identity','P')]);api.guidePrompt(s,g);
 assert.equal(s.done['28-MANHA'].map[3],'P');assert.equal(g.tasks.length,1);
});
test('reprocessamento nominal da gestão corrige FO inferida sem transferir a equipe',()=>{
 const r=row(1,'MARIA LOURDES','TARDE'),s=state([r]);s.done['28-TARDE']={day:28,turn:'TARDE',map:{1:'FO'},nominal:{}};
 const t=task(1,'MARIA LOURDES','identity','name','P');t.scope='NOITE';
 const {g,group}=guide(s,[t],{scope:'NOITE',turns:['NOITE']});group.owner=true;api.guidePrompt(s,g);
 assert.equal(s.done['28-TARDE'].map[1],'P');assert.equal(s.rows[0].turn,'TARDE');assert.equal(g.tasks.length,0)
});
test('parser preserva supervisor, liderança, códigos e posição no posto',()=>{
 const e={Date,assert,console};vm.createContext(e);
 const parser=s.slice(s.indexOf('const reportedHours='),s.indexOf('const nameWords='));
 vm.runInContext(prefix.replace(/const personName=.*?;\n/,'').replace(/const placeholderName=.*?;\n/,'').replace(/const reportedHours=.*?;\n/,'')+
 'const local=()=>"2026-12-30";const roleAuthority=()=>null;const reportedSupervisor=()=>null;'+parser+'globalThis.parseReport=parseReport;',e);
 const lines=['EFETIVO OPERACIONAL - PLANTÃO IMPAR','Data: 29/12/2026','TURNO NOITE','SUPERVISORA: Maria Silva','ENCARREGADOS:','Pública: Fabio Silva','RF ÀS 18HS','TPS2 MEZANINO','E2RM1/E2RF1','1. Ana Souza','2. Pedro Lima','Pátio','1. João Pereira','2. Antonio Carlos (10hs às 22hs)'];
 const p=e.parseReport({month:'2026-12'},{lines},{turn:'NOITE'},true);
 assert.equal(p.items.find(x=>x.name==='FABIO SILVA').context.role,'ENCARREGADO');
 assert.equal(p.items.find(x=>x.name==='PEDRO LIMA').context.post,'E2RF1/E2RM1');assert.equal(p.items.find(x=>x.name==='PEDRO LIMA').context.slot,'2');
 assert.equal(p.items.find(x=>x.name==='ANTONIO CARLOS').context.role,'PATIO');
});
test('SRA exato prevalece sobre nome parcial de colaboradora em férias e inclui somente a pessoa certa',()=>{
 const s=state([row(1,'MARIA CLAUDIA DA SILVA','MANHA')]);s.rows[0].days[27]='FE';s.referencePeople={month:s.month,rows:[{name:'MARIA DA SILVA',mat:'100000',job:'ASG',scale:'12X36',turn:'MANHA',admitted:'2026-12-20',active:true}]};
 const t=task(1,'MARIA SILVA','identity','name','P');t.candidates=[];t.reportContext={post:'E3RF2/E3RM2',role:'BANHEIRO',slot:'1'};
 const {g}=guide(s,[t]);api.guidePrompt(s,g);assert.equal(s.rows.length,2);assert.equal(s.rows[0].days[27],'FE');assert.equal(s.rows[1].name,'MARIA DA SILVA');assert.equal(s.done['28-MANHA'].map[s.rows[1].id],'P');assert.equal(g.tasks.length,0)
});
test('pendência de situação já resolvida em outra fila não volta a ser perguntada',()=>{
 const s=state([row(1,'ANA SOUZA')]);s.done['28-MANHA']={day:28,turn:'MANHA',map:{1:'FE'}};const {g}=guide(s,[task(1,'ANA SOUZA','person','status')]);api.guidePrompt(s,g);assert.equal(g.tasks.length,0);assert.equal(s.done['28-MANHA'].map[1],'FE')
});
test('plantão 12x36 reconhecido por sequência de presença/falta e folga, sem pergunta',()=>{
 const r=row(1,'MARCELO SILVA','NOITE','12X36','');for(let d=18;d<=27;d++)r.days[d-1]=d%2?'FO':'P';
 const s=state([r]),t=task(1,'MARCELO SILVA','person','prepare');t.scope='NOITE';const {g}=guide(s,[t],{scope:'NOITE',turns:['NOITE'],complete:true});api.guidePrompt(s,g);
 assert.equal(r.parity,'PAR');assert.equal(s.done['28-NOITE'].map[1],'P');assert.equal(g.tasks.length,0)
});
test('escala de cadastro SRA preenche plantão completo sem perguntar',()=>{
 const r=row(1,'BEATRIZ ALVES','NOITE','','');const s=state([r]);s.referencePeople={month:s.month,rows:[{name:r.name,scale:'5X2',active:true}]};const t=task(1,r.name,'person','prepare');t.scope='NOITE';const {g}=guide(s,[t],{scope:'NOITE',turns:['NOITE'],complete:true});api.guidePrompt(s,g);assert.equal(r.scale,'5X2');assert.equal(s.done['28-NOITE'].map[1],'P');assert.equal(g.tasks.length,0);
});
test('ferias confirmadas pelo SRA da data continuam, sem inventar data de retorno',()=>{
 const r=row(1,'MARIA SILVA','NOITE','6X1','');r.days[26]='FE';const s=state([r]);s.referencePeople={month:s.month,statusDate:'2026-12-28',rows:[{name:r.name,status:'FERIAS',active:false}]};const t=task(1,r.name,'person','prepare');t.scope='NOITE';const {g}=guide(s,[t],{scope:'NOITE',turns:['NOITE'],complete:true});api.guidePrompt(s,g);assert.equal(s.done['28-NOITE'].map[1],'FE');assert.equal(g.tasks.length,0);assert.equal(r.vacationThrough,undefined)
});
test('5x2 noturno fica para manhã, sem alterar turno físico ou presumir presença',()=>{
 const s=state([row(1,'MARIA SILVA','NOITE','5X2',''),row(2,'ANA SOUZA','MANHA','12X36','PAR')]);const {g,group}=guide(s,[],{complete:true});group.morning5x2=true;
 const t=task(1,'MARIA SILVA','person','prepare');g.tasks.push(t);api.guidePrompt(s,g);assert.equal(g.tasks[0].stage,'status');assert.equal(s.rows[0].turn,'NOITE');assert.equal(s.done['28-NOITE'],undefined);
 api.guideAnswer(s,g,'2',2);assert.equal(s.done['28-NOITE'].map[1],'FO');assert.equal(s.rows[0].turn,'NOITE');
});
test('informativo completo no horário físico resolve 5x2 normalmente, sem pergunta extra',()=>{
 const s=state([row(1,'MARIA SILVA','NOITE','5X2','')]);const p={day:28,scope:'NOITE',scopeTurns:['NOITE'],parity:'PAR',items:[],complete:true,notes:[]};api.autoApply(s,p,'Gestão','actor','test-sender',1,true);assert.equal(s.done['28-NOITE']?.map?.[1],'P');
 p.items=[{code:'P',name:'MARIA SILVA'}];api.autoApply(s,p,'Gestão','actor','test-sender',2,true);assert.equal(s.done['28-NOITE'].map[1],'P');
});
test('plantão oposto não é pendência: FO derivada sem criar informativo ou alterar registro nominal',()=>{
 const r=row(1,'ANA SILVA','NOITE','12X36','IMPAR'),s=state([r]);let v=api.coverage9(s,30).list[0];assert.equal(v.code,'FO');assert.equal(v.why,'');assert.equal(v.derived,true);assert.equal(Object.keys(s.done).length,0);
 s.done['30-NOITE']={day:30,turn:'NOITE',map:{1:'P'},nominal:{1:'P'}};v=api.coverage9(s,30).list[0];assert.equal(v.code,'P');assert.equal(v.derived,false);
});
test('virada 31/12 para 01/01 respeita plantão informado, sem assumir outro ímpar',()=>{
 const s=state([row(1,'ANA SILVA','NOITE','12X36','IMPAR')]);s.month='2027-01';assert.equal(api.coverage9(s,1).list[0].code,'');s.plantaoCalendar={1:'PAR'};assert.equal(api.coverage9(s,1).list[0].code,'FO');
});

test('virada de mês alterna a partir do plantão confirmado, sem repetir PAR',()=>{
 const s=state([]);s.month='2027-01';assert.equal(api.dayParity(s,1),'');assert.equal(api.dayParity(s,2),'');s.plantaoCalendar={1:'PAR'};assert.equal(api.dayParity(s,2),'IMPAR');assert.equal(api.dayParity(s,3),'PAR');s.plantaoCalendar[3]='IMPAR';assert.equal(api.dayParity(s,2),'');assert.equal(api.dayParity(s,3),'IMPAR');
});
test('importação mantém vínculo por nome único, remapeia alias e preserva escala nova',()=>{
 const prior={rows:[{...row(21,'MARIA SILVA'),mat:'123',job:'ASG'},{...row(23,'JOAO LIMA'),exitDay:30},{...row(24,'ANA COSTA'),mat:'456'},{...row(25,'HOMONIMO X')},row(26,'HOMONIMO X')],aliases:{'MANHA|MARIA S':21,'MANHA|ANA C':24,'MANHA|JOAO L':23,'MANHA|X':25}};
 const next=[row(38,'MARIA SILVA','MANHA','12X36','?'),row(41,'JOAO LIMA','MANHA','12X36','?'),row(45,'ANA COSTA','NOITE','5X2',''),row(46,'HOMONIMO X','MANHA','12X36','?')];
 const links=api.carryImportedRoster(next,prior);assert.equal(next[0].mat,'123');assert.equal(next[0].parity,'PAR');assert.equal(next[1].exitDay,1);assert.equal(next[2].scale,'5X2');assert.equal(next[2].turn,'NOITE');assert.equal(next[3].parity,'?');assert.equal(links['MANHA|MARIA S'],38);assert.equal(links['MANHA|ANA C'],undefined);assert.equal(links['MANHA|JOAO L'],undefined);assert.equal(links['MANHA|X'],undefined);
});

test('coordenador registrado consulta o painel via número comercial sem conceder acesso a terceiros',async()=>{
 const {createHandler}=await import('../app.mjs'), clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()),month=clock.slice(0,7),day=+clock.slice(8,10),number='5511000000002',outsider='5511000000003',who=crypto.createHash('sha256').update(number).digest('hex');
 const a=row(21,'ANA TESTE','MANHA','12X36','PAR');a.days[day-1]='P';const b=row(22,'MARIA TESTE','NOITE','12X36','IMPAR');let saved={...state([a,b]),month,plantaoCalendar:{[day]:'PAR'},panelRolesV1:true,panelPeople:{[who]:{name:'Coordenação teste',role:'COORDENACAO'}},people:{}};
 const pool={query:async()=>({rowCount:1,rows:[]}),connect:async()=>({query:async(sql,args)=>{if(sql==='SELECT state FROM romeu_gig_v3 WHERE id=1 FOR UPDATE')return {rows:[{state:structuredClone(saved)}]};if(sql==='UPDATE romeu_gig_v3 SET state=$1 WHERE id=1'){saved=JSON.parse(args[0]);return {rowCount:1};}return {rows:[]}},release(){}})},sendCalls=[],env={META_APP_SECRET:'synthetic',META_VERIFY_TOKEN:'synthetic',META_ACCESS_TOKEN:'synthetic',META_PHONE_NUMBER_ID:'123456',GIG_FREQ_OFFICIAL_MODE:'live',GIG_AWARD_PROD_TOKEN:'synthetic',DATABASE_URL:'synthetic',AUTHORIZED_NUMBERS:'5511000000000',GIG_ADMIN:'5511000000000',OUTBOUND_ENABLED:'true'};
 const handler=createHandler(env,{store:{gigPool:pool},send:async(_env,to,body,id)=>{sendCalls.push({to,body,id});return {sent:true,providerId:'synthetic-'+id}}});
 const send=async(from,id,body)=>{const raw=JSON.stringify({object:'whatsapp_business_account',entry:[{id:'2206425310278451',changes:[{value:{metadata:{phone_number_id:'1390847710783957'},messages:[{type:'text',from,id,timestamp:String(Math.floor(Date.now()/1000)),text:{body}}]}}]}]});return handler(new Request('https://example.test/webhook',{method:'POST',body:raw,headers:{'x-hub-signature-256':'sha256='+crypto.createHmac('sha256',env.META_APP_SECRET).update(raw).digest('hex')}}));};
 assert.equal((await send(number,'query-1','RESUMO GIG')).status,200);assert.equal(sendCalls.length,1);assert.equal(sendCalls[0].to,number);if(month!=='2026-12'||day>=16)assert.match(sendCalls[0].body,/Tratativas 1\/1/);assert.match(sendCalls[0].body,/Aguardando efetivo/);
 await send(outsider,'query-2','RESUMO GIG');assert.equal(sendCalls.length,1);assert.equal(saved.rows[0].days[day-1],'P');assert.equal(saved.rows[1].days[day-1],'');
});

test('importação mensal real no handler arquiva o mês anterior, carrega vínculo e rejeita ativação prematura',async()=>{
 const {createHandler}=await import('../app.mjs');const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);const [y,m]=month.split('-').map(Number);const prior=new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7),future=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7);const old=row(21,'ANA TESTE','MANHA','12X36','PAR');old.mat='111';old.days[0]='P';let saved={...state([old]),month:prior,aliases:{'MANHA|ANA T':21},people:{},archives:{},panelRolesV1:true,panelPeople:{}};
 const pool={query:async()=>({rowCount:1,rows:[]}),connect:async()=>({query:async(sql,args)=>{if(sql==='SELECT state FROM romeu_gig_v3 WHERE id=1 FOR UPDATE')return {rows:[{state:structuredClone(saved)}]};if(sql==='UPDATE romeu_gig_v3 SET state=$1 WHERE id=1'){saved=JSON.parse(args[0]);return {rowCount:1};}return {rows:[]}},release(){}})};const env={META_APP_SECRET:'synthetic',META_VERIFY_TOKEN:'synthetic',META_ACCESS_TOKEN:'synthetic',META_PHONE_NUMBER_ID:'123456',DATABASE_URL:'synthetic',AUTHORIZED_NUMBERS:'5511000000000',GIG_ADMIN:'5511000000000',OUTBOUND_ENABLED:'false'};
 const bridge='synthetic-audit-bridge';process.env.GIG_OWNER_BRIDGE_V8=bridge;const handler=createHandler(env,{store:{gigPool:pool},send:async()=>{throw Error('network prohibited in test')}});
 const call=async(m,rows)=>handler(new Request('https://example.test/gig/v3',{method:'POST',headers:{'Content-Type':'application/json','Origin':'https://romeu-gig-efetivo-4826.dewycream22.chatgpt.site','X-Gig-Owner':bridge},body:JSON.stringify({op:'import',month:m,rows})}));
 let r=await call(month,[row(40,'ANA TESTE','MANHA','12X36','?')]);assert.equal(r.status,200);assert.equal(saved.month,month);assert.equal(saved.rows[0].parity,'PAR');assert.equal(saved.rows[0].mat,'111');assert.equal(saved.aliases['MANHA|ANA T'],40);assert.equal(saved.archives[prior].rows[0].days[0],'P');assert.equal(saved.rows[0].days[0],'');
 r=await call(future,[row(40,'ANA TESTE','MANHA','12X36','?')]);assert.equal(r.status,400);assert.equal(saved.month,month);assert.equal(saved.rows[0].id,40);assert.equal(saved.archives[prior].rows[0].days[0],'P');
});

test('RF inline, apoio genérico e encarregada não viram nomes inexistentes',()=>{
 const block=s.slice(s.indexOf('const placeholderName='),s.indexOf('const occurrenceCode='));const ctx={clean:v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase()};vm.createContext(ctx);vm.runInContext(block+';globalThis.person=personName;globalThis.placeholder=placeholderName;',ctx);
 assert.equal(ctx.person('Evandro Silva RF18:00'),'EVANDRO SILVA');assert.equal(ctx.person('Patricia. RF 18:00'),'PATRICIA');assert.equal(ctx.person('Bruna Souza RF AS'),'BRUNA SOUZA');assert.equal(ctx.person('Apoio - Andreia da Fonseca'),'ANDREIA DA FONSECA');assert.equal(ctx.person('Ana Paula Encarregada'),'ANA PAULA');assert.equal(ctx.placeholder('Apoio casal TPS1'),true);assert.equal(ctx.placeholder('Apoio dos banheiristas'),true);assert.equal(ctx.placeholder('Ana Paula'),false);
});

test('fila antiga não cobra situação de colaborador excluído ou antes da admissão',()=>{
 const a={...row(1,'ANA TESTE'),exitDay:1},b={...row(2,'MARIA TESTE'),start:29},s=state([a,b]);const {g}=guide(s,[task(1,a.name,'person','prepare'),task(2,b.name,'person','prepare')]);api.guidePrompt(s,g);assert.equal(g.tasks.length,0);assert.deepEqual(s.done,{});
});

test('importar referência SRA enriquece automaticamente identidade e campos ausentes sem pisar em escala ou presença',()=>{
 const a={...row(20,'ANA TESTE','MANHA','5X2',''),job:''};a.days[0]='P';const b={...row(21,'JOAO TESTE','MANHA','','?'),missing:true};const c={...row(22,'MARIA TESTE'),mat:'999'};const d={...row(23,'HOMONIMO TESTE')},e={...row(24,'HOMONIMO TESTE')};const refs=[{name:'ANA TESTE',mat:'123',job:'ASG',scale:'12X36',turn:'NOITE',status:'NORMAL'},{name:'JOAO TESTE',mat:'456',job:'OPERADOR',scale:'12X36',turn:'NOITE',status:'NORMAL'},{name:'MARIA TESTE',mat:'789',job:'ASG',status:'NORMAL'},{name:'HOMONIMO TESTE',mat:'888',job:'ASG',status:'NORMAL'}];
 const x=api.reconcileReferenceRoster([a,b,c,d,e],refs,{schedule:true});assert.equal(x.mat,2);assert.equal(x.scale,1);assert.equal(x.turn,1);assert.equal(a.mat,'123');assert.equal(a.scale,'5X2');assert.equal(a.turn,'MANHA');assert.equal(a.days[0],'P');assert.equal(b.scale,'12X36');assert.equal(b.turn,'NOITE');assert.equal(b.parity,'?');assert.equal(c.mat,'999');assert.equal(d.mat,undefined);assert.equal(e.mat,undefined);
 const stale=row(30,'JOAO TESTE','MANHA','','?');stale.missing=true;api.reconcileReferenceRoster([stale],refs,{schedule:false});assert.equal(stale.mat,'456');assert.equal(stale.scale,'');assert.equal(stale.turn,'MANHA');
});
