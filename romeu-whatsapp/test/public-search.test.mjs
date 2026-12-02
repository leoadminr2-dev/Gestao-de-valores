import test from 'node:test';
import assert from 'node:assert/strict';
import {publicSearchPlan,publicLookup,publicResultText} from '../public-search.mjs';
const now=Date.parse('2026-12-02T12:00:00Z');
const xml='<rss><channel><item><title>Notícia de teste</title><source>Fonte de teste</source><pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate><link>https://news.google.com/rss/articles/TEST123</link></item><item><title>Registro antigo</title><source>Fonte de teste</source><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate><link>https://news.google.com/rss/articles/OLD</link></item></channel></rss>';
test('consulta atual usa somente fonte publica fixa e links reais do feed',async()=>{
 const plan=publicSearchPlan('Quais são as notícias de hoje?');
 assert.equal(plan.kind,'news');assert.equal(plan.topic,'');
 const results=await publicLookup(plan,async url=>{assert.equal(url.hostname,'news.google.com');return new Response(xml);},now);
 assert.equal(results.length,1);assert.match(publicResultText(plan,results),/TEST123/);assert.doesNotMatch(publicResultText(plan,results),/Registro antigo/);
});
test('pesquisa geral explicitamente solicitada usa Wikipedia e URL por pageid',async()=>{
 const plan=publicSearchPlan('Pesquise sobre Dom Pedro II');
 assert.equal(plan.kind,'wiki');
 const rows=await publicLookup(plan,async url=>{assert.equal(url.hostname,'pt.wikipedia.org');return new Response(JSON.stringify({query:{search:[{pageid:123,title:'Dom Pedro II',snippet:'Imperador'}]}}));});
 assert.match(publicResultText(plan,rows),/curid=123/);
});
test('nao envia dados privados ou contexto de negocio a fonte publica',()=>{
 for(const q of ['Pesquise meu CPF','Pesquise meu cliente','Notícias hoje sobre meu filho','Pesquise https://example.com','Pesquise 21999999999','Qual o valor da higienização?','Qual é a capital do Japão?'])assert.equal(publicSearchPlan(q),null);
});
test('falha de fonte nao inventa atualidades',()=>assert.match(publicResultText({kind:'news'},[]),/Não encontrei/));
