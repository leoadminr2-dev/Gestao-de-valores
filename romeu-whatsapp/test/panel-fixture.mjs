import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
const source=fs.readFileSync(new URL('../app.mjs',import.meta.url),'utf8');
const block=source.slice(source.indexOf('const gigRuntime=(()=>{'),source.indexOf('// One-time, owner-authorized GIG questionnaire test.'));
const hash=v=>crypto.createHash('sha256').update(v).digest('hex'), origin='https://romeu-gig-efetivo-4826.dewycream22.chatgpt.site';
const v=hash('supervisor-day'),n=hash('supervisor-night'),coord=hash('coord'),guest=hash('guest');
export const tokenV='a'.repeat(64),tokenN='b'.repeat(64),tokenC='c'.repeat(64),tokenG='d'.repeat(64);
const fixed=Date.parse('2026-12-31T14:00:00Z');
class TestDate extends Date{constructor(...args){super(...(args.length?args:[fixed]))}static now(){return fixed}}
export function setup({dayNumber='supervisor-day',dayName='Supervisora Teste',nightNumber='supervisor-night',nightName='Supervisor Noturno',override={}}={}){
 const v=hash(dayNumber),n=hash(nightNumber);
 let state={month:'2026-12',version:1,panelRolesV1:true,people:{[v]:{name:dayName,turn:'MANHA',role:'SUPERVISAO'},[n]:{name:nightName,turn:'NOITE',role:'SUPERVISAO'}},panelPeople:{[coord]:{name:'Coordenação teste',role:'COORDENACAO'},[guest]:{name:'Visitante teste',role:'VISITANTE'}},sessions:{[hash(tokenV)]:{who:v,owner:false,exp:fixed+3600000},[hash(tokenN)]:{who:n,owner:false,exp:fixed+3600000},[hash(tokenC)]:{who:coord,owner:false,exp:fixed+3600000},[hash(tokenG)]:{who:guest,owner:false,exp:fixed+3600000}},rows:[
 {id:21,name:'ANA TESTE ALVES',turn:'MANHA',scale:'12X36',parity:'IMPAR',days:Array(31).fill('')},
 {id:22,name:'JOAO TESTE LIMA',turn:'TARDE',scale:'12X36',parity:'IMPAR',days:Array(31).fill('')},
 {id:23,name:'MARIA TESTE COSTA',turn:'NOITE',scale:'12X36',parity:'IMPAR',days:Array(31).fill('')}
 ],done:{},guides:{},issues:{},aliases:{},audit:[],autoReview:{},archives:{},codes:{},seen:{},pending:{},shiftRequests:{},notify:{},freqChannels:{},plantaoCalendar:{},...override};
 const pool={query:async()=>({rows:[]}),connect:async()=>{let st=structuredClone(state);return {release(){},async query(q,args){if(q.startsWith('SELECT state'))return {rows:[{state:st}]};if(q.startsWith('UPDATE'))st=JSON.parse(args[0]);if(q==='COMMIT')state=st;return {rows:[]}}}}};
 const ctx=vm.createContext({crypto,Buffer,Date:TestDate,structuredClone,console,Response, Request, process:{env:{GIG_OWNER_BRIDGE_V8:'isolated-test-only'}},equal:(a,b)=>a===b&&!!a});
 vm.runInContext(block+';globalThis.runtime=gigRuntime;',ctx);
 const runtime=ctx.runtime(pool,()=>false);
 const call=async(op,args={},session=tokenV,bridge='isolated-test-only')=>{
  const h={'origin':origin,'x-gig-owner':bridge,'content-type':'application/json'};if(session)h['x-gig-panel-session']=session;
  const res=await runtime.api(new Request(origin+'/gig/v3',{method:'POST',headers:h,body:JSON.stringify({op,...args})}));
  return {status:res.status,body:await res.json()};
 };
 return {call,runtime,state:()=>state};
}

export {origin};
