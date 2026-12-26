import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp, askProvider} from './server.js';

test('provedores convertem respostas', async () => {
  const replies = {
    gemini:{candidates:[{content:{parts:[{text:'Olá'}]}}]},
    claude:{content:[{text:'Olá'}]},
    openai:{output:[{content:[{text:'Olá'}]}]},
    ollama:{message:{content:'Olá'}},
    deepseek:{choices:[{message:{content:'Olá'}}]},
    grok:{choices:[{message:{content:[{type:'text',text:'Olá'}]}}]},
    lmstudio:{choices:[{message:{content:'Olá'}}]}
  };
  for(const id of Object.keys(replies)) {
    const config = id === 'deepseek' ? {model:'deepseek-chat',key:'k',baseUrl:'https://api.deepseek.com/v1'} : {model:'test',key:'test',baseUrl:'https://exemplo.test/v1'};
    const answer=await askProvider(id,config,[{role:'user',text:'Oi'}],async()=>({ok:true,json:async()=>replies[id]}));
    assert.equal(answer,'Olá', id);
  }
});

test('provedores compatíveis usam o endereço, o modelo e a chave certos', async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push({url, init, body: JSON.parse(init.body)}); return {ok:true, json:async()=>({choices:[{message:{content:'ok'}}]})}; };
  await askProvider('deepseek', {model:'deepseek-chat', key:'sk-teste', baseUrl:'https://api.deepseek.com/v1/'}, [{role:'user',text:'Oi'}], fetcher);
  assert.equal(calls[0].url, 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-teste');
  assert.equal(calls[0].body.model, 'deepseek-chat');
  await askProvider('perplexity', {model:'sonar', key:'px'}, [{role:'user',text:'Oi'}], fetcher);
  assert.equal(calls[1].url, 'https://api.perplexity.ai/chat/completions');
  await askProvider('custom', {model:'meu-modelo', key:'', baseUrl:'http://192.168.0.10:8000/v1'}, [{role:'user',text:'Oi'}], fetcher);
  assert.equal(calls[2].url, 'http://192.168.0.10:8000/v1/chat/completions');
  assert.equal(calls[2].init.headers.Authorization, undefined);
  await askProvider('custom', {model:'meu-modelo', key:'k', baseUrl:'https://servidor.test/v1/chat/completions'}, [{role:'user',text:'Oi'}], fetcher);
  assert.equal(calls[3].url, 'https://servidor.test/v1/chat/completions');
  await assert.rejects(() => askProvider('custom', {model:'m', key:'k', baseUrl:'ftp://invalido'}, [{role:'user',text:'Oi'}], fetcher), /endereço/i);
});

test('capturas de tela seguem para provedores com visão', async () => {
  const img = {mime:'image/jpeg', data:'QUJD'};
  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body); calls.push({url, body});
    return {ok:true, json:async()=>({
      candidates:[{content:{parts:[{text:'vi a tela'}]}}],
      content:[{type:'text', text:'vi a tela'}],
      choices:[{message:{content:'vi a tela'}}],
      output_text:'vi a tela',
      message:{content:'vi a tela'}
    })};
  };
  await askProvider('gemini', {model:'m', key:'k'}, [{role:'user', text:'Veja', images:[img]}], fetcher);
  assert.deepEqual(calls[0].body.contents[0].parts[1], {inline_data:{mime_type:'image/jpeg', data:'QUJD'}});
  await askProvider('claude', {model:'m', key:'k'}, [{role:'user', text:'Veja', images:[img]}], fetcher);
  assert.equal(calls[1].body.messages[0].content[1].source.data, 'QUJD');
  await askProvider('openai', {model:'m', key:'k'}, [{role:'user', text:'Veja', images:[img]}], fetcher);
  assert.equal(calls[2].body.input[0].content[1].type, 'input_image');
  assert.equal(calls[2].body.input[0].content[1].image_url, 'data:image/jpeg;base64,QUJD');
  await askProvider('ollama', {model:'m'}, [{role:'user', text:'Veja', images:[img]}], fetcher);
  assert.deepEqual(calls[3].body.messages[0].images, ['QUJD']);
  await askProvider('gemini', {model:'m', key:'k'}, [{role:'user', text:'Oi'}], fetcher);
  assert.equal(calls[4].body.contents[0].parts.length, 1);
  await askProvider('lmstudio', {model:'m', baseUrl:'http://127.0.0.1:1234/v1'}, [{role:'user', text:'Veja', images:[img]}], fetcher);
  assert.equal(calls[5].body.messages[0].content[1].type, 'image_url');
  assert.equal(calls[5].body.messages[0].content[1].image_url.url, 'data:image/jpeg;base64,QUJD');
});

test('erros do provedor trazem o status e o motivo', async () => {
  await assert.rejects(
    () => askProvider('gemini', {model:'m', key:'ruim'}, [{role:'user',text:'Oi'}], async()=>({ok:false,status:401,json:async()=>({error:{message:'API key not valid'}})})),
    /HTTP 401.*API key not valid/
  );
});

