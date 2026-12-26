import { recommend } from './router.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));

// Todas as IAs suportadas. As chaves nunca são gravadas em disco: ficam apenas
// na memória desta sessão (ou em variáveis de ambiente do Windows).
export const providers = {
  gemini: { name: 'Gemini', kind: 'gemini', model: 'gemini-2.5-flash', env: 'GEMINI_API_KEY', vision: true, keyUrl: 'https://aistudio.google.com/apikey' },
  openai: { name: 'ChatGPT', kind: 'openai-responses', model: 'gpt-5-mini', env: 'OPENAI_API_KEY', vision: true, keyUrl: 'https://platform.openai.com/api-keys' },
  claude: { name: 'Claude', kind: 'anthropic', model: 'claude-sonnet-4-5', env: 'ANTHROPIC_API_KEY', vision: true, keyUrl: 'https://console.anthropic.com/settings/keys' },
  grok: { name: 'Grok', kind: 'openai-chat', baseUrl: 'https://api.x.ai/v1', model: 'grok-3-mini', env: 'XAI_API_KEY', keyUrl: 'https://console.x.ai/' },
  deepseek: { name: 'DeepSeek', kind: 'openai-chat', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', env: 'DEEPSEEK_API_KEY', keyUrl: 'https://platform.deepseek.com/api_keys' },
  qwen: { name: 'Qwen', kind: 'openai-chat', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', env: 'DASHSCOPE_API_KEY', keyUrl: 'https://bailian.console.alibabacloud.com/' },
  mistral: { name: 'Mistral', kind: 'openai-chat', baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-small-latest', env: 'MISTRAL_API_KEY', keyUrl: 'https://console.mistral.ai/api-keys' },
  groq: { name: 'Groq', kind: 'openai-chat', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', env: 'GROQ_API_KEY', keyUrl: 'https://console.groq.com/keys' },
  openrouter: { name: 'OpenRouter', kind: 'openai-chat', baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/auto', env: 'OPENROUTER_API_KEY', keyUrl: 'https://openrouter.ai/settings/keys' },
  perplexity: { name: 'Perplexity', kind: 'openai-chat', baseUrl: 'https://api.perplexity.ai', model: 'sonar', env: 'PERPLEXITY_API_KEY', keyUrl: 'https://www.perplexity.ai/settings/api' },
  together: { name: 'Together', kind: 'openai-chat', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', env: 'TOGETHER_API_KEY', keyUrl: 'https://api.together.ai/settings/api-keys' },
  ollama: { name: 'Ollama local', kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'llama3.2', local: true, vision: true, keyUrl: 'https://ollama.com/download' },
  lmstudio: { name: 'LM Studio local', kind: 'openai-chat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model', local: true, vision: true, keyUrl: 'https://lmstudio.ai/' },
  custom: { name: 'Outra IA (compatível)', kind: 'openai-chat', baseUrl: '', model: '', env: 'CUSTOM_AI_API_KEY', custom: true, vision: true, keyUrl: '' }
};

const stages = {
  auto: 'Atue como coordenador do projeto. Organize a resposta de forma simples e indique a próxima etapa quando necessário.',
  plan: 'Planeje o projeto. Defina objetivo, entregas e etapas claras.',
  image: 'Ajude na criação e edição de imagens. Produza uma direção visual e instruções detalhadas para a ferramenta de imagem.',
  audio: 'Ajude a criar áudio. Prepare roteiro, voz e orientações de produção.',
  code: 'Implemente a tarefa de programação solicitada. Forneça código e instruções de execução quando pertinentes.',
  execute: 'Prepare um script JavaScript para executar a tarefa solicitada. Apresente o código em um único bloco e explique seus efeitos antes da execução manual.',
  review: 'Revise o trabalho apresentado. Identifique problemas concretos e proponha correções.'
};

const desktopApps = {
  chatgpt:'OpenAI.Codex_2p2nqsd0c76g0!App',
  claude:'AnthropicPBC.Claude_fnn82j28hfe8t!Claude',
  copilot:'Microsoft.MicrosoftOfficeHub_8wekyb3d8bbwe!Microsoft.MicrosoftOfficeHub',
  gemini:'com.google.gemini.windows',
  opencode:'ai.opencode.desktop'
};

function fail(message) { throw new Error(message); }

function requestFor(id, config, messages) {
  const p = providers[id];
  if (!p) fail('Provedor desconhecido.');
  const model = String(config.model ?? p.model ?? '').trim();
  if (!model) fail('Informe o nome do modelo de ' + p.name + '.');
  const key = String(config.key || '').trim();
  const base = String(config.baseUrl || p.baseUrl || '').trim().replace(/\/+$/, '');
  const withImages = m => Array.isArray(m.images) ? m.images : [];

  if (p.kind === 'gemini') {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
    const body = {
      contents: messages.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }, ...withImages(m).map(img => ({ inline_data: { mime_type: img.mime, data: img.data } }))]
      }))
    };
    return { url, headers: { 'x-goog-api-key': key }, body };
  }
  if (p.kind === 'anthropic') {
    const url = 'https://api.anthropic.com/v1/messages';
    const body = {
      model, max_tokens: 2048,
      messages: messages.map(m => ({
        role: m.role,
        content: withImages(m).length
          ? [{ type: 'text', text: m.text }, ...withImages(m).map(img => ({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } }))]
          : m.text
      }))
    };
    return { url, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body };
  }
  if (p.kind === 'openai-responses') {
    const url = 'https://api.openai.com/v1/responses';
    const body = {
      model,
      input: messages.map(m => withImages(m).length
        ? {
            role: m.role,
            content: [
              { type: m.role === 'assistant' ? 'output_text' : 'input_text', text: m.text },
              ...withImages(m).map(img => ({ type: 'input_image', image_url: 'data:' + img.mime + ';base64,' + img.data }))
            ]
          }
        : { role: m.role, content: m.text })
    };
    return { url, headers: { Authorization: 'Bearer ' + key }, body };
  }
  if (p.kind === 'openai-chat') {
    if (!/^https?:\/\//i.test(base)) fail(p.custom ? 'Configure o endereço da API de ' + p.name + ' em Conexões e modelos.' : 'Endereço da API inválido para ' + p.name + '.');
    const url = /\/chat\/completions$/i.test(base) ? base : base + '/chat/completions';
    const headers = {};
    if (key) headers.Authorization = 'Bearer ' + key;
    if (id === 'openrouter') { headers['HTTP-Referer'] = 'http://127.0.0.1:4317'; headers['X-Title'] = 'Atlas IA'; }
    const body = {
      model,
      messages: messages.map(m => withImages(m).length
        ? { role: m.role, content: [{ type: 'text', text: m.text }, ...withImages(m).map(img => ({ type: 'image_url', image_url: { url: 'data:' + img.mime + ';base64,' + img.data } }))] }
        : { role: m.role, content: m.text })
    };
    return { url, headers, body };
  }
  if (p.kind === 'ollama') {
    if (!/^https?:\/\//i.test(base)) fail('Endereço inválido para ' + p.name + '.');
    const url = base + '/api/chat';
    const body = {
      model, stream: false,
      messages: messages.map(m => ({ role: m.role, content: m.text, ...(withImages(m).length ? { images: withImages(m).map(img => img.data) } : {}) }))
    };
    return { url, headers: {}, body };
  }
  fail('Provedor desconhecido.');
}

function extractText(id, data) {
  const kind = providers[id].kind;
  if (kind === 'gemini') {
    return data.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text || '').join('') || '';
  }
  if (kind === 'anthropic') {
    return data.content?.filter(part => part.type === undefined || part.type === 'text').map(part => part.text || '').join('') || '';
  }
  if (kind === 'openai-responses') {
    if (typeof data.output_text === 'string' && data.output_text) return data.output_text;
    return data.output?.flatMap(o => o.content || []).filter(part => part.type === undefined || part.type === 'text' || part.type === 'output_text').map(part => part.text || '').join('') || '';
  }
  if (kind === 'openai-chat') {
    const content = data.choices?.[0]?.message?.content;
    if (Array.isArray(content)) return content.map(part => part.text || '').join('');
    if (typeof content === 'string' && content) return content;
    return data.choices?.[0]?.text || '';
  }
  if (kind === 'ollama') return data.message?.content || '';
  return '';
}

export async function askProvider(id, config, messages, fetcher = fetch) {
  const request = requestFor(id, config, messages);
  const headers = { 'Content-Type': 'application/json', ...request.headers };
  const response = await fetcher(request.url, {
    method: 'POST', headers, body: JSON.stringify(request.body), signal: AbortSignal.timeout(120000)
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) {
    const raw = data?.error?.message ?? data?.message ?? (typeof data?.error === 'string' ? data.error : data?.error);
    const detail = raw ? ' ' + String(typeof raw === 'string' ? raw : JSON.stringify(raw)).slice(0, 240) : ' Confira o modelo, a conta e a disponibilidade.';
    throw new Error('Falha do provedor (HTTP ' + response.status + ').' + detail);
  }
  const result = extractText(id, data);
  if (!result.trim()) {
    const reason = data.promptFeedback?.blockReason || data.choices?.[0]?.finish_reason || '';
    throw new Error('O provedor não retornou texto.' + (reason ? ' Motivo: ' + reason + '.' : ''));
  }
  return result;
}

function parseImage(input) {
  if (!input || typeof input !== 'object') return null;
  const mime = String(input.mime || '').toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) fail('Formato de imagem não suportado. Use PNG, JPEG ou WebP.');
  const data = String(input.data || '').replace(/^data:[^,]+,/, '');
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length) fail('Imagem vazia.');
  if (bytes.length > 6 * 1024 * 1024) fail('Imagem acima de 6 MB.');
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const raw = path.basename(String(input.name || 'captura.' + ext)).replace(/[\\/:*?"<>|]/g, '-').slice(0, 100) || 'captura.' + ext;
  const name = /\.(png|jpe?g|webp)$/i.test(raw) ? raw : raw + '.' + ext;
  return { name, mime, data: bytes.toString('base64'), bytes };
}

function mimeOf(f) {
  if (f.kind === 'audio') return 'audio/wav';
  const ext = path.extname(f.name || '').toLowerCase();
  return { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.png': 'image/png' }[ext] || 'application/octet-stream';
}

export function createApp(dataDir = path.join(root, 'dados')) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbFile = path.join(dataDir, 'workspace.json');
  const filesDir = path.join(dataDir, 'arquivos');
  fs.mkdirSync(filesDir, { recursive: true });
  let db = fs.existsSync(dbFile) ? JSON.parse(fs.readFileSync(dbFile, 'utf8')) : { projects: [], chats: [] };
  db.projects ||= []; db.chats ||= []; db.media ||= []; db.models ||= {}; db.baseUrls ||= {};

  const configs = {};
  for (const [id, p] of Object.entries(providers)) {
    configs[id] = {
      model: db.models[id] || p.model || '',
      key: '',
      baseUrl: db.baseUrls[id] ?? p.baseUrl ?? ''
    };
  }
  const busy = new Set();
  const phases = ['Problema', 'Solucao', 'App funcional', 'Testes reais', 'Visual e comercializacao', 'Otimizacao'];
  const usage = new Map(); // cooldown por sessao; nao representa saldo real de creditos
  let roundRobin = 0;
  function candidates(primary, pool) {
    const now = Date.now();
    const extras = [...new Set((Array.isArray(pool) ? pool : []).filter(id => Object.hasOwn(providers,id) && providerReady(id) && id !== primary))];
    const rotated = extras.length ? [...extras.slice(roundRobin % extras.length), ...extras.slice(0, roundRobin % extras.length)] : [];
    roundRobin++;
    return [primary,...rotated].filter(id => !usage.has(id) || usage.get(id) <= now);
  }
  async function resilientAsk(primary, pool, makeRequest) {
    const ids = candidates(primary,pool);
    if (!ids.length) fail('Nenhuma IA disponivel agora. Confira as conexoes ou tente um modelo local.');
    let last;
    for (const id of ids) {
      try { return {id,answer:await askProvider(id,providerConfig(id),makeRequest(id))}; }
      catch (e) {
        last=e;
        // Somente indisponibilidade temporaria ou limite: nao alternar por erro de autenticacao/configuracao.
        if (!/HTTP (429|402|503)\b|Tempo de resposta esgotado|timeout/i.test(e.message)) throw e;
        usage.set(id,Date.now()+60000);
      }
    }
    throw last || new Error('Nenhum provedor respondeu.');
  }
  let imageWorkflow = db.imageWorkflow || null;

  function save() {
    const temp = dbFile + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(db, null, 2));
    fs.renameSync(temp, dbFile);
  }
  function envKey(id) {
    const name = providers[id].env;
    return name ? String(process.env[name] || '').trim() : '';
  }
  function keyFor(id) { return configs[id].key || envKey(id); }
  function providerReady(id) {
    const p = providers[id], c = configs[id];
    if (!c.model) return false;
    if (p.custom) return !!c.baseUrl && /^https?:\/\//i.test(c.baseUrl);
    if (p.local) return true;
    return !!keyFor(id);
  }
  function settings() {
    return Object.fromEntries(Object.entries(providers).map(([id, p]) => {
      const c = configs[id];
      return [id, {
        name: p.name, kind: p.kind, model: c.model, baseUrl: c.baseUrl || '',
        ready: providerReady(id), local: !!p.local, custom: !!p.custom,
        env: p.env || '', keyUrl: p.keyUrl || '',
        keyInSession: !!c.key, keyInEnv: !!envKey(id)
      }];
    }));
  }
  function state() { return { ...db, phases, cooldowns: Object.fromEntries([...usage].filter(([,until])=>until>Date.now())), providers: settings(), mediaConfig: { image: !!imageWorkflow } }; }
  function project(id) { return db.projects.find(p => p.id === id) || fail('Projeto não encontrado.'); }
  function chat(id) { return db.chats.find(c => c.id === id) || fail('Conversa não encontrada.'); }
  function title(value) {
    const s = String(value || '').trim().slice(0, 100);
    return s || fail('Informe um nome.');
  }
  function providerConfig(id) {
    return { model: configs[id].model, key: keyFor(id), baseUrl: configs[id].baseUrl || providers[id].baseUrl || '' };
  }
  function missingMessage(id) {
    const p = providers[id];
    if (!configs[id].model) return 'Informe o modelo de ' + p.name + ' em Conexões e modelos.';
    if (p.custom) return 'Informe o endereço da API de ' + p.name + ' em Conexões e modelos.';
    return 'Configure ' + p.name + ': informe a chave da API em Conexões e modelos.';
  }
  async function action(a) {
    switch (a.type) {
      case 'app.open': {
        if (process.platform !== 'win32' || !Object.hasOwn(desktopApps, a.app)) fail('Aplicativo indisponível.');
        const child = spawn('explorer.exe', ['shell:AppsFolder\\' + desktopApps[a.app]], { detached: true, stdio: 'ignore' });
        child.on('error', () => {}); child.unref(); break;
      }
      case 'project.create': {
        const p = { id: randomUUID(), name: title(a.name), notes: '', tasks: [], files: [], phase: 0, created: Date.now() };
        db.projects.unshift(p); save(); break;
      }
      case 'project.update': {
        const p = project(a.id);
        if (a.name !== undefined) p.name = title(a.name);
        if (a.notes !== undefined) p.notes = String(a.notes).slice(0, 100000);
        save(); break;
      }
      case 'project.phase': {
        const p = project(a.id), n = Number(a.phase);
        if (!Number.isInteger(n) || n < 0 || n >= phases.length) fail('Etapa invalida.');
        p.phase = n; save(); break;
      }
      case 'project.delete': {
        const p = project(a.id);
        if (db.chats.some(c => c.projectId === p.id && busy.has(c.id))) fail('Aguarde a resposta em andamento.');
        db.projects = db.projects.filter(x => x.id !== p.id);
        db.chats = db.chats.filter(c => c.projectId !== p.id);
        for (const f of [...p.files, ...(p.history || []).filter(Boolean)]) fs.rmSync(path.join(filesDir, f.id), { force: true });
        db.media = db.media.filter(f => !p.files.some(x => x.id === f.id));
        save(); break;
      }
      case 'task.add': {
        project(a.projectId).tasks.push({ id: randomUUID(), text: title(a.text), done: false }); save(); break;
      }
      case 'task.toggle': {
        const t = project(a.projectId).tasks.find(t => t.id === a.id) || fail('Tarefa não encontrada.');
        t.done = !t.done; save(); break;
      }
      case 'task.delete': {
        const p = project(a.projectId); p.tasks = p.tasks.filter(t => t.id !== a.id); save(); break;
      }
      case 'file.add': {
        const p = project(a.projectId);
        const name = path.basename(String(a.name || 'arquivo')).replace(/[\\/:*?"<>|]/g, '-').slice(0, 180) || 'arquivo';
        const bytes = Buffer.from(String(a.data || ''), 'base64');
        if (!bytes.length) fail('Arquivo vazio.');
        if (bytes.length > 10 * 1024 * 1024) fail('Arquivo acima de 10 MB.');
        const f = { id: randomUUID(), name, size: bytes.length };
        fs.writeFileSync(path.join(filesDir, f.id), bytes);
        p.files.push(f); save(); break;
      }
      case 'file.delete': {
        const p = project(a.projectId);
        if (!p.files.some(f => f.id === a.id)) fail('Arquivo não encontrado.');
        p.files = p.files.filter(f => f.id !== a.id);
        db.media = db.media.filter(f => f.id !== a.id);
        fs.rmSync(path.join(filesDir, a.id), { force: true }); save(); break;
      }
      case 'project.publish': {
        // Nova versao da pagina do projeto; a anterior fica guardada para "Desfazer".
        const p = project(a.projectId), content = String(a.content || '');
        if (!/<\/html>/i.test(content)) fail('A página está incompleta.');
        const size = Buffer.byteLength(content);
        if (size > 2 * 1024 * 1024) fail('Página acima de 2 MB.');
        const at = p.files.findIndex(f => f.name.toLowerCase() === 'index.html');
        const old = at < 0 ? null : p.files[at];
        if (old && fs.readFileSync(path.join(filesDir, old.id), 'utf8') === content) break;
        const f = { id: randomUUID(), name: 'index.html', size };
        fs.writeFileSync(path.join(filesDir, f.id), content);
        if (old) p.files[at] = f; else p.files.push(f);
        p.history = [...(p.history || []), old];
        for (const gone of p.history.splice(0, Math.max(0, p.history.length - 20))) if (gone) fs.rmSync(path.join(filesDir, gone.id), { force: true });
        save(); break;
      }
      case 'project.undo': {
        const p = project(a.projectId);
        if (!p.history?.length) fail('Não há versão anterior.');
        const old = p.history.pop();
        const at = p.files.findIndex(f => f.name.toLowerCase() === 'index.html');
        if (at >= 0) fs.rmSync(path.join(filesDir, p.files.splice(at, 1)[0].id), { force: true });
        if (old) p.files.push(old);
        save(); break;
      }
      case 'artifact.save': {
        const p = project(a.projectId), c = chat(a.chatId);
        if (c.projectId !== p.id) fail('Conversa fora deste projeto.');
        const m = c.messages[a.index];
        if (!m || m.role !== 'assistant' || m.error || m.mediaId) fail('Resposta inválida.');
        const name = path.basename(String(a.name || '')).slice(0, 180);
        if (!name) fail('Informe o nome do arquivo.');
        const fence = String.fromCharCode(96).repeat(3);
        const start = m.text.indexOf(fence);
        const line = start < 0 ? -1 : m.text.indexOf('\n', start);
        const end = line < 0 ? -1 : m.text.indexOf(fence, line);
        const content = end < 0 ? m.text : m.text.slice(line + 1, end);
        const f = { id: randomUUID(), name, size: Buffer.byteLength(content) };
        fs.writeFileSync(path.join(filesDir, f.id), content);
        p.files.push(f); save(); break;
      }
      case 'script.run': {
        const p = project(a.projectId), f = p.files.find(f => f.id === a.id);
        if (!f || !/\.(js|mjs)$/i.test(f.name)) fail('Selecione um arquivo JavaScript do projeto.');
        const source = fs.readFileSync(path.join(filesDir, f.id), 'utf8');
        if (source.length > 100000) fail('Script muito grande.');
        const result = await new Promise(resolve => {
          const child = spawn(process.execPath, ['--input-type=module'], { cwd: filesDir, stdio: ['pipe', 'pipe', 'pipe'] });
          let output = '', timedOut = false;
          const timer = setTimeout(() => { timedOut = true; child.kill(); }, 15000);
          const collect = b => { if (output.length < 64000) output += b.toString().slice(0, 64000 - output.length); };
          child.stdout.on('data', collect); child.stderr.on('data', collect);
          child.on('error', e => { clearTimeout(timer); resolve({ output: e.message, code: 1 }); });
          child.on('close', code => { clearTimeout(timer); resolve({ output: output + (timedOut ? '\nTempo esgotado.' : ''), code }); });
          child.stdin.on('error', () => {}); child.stdin.end(source);
        });
        return { ...state(), execution: result };
      }
      case 'chat.create': {
        if (a.projectId) project(a.projectId);
        db.chats.unshift({ id: randomUUID(), projectId: a.projectId || null, name: title(a.name || 'Nova conversa'), messages: [], created: Date.now() });
        save(); break;
      }
      case 'chat.delete': {
        if (busy.has(a.id)) fail('Aguarde a resposta em andamento.');
        chat(a.id); db.chats = db.chats.filter(c => c.id !== a.id); save(); break;
      }
      case 'settings.update': {
        if (!Object.hasOwn(providers, a.provider)) fail('Provedor desconhecido.');
        const id = a.provider, p = providers[id], c = configs[id];
        if (a.model !== undefined) {
          const model = String(a.model).trim().slice(0, 160);
          if (model || p.custom) c.model = model;
        }
        if (a.baseUrl !== undefined) {
          const base = String(a.baseUrl).trim().replace(/\/+$/, '').slice(0, 400);
          if (base && !/^https?:\/\//i.test(base)) fail('Endereço inválido. Use um endereço http:// ou https://.');
          if (!base && (p.custom || p.local)) fail('Informe o endereço da API.');
          c.baseUrl = base;
        }
        if (a.key !== undefined) c.key = String(a.key).trim().slice(0, 600);
        db.models = Object.fromEntries(Object.entries(configs).map(([k, v]) => [k, v.model]));
        db.baseUrls = Object.fromEntries(Object.entries(configs).filter(([, v]) => v.baseUrl).map(([k, v]) => [k, v.baseUrl]));
        save();
        break;
      }
      case 'media.workflow': {
        if (!a.workflow || typeof a.workflow !== 'object' || !JSON.stringify(a.workflow).includes('{{prompt}}'))
          fail('O fluxo API precisa conter {{prompt}} no campo de texto.');
        imageWorkflow = a.workflow; db.imageWorkflow = a.workflow; save(); break;
      }
      case 'media.generate': {
        const c = chat(a.chatId);
        if (busy.has(c.id)) fail('Aguarde a operação em andamento.');
        const prompt = String(a.text || '').trim().slice(0, 30000);
        if (!prompt) fail('Informe o texto.');
        if (!['image', 'audio'].includes(a.kind)) fail('Tipo inválido.');
        if (a.kind === 'image' && !imageWorkflow) fail('Importe um fluxo API do ComfyUI em Conexões.');
        busy.add(c.id);
        try {
          let bytes, ext;
          if (a.kind === 'audio') {
            let r;
            try { r = await fetch('http://127.0.0.1:8880/v1/audio/speech', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ model: 'kokoro', voice: 'pf_dora', input: prompt, response_format: 'wav' }),
              signal: AbortSignal.timeout(120000)
            }); } catch { fail('Serviço de voz local (Kokoro em 127.0.0.1:8880) indisponível.'); }
            if (!r.ok) fail('Kokoro retornou HTTP ' + r.status);
            bytes = Buffer.from(await r.arrayBuffer()); ext = 'wav';
          } else {
            let workflowText = JSON.stringify(imageWorkflow).replaceAll('{{prompt}}', JSON.stringify(prompt).slice(1, -1));
            if (workflowText.includes('{{image}}')) {
              const p = c.projectId && project(c.projectId);
              const f = p && p.files.find(f => f.id === a.imageId);
              if (!f) fail('Selecione uma imagem do projeto para este fluxo.');
              const form = new FormData();
              form.append('image', new Blob([fs.readFileSync(path.join(filesDir, f.id))]), f.name);
              let uploaded;
              try { uploaded = await fetch('http://127.0.0.1:8188/upload/image', { method: 'POST', body: form, signal: AbortSignal.timeout(30000) }); }
              catch { fail('Serviço de imagens local (ComfyUI em 127.0.0.1:8188) indisponível.'); }
              if (!uploaded.ok) fail('Não foi possível enviar a imagem ao ComfyUI.');
              const info = await uploaded.json();
              const imageName = info.subfolder ? info.subfolder + '/' + info.name : info.name;
              workflowText = workflowText.replaceAll('{{image}}', JSON.stringify(imageName).slice(1, -1));
            }
            const workflow = JSON.parse(workflowText);
            let r;
            try { r = await fetch('http://127.0.0.1:8188/prompt', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow }), signal: AbortSignal.timeout(30000)
            }); } catch { fail('Serviço de imagens local (ComfyUI em 127.0.0.1:8188) indisponível.'); }
            if (!r.ok) fail('ComfyUI retornou HTTP ' + r.status);
            const { prompt_id } = await r.json();
            if (!prompt_id) fail('ComfyUI não aceitou o fluxo.');
            let image;
            for (let i = 0; i < 180 && !image; i++) {
              await new Promise(resolve => setTimeout(resolve, 2000));
              const h = await fetch('http://127.0.0.1:8188/history/' + encodeURIComponent(prompt_id), { signal: AbortSignal.timeout(10000) });
              if (!h.ok) continue;
              const entry = (await h.json())[prompt_id];
              if (entry?.status?.status_str === 'error') fail('O fluxo do ComfyUI falhou.');
              image = Object.values(entry?.outputs || {}).flatMap(o => o.images || [])[0];
            }
            if (!image) fail('Tempo de geração de imagem esgotado.');
            const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '', type: image.type || 'output' });
            const out = await fetch('http://127.0.0.1:8188/view?' + query, { signal: AbortSignal.timeout(30000) });
            if (!out.ok) fail('Não foi possível obter a imagem.');
            bytes = Buffer.from(await out.arrayBuffer()); ext = path.extname(image.filename).slice(1).toLowerCase() || 'png';
          }
          const f = { id: randomUUID(), name: a.kind + '-' + Date.now() + '.' + ext, size: bytes.length, kind: a.kind };
          fs.writeFileSync(path.join(filesDir, f.id), bytes);
          db.media.push(f);
          if (c.projectId) project(c.projectId).files.push(f);
          c.messages.push({ role: 'user', text: prompt, time: Date.now() });
          c.messages.push({ role: 'assistant', mediaId: f.id, mediaKind: a.kind, text: f.name, time: Date.now() });
          if (c.name === 'Nova conversa') c.name = prompt.slice(0, 48);
          save();
        } finally { busy.delete(c.id); }
        break;
      }
      case 'chat.send': {
        const c = chat(a.id);
        if (busy.has(c.id)) fail('Aguarde a resposta em andamento.');
        const flow = a.stage === 'flow';
        const flowSteps = ['plan', 'code', 'review'];
        const selected = [...new Set(flow
          ? flowSteps.map(step => a.routes?.[step] || a.providers?.[0]).filter(Boolean)
          : (Array.isArray(a.providers) ? a.providers : []))];
        const validSelected = selected.filter(id => Object.hasOwn(providers, id));
        if (!validSelected.length) fail('Selecione pelo menos uma IA.');
        if (validSelected.length !== selected.length) fail('Provedor desconhecido.');
        if (flow && flowSteps.some(step => !Object.hasOwn(providers, a.routes?.[step] || a.providers?.[0] || ''))) fail('Configure as IAs do fluxo.');
        if (!flow && selected.length !== (Array.isArray(a.providers) ? a.providers.length : 0)) fail('Provedor desconhecido.');
        const imageIn = parseImage(a.image);
        const text = String(a.text || '').trim().slice(0, 30000);
        if (!text && !imageIn) fail('Escreva uma mensagem.');
        for (const id of validSelected) if (!providerReady(id)) fail(missingMessage(id));
        busy.add(c.id);
        try {
          let imagePart = null;
          if (imageIn) {
            const f = { id: randomUUID(), name: imageIn.name, size: imageIn.bytes.length, kind: 'image' };
            fs.writeFileSync(path.join(filesDir, f.id), imageIn.bytes);
            db.media.push(f);
            if (c.projectId) project(c.projectId).files.push(f);
            imagePart = { name: f.name, mime: imageIn.mime, data: imageIn.data };
          }
          const userText = text || 'Veja a captura de tela.';
          c.messages.push({ role: 'user', text: userText, ...(imagePart ? { imageId: db.media[db.media.length - 1].id, imageName: imagePart.name } : {}), time: Date.now() });
          if (c.name === 'Nova conversa') c.name = userText.slice(0, 48);
          save();

          const p = c.projectId ? project(c.projectId) : null;
          let context = p ? 'Projeto: ' + p.name + '\nNotas: ' + p.notes : '';
          if (p) for (const f of p.files) {
            if (/\.(txt|md|csv|json|cs|js|mjs|ts|py|html|css)$/i.test(f.name) && f.size <= 100000) {
              context += '\nArquivo ' + f.name + ':\n' + fs.readFileSync(path.join(filesDir, f.id), 'utf8');
              if (context.length > 40000) break;
            }
          }
          const prior = c.messages.filter(m => !m.error).slice(-30).map(m => ({ role: m.role, text: m.provider ? '[' + providers[m.provider].name + '] ' + m.text : m.text }));
          const stage = Object.hasOwn(stages, a.stage) ? a.stage : 'auto';
          const base = (context ? 'Contexto do projeto:\n' + context.slice(0, 40000) + '\n' : '') + '\nPedido:\n' + userText;
          const askParams = id => ({ model: configs[id].model, key: keyFor(id), baseUrl: configs[id].baseUrl || providers[id].baseUrl || '' });
          const imageNote = imagePart ? '[Captura de tela anexada: ' + imagePart.name + ']' : '';
          function request(textForModel, id) {
            const vision = !!(imagePart && providers[id].vision);
            return {
              role: 'user',
              text: textForModel + (imagePart && !vision ? '\n\n' + imageNote : ''),
              ...(imagePart && vision ? { images: [{ mime: imagePart.mime, data: imagePart.data }] } : {})
            };
          }
          if (flow) {
            // Coordenador delega o plano; executor recebe a ordem; auditor recebe a entrega.
            // Nenhum codigo produzido e executado automaticamente.
            let handoff = '';
            const instructions = {
              plan: 'Voce e o COORDENADOR. Transforme o pedido em uma ordem de trabalho para a proxima IA. Entregue: objetivo, tarefas, criterios de aceite, restricoes e riscos. Nao alegue que executou a tarefa.',
              code: 'Voce e o EXECUTOR. Siga a ordem de trabalho do coordenador abaixo. Entregue o resultado concreto e diga o que nao conseguiu executar ou testar.',
              review: 'Voce e o AUDITOR. Revise a entrega do executor comparando com a ordem do coordenador. Aponte problemas, correcoes e um veredito claro. Nao invente testes.'
            };
            for (const step of flowSteps) {
              const id = a.routes?.[step] || a.providers?.[0];
              const requestText = instructions[step] + '\n\nPedido original:\n' + base + (handoff ? '\n\nEntregas anteriores:\n' + handoff.slice(-24000) : '');
              try {
                const {id: actual,answer} = await resilientAsk(id, a.fallbacks, actualId => [request(requestText, actualId)]);
                c.messages.push({ role: 'assistant', provider: actual, stage: step, text: answer, time: Date.now() });
                handoff += '\n[' + step + ' - ' + providers[actual].name + ']\n' + answer + '\n';
                save();
              } catch (e) {
                c.messages.push({ role: 'assistant', provider: id, stage: step, text: e.message, error: true, time: Date.now() });
                save(); break;
              }
            }
          } else {
            const history = prior.slice(0, -1);
            const replies = await Promise.all(validSelected.map(async id => {
              try { return { role: 'assistant', provider: id, stage, text: await askProvider(id, askParams(id), [...history, request(stages[stage] + '\n' + base, id)]), time: Date.now() }; }
              catch (e) { return { role: 'assistant', provider: id, stage, text: e.name === 'TimeoutError' ? 'Tempo de resposta esgotado.' : e.message, error: true, time: Date.now() }; }
            }));
            c.messages.push(...replies); save();
          }
        } finally { busy.delete(c.id); }
        break;
      }
      default: fail('Ação desconhecida.');
    }
    return state();
  }

  const server = http.createServer(async (req, res) => {
    const json = (code, value) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); };
    // Aceita apenas pedidos feitos ao endereco local: impede que um site externo alcance o Atlas via DNS rebinding.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) return json(403, { error: 'Acesso permitido apenas pelo endereço local.' });
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/api/recommend') { try { return json(200, recommend(url.searchParams.get('task'))); } catch(e) { return json(400,{error:e.message}); } }
        if (req.method === 'GET' && url.pathname === '/api/state') return json(200, state());
      if (req.method === 'POST' && url.pathname === '/api/action') {
        if (!req.headers['content-type']?.startsWith('application/json')) return json(400, { error: 'Formato inválido.' });
        let raw = '';
        for await (const chunk of req) {
          raw += chunk.toString();
          if (raw.length > 15 * 1024 * 1024) return json(413, { error: 'Arquivo muito grande.' });
        }
        return json(200, await action(JSON.parse(raw)));
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/file/')) {
        const id = url.pathname.slice('/api/file/'.length);
        const f = [...db.projects.flatMap(p => p.files), ...db.media].find(f => f.id === id);
        if (!f) return json(404, { error: 'Arquivo não encontrado.' });
        res.writeHead(200, { 'Content-Type': mimeOf(f), 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(f.name) });
        return fs.createReadStream(path.join(filesDir, f.id)).pipe(res);
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/media/')) {
        const id = url.pathname.slice('/api/media/'.length);
        const f = db.media.find(f => f.id === id) || db.projects.flatMap(p => p.files).find(f => f.id === id);
        if (!f) return json(404, { error: 'Mídia não encontrada.' });
        res.writeHead(200, { 'Content-Type': mimeOf(f) });
        return fs.createReadStream(path.join(filesDir, f.id)).pipe(res);
      }
      const assets = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/router.js': ['router.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
      const asset = assets[url.pathname];
      if (req.method !== 'GET' || !asset) return json(404, { error: 'Página não encontrada.' });
      res.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      fs.createReadStream(path.join(root, asset[0])).pipe(res);
    } catch (e) { if (!res.headersSent) json(400, { error: e.message }); else res.end(); }
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4317);
  const server = createApp();
  server.on('error', e => { console.error('Não foi possível iniciar o Atlas:', e.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + port;
    console.log('Atlas IA disponível em ' + url);
    console.log('IAs disponíveis: ' + Object.values(providers).map(p => p.name).join(', '));
    if (process.argv.includes('--open') && process.platform === 'win32') {
      const browser = spawn('explorer.exe', [url], { detached: true, stdio: 'ignore' });
      browser.on('error', () => {}); browser.unref();
    }
  });
}
