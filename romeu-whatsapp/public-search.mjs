// Public, read-only sources. No paid search API, tokens, private context or arbitrary URL fetching.
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const clean=s=>String(s||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&(amp|quot|apos|lt|gt|#39|#160);/g,(_,x)=>({amp:'&',quot:'"',apos:"'",lt:'<',gt:'>','#39':"'",'#160':' '})[x]).replace(/\s+/g,' ').trim();
export function publicSearchPlan(input){
 const q=String(input||'').trim().replace(/^romeu[,!:\s]+/i,'').slice(0,200);
 const t=norm(q);
 if(!q||/@|https?:|(?:\d[\s().-]*){7,}|(?:senha|token|cpf|cnpj|pix|telefone|endereco|meu cliente|minha familia|minha conta|meu saldo|meu filho|minha esposa|meu marido|meu endereco|minha rua|meu cpf|meus dados)/.test(t))return null;
 const fresh=/\b(?:noticias?|manchetes|atualidades|hoje|ontem|agora|ultim[oa]s?|recentes?|atualmente|nesta semana|essa semana|atualizado|resultado|placar|quem ganhou|quem venceu|cotacao|previsao|em tempo real|presidente atual)\b/.test(t);
 const explicit=/^(?:pesquis[ae]|busqu[ae]|procure|consulte|verifique|pesquisar|buscar|pesquisa|me fale sobre)\b/.test(t);
 if(!fresh&&!explicit)return null;
 if(/\b(?:orcamento|agendamento|minha agenda|meus clientes|meus recebimentos|minhas tarefas)\b/.test(t))return null;
 const topic=q.replace(/^(?:pesquis[ae]|busqu[ae]|procure|consulte|verifique|pesquisar|buscar|pesquisa|me fale sobre)\s+(?:na internet\s+)?(?:sobre\s+)?/i,'').trim();
 const general=/^(?:quais (?:sao|são) (?:as )?)?(?:as )?(?:ultimas|últimas|principais)?\s*(?:noticias|notícias|manchetes)(?: de hoje| hoje| do dia| agora)?[?!. ]*$/i.test(topic);
 return {kind:fresh?'news':'wiki',topic:general?'':topic};
}
const agent='RomeuPersonal/1.0 (public-source reader; https://github.com/leoadminr2-dev/Gestao-de-valores)';
async function limited(url,fetcher){
 const r=await fetcher(url,{headers:{'User-Agent':agent,Accept:'application/json, application/rss+xml, application/xml, text/xml'},redirect:'error',signal:AbortSignal.timeout(6000)});
 if(!r.ok)throw Error('PUBLIC_SOURCE_HTTP');
 const raw=await r.text();
 if(raw.length>1500000)throw Error('PUBLIC_SOURCE_SIZE');
 return raw;
}
function tag(s,n){return clean(s.match(new RegExp('<'+n+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+n+'>','i'))?.[1]);}
export function parseNews(xml,now=Date.now()){
 const result=[],seen=new Set();
 for(const match of String(xml).matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
  const s=match[1],title=tag(s,'title').slice(0,250),source=tag(s,'source').slice(0,80),link=tag(s,'link'),date=tag(s,'pubDate');
  const ts=Date.parse(date);
  if(!title||!source||!/^https:\/\/news\.google\.com\/rss\/articles\/[A-Za-z0-9_-]+(?:\?[A-Za-z0-9_=&%-]*)?$/.test(link)||!Number.isFinite(ts)||ts>now+3600000||now-ts>14*86400000||seen.has(title))continue;
  seen.add(title);result.push({title,source,link,date:new Date(ts).toISOString()});if(result.length>=5)break;
 }
 return result;
}
export async function publicLookup(plan,fetcher=fetch,now=Date.now()){
 if(!plan)return [];
 if(plan.kind==='news'){
  const u=new URL(plan.topic?'https://news.google.com/rss/search':'https://news.google.com/rss');
  u.searchParams.set('hl','pt-BR');u.searchParams.set('gl','BR');u.searchParams.set('ceid','BR:pt-419');
  if(plan.topic)u.searchParams.set('q',plan.topic+' when:7d');
  return parseNews(await limited(u,fetcher),now);
 }
 const u=new URL('https://pt.wikipedia.org/w/api.php');
 for(const [k,v] of Object.entries({action:'query',list:'search',srsearch:plan.topic,srlimit:'3',format:'json',utf8:'1'}))u.searchParams.set(k,v);
 const j=JSON.parse(await limited(u,fetcher));
 return (j.query?.search||[]).filter(x=>Number.isSafeInteger(x.pageid)&&x.pageid>0).slice(0,3).map(x=>({title:clean(x.title).slice(0,150),source:'Wikipédia',snippet:clean(x.snippet).slice(0,350),link:'https://pt.wikipedia.org/?curid='+x.pageid}));
}
export function publicResultText(plan,rows){
 if(!rows.length)return 'Não encontrei fontes públicas suficientes para confirmar essa informação agora. Não vou inventar uma resposta atual.';
 const intro=plan.kind==='news'?'Encontrei estas manchetes recentes no Google Notícias. São referências de pesquisa, não confirmação independente dos fatos:':'Encontrei estas referências na Wikipédia. Confira os artigos completos para verificar os detalhes:';
 return intro+'\n\n'+rows.map(x=>[x.title,x.source+(x.date?' — '+new Date(x.date).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):''),x.snippet||'',x.link].filter(Boolean).join('\n')).join('\n\n');
}