test('projeto, tarefas, arquivos e execução local', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-test-'));
  const server=createApp(dir);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  async function act(type,data={}) {
    const r=await fetch(url+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,...data})});
    const result=await r.json(); assert.equal(r.status,200,JSON.stringify(result)); return result;
  }
  try {
    assert.equal((await fetch(url)).status,200);
    let s=await act('project.create',{name:'Teste'}), id=s.projects[0].id;
    s=await act('task.add',{projectId:id,text:'Criar'});assert.equal(s.projects[0].tasks.length,1);
    s=await act('task.toggle',{projectId:id,id:s.projects[0].tasks[0].id});assert.equal(s.projects[0].tasks[0].done,true);
    s=await act('file.add',{projectId:id,name:'teste.js',data:Buffer.from('console.log(2+3)').toString('base64')});
    const file=s.projects[0].files[0];
    assert.equal((await fetch(url+'/api/file/'+file.id)).status,200);
    s=await act('script.run',{projectId:id,id:file.id});assert.equal(s.execution.output.trim(),'5');
    s=await act('chat.create',{projectId:id});assert.equal(s.chats[0].projectId,id);
    s=await act('project.update',{id,notes:'Contexto'});assert.equal(s.projects[0].notes,'Contexto');
    s=await act('project.delete',{id});assert.equal(s.projects.length,0);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('estado lista todas as IAs e configura conexões sem gravar chaves', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-test-'));
  const server=createApp(dir);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  async function post(payload) {
    const r=await fetch(url+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    return {status:r.status, body:await r.json()};
  }
  async function act(type,data={}) {
    const r=await post({type,...data}); assert.equal(r.status,200,JSON.stringify(r.body)); return r.body;
  }
  try {
    const page = await (await fetch(url)).text();
    assert.match(page, /Atlas IA/);
    assert.ok(page.includes('id="modelBtn"'));
    const js = await (await fetch(url+'/app.js')).text();
    assert.ok(js.includes('Por onde começamos?'));
    const css = await (await fetch(url+'/style.css')).text();
    assert.ok(css.includes('--grad'));

    let s = await (await fetch(url+'/api/state')).json();
    for (const id of ['gemini','openai','claude','grok','deepseek','qwen','mistral','groq','openrouter','perplexity','together','ollama','lmstudio','custom']) {
      assert.ok(s.providers[id], 'provedor ausente: '+id);
    }
    assert.equal(s.providers.gemini.ready, false);
    assert.equal(s.providers.ollama.ready, true);
    assert.equal(s.providers.custom.ready, false);

    s = await act('settings.update',{provider:'deepseek',model:'deepseek-reasoner',key:'segredo-nao-gravar'});
    assert.equal(s.providers.deepseek.ready, true);
    assert.equal(s.providers.deepseek.model, 'deepseek-reasoner');
    assert.equal(s.providers.deepseek.keyInSession, true);
    const onDisk = fs.readFileSync(path.join(dir,'workspace.json'),'utf8');
    assert.ok(!onDisk.includes('segredo-nao-gravar'), 'a chave não deve ser gravada em disco');

    s = await act('settings.update',{provider:'deepseek',key:''});
    assert.equal(s.providers.deepseek.ready, false);

    const badBase = await post({type:'settings.update',provider:'custom',model:'x',baseUrl:'ftp://invalido'});
    assert.equal(badBase.status, 400);
    s = await act('settings.update',{provider:'custom',model:'meu-modelo',baseUrl:'http://127.0.0.1:9999/v1'});
    assert.equal(s.providers.custom.ready, true);
    s = await act('settings.update',{provider:'deepseek',baseUrl:'https://proxy.exemplo/v1'});
    assert.equal(s.providers.deepseek.baseUrl, 'https://proxy.exemplo/v1');

    s = await act('chat.create',{name:'Teste de envio'});
    const chatId = s.chats[0].id;
    const semChave = await post({type:'chat.send',id:chatId,text:'Oi',stage:'auto',providers:['gemini']});
    assert.equal(semChave.status, 400);
    assert.match(semChave.body.error, /Configure Gemini/);
    const imageRuim = await post({type:'chat.send',id:chatId,text:'Veja',stage:'auto',providers:['gemini'],image:{mime:'text/plain',data:'QUJD'}});
    assert.equal(imageRuim.status, 400);
    assert.match(imageRuim.body.error, /Formato de imagem/);
    const semIA = await post({type:'chat.send',id:chatId,text:'Oi',stage:'auto',providers:[]});
    assert.equal(semIA.status, 400);
    assert.match(semIA.body.error, /pelo menos uma IA/);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

import {recommend} from './router.js';
test('roteador gratuito classifica e prepara prompts sem API', () => {
  const r = recommend('Criar um aplicativo em JavaScript');
  assert.equal(r.category,'codigo');
  assert.ok(r.recommendations.some(t=>t.id==='deepseek'));
  assert.equal(r.steps.length,3);
  assert.match(r.steps[1].prompt,/JavaScript/);
  assert.throws(()=>recommend(''),/Descreva/);
});
test('equipe de IAs transmite ordem e entregas entre etapas', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-flow-'));
  const server=createApp(dir); const original=globalThis.fetch;
  const sent=[];
  globalThis.fetch=async (url,opts) => {
    if (String(url).startsWith('https://api.deepseek.com/')) {
      const body=JSON.parse(opts.body); sent.push(body.messages[0].content);
      return {ok:true,json:async()=>({choices:[{message:{content:['ORDEM DE TESTE','ENTREGA DE TESTE','AUDITORIA OK'][sent.length-1]}}]})};
    }
    return original(url,opts);
  };
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const act=async payload => {const r=await original(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});assert.equal(r.status,200);return r.json();};
  try {
    await act({type:'settings.update',provider:'deepseek',key:'teste'});
    const state=await act({type:'chat.create',name:'Equipe'});
    const id=state.chats[0].id;
    const out=await act({type:'chat.send',id,text:'Criar uma pagina',stage:'flow',providers:['deepseek'],routes:{plan:'deepseek',code:'deepseek',review:'deepseek'}});
    assert.equal(sent.length,3);
    assert.match(sent[1],/ORDEM DE TESTE/);
    assert.match(sent[2],/ENTREGA DE TESTE/);
    assert.equal(out.chats[0].messages.filter(m=>m.role==='assistant').length,3);
  } finally {globalThis.fetch=original;await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true});}
});
test('alternancia por limite e etapa do projeto', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-reserva-'));
  const server=createApp(dir), original=globalThis.fetch;let qwenCalls=0;
  globalThis.fetch=async (url,opts)=>{
    if(String(url).startsWith('https://api.deepseek.com/')) return {ok:false,status:429,json:async()=>({error:{message:'limite'}})};
    if(String(url).includes('dashscope-intl.aliyuncs.com')) {qwenCalls++;return {ok:true,json:async()=>({choices:[{message:{content:'reserva OK'}}]})};}
    return original(url,opts);
  };
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const act=async payload=>{const r=await original(base+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});assert.equal(r.status,200);return r.json();};
  try {
    await act({type:'settings.update',provider:'deepseek',key:'teste'});
    await act({type:'settings.update',provider:'qwen',key:'teste'});
    let s=await act({type:'project.create',name:'Atlas'});const pid=s.projects[0].id;
    s=await act({type:'project.phase',id:pid,phase:3});assert.equal(s.projects[0].phase,3);
    s=await act({type:'chat.create',projectId:pid});const id=s.chats[0].id;
    s=await act({type:'chat.send',id,text:'Criar algo',stage:'flow',providers:['deepseek'],routes:{plan:'deepseek',code:'deepseek',review:'deepseek'},fallbacks:['qwen']});
    assert.equal(s.chats[0].messages.filter(m=>m.provider==='qwen').length,3);
    assert.equal(qwenCalls,3);
  } finally {globalThis.fetch=original;await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});

test('interface contem os paineis necessarios da equipe', () => {
  const html=fs.readFileSync(new URL('./index.html',import.meta.url),'utf8');
  const js=fs.readFileSync(new URL('./app.js',import.meta.url),'utf8');
  for(const id of ['tabTeam','teamView','teamDashboard']) assert.ok(html.includes('id="'+id+'"'),id);
  assert.match(js,/function renderTeamDashboard\(\)/);
});

test('recusa pedidos com Host externo', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-test-'));
  const server=createApp(dir);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const { port }=server.address();
  const status=host=>new Promise((resolve,reject)=>{
    http.get({host:'127.0.0.1',port,path:'/api/state',headers:{Host:host}},r=>{r.resume();resolve(r.statusCode);}).on('error',reject);
  });
  try {
    assert.equal(await status('127.0.0.1:'+port),200);
    assert.equal(await status('localhost:'+port),200);
    assert.equal(await status('site-externo.example:'+port),403);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('obra: publica versões da página e desfaz', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-test-'));
  const server=createApp(dir);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  const post=async body=>{const r=await fetch(url+'/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
  try {
    const id=(await post({type:'project.create',name:'Obra'})).body.projects[0].id;
    const read=async s=>(await fetch(url+'/api/file/'+s.projects[0].files[0].id)).text();
    let s=(await post({type:'project.publish',projectId:id,content:'<html>1</html>'})).body;
    s=(await post({type:'project.publish',projectId:id,content:'<html>2</html>'})).body;
    assert.equal(s.projects[0].files.length,1);
    assert.equal(await read(s),'<html>2</html>');
    assert.equal((await post({type:'project.publish',projectId:id,content:'<div>trecho</div>'})).status,400);
    s=(await post({type:'project.undo',projectId:id})).body;
    assert.equal(await read(s),'<html>1</html>');
    s=(await post({type:'project.undo',projectId:id})).body;
    assert.equal(s.projects[0].files.length,0);
    await post({type:'project.delete',id});
    assert.equal(fs.readdirSync(path.join(dir,'arquivos')).length,0);
  } finally {
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
