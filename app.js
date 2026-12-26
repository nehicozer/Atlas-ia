const $ = id => document.getElementById(id);
const labels = { auto: 'Automático', plan: 'Planejar', image: 'Imagens', audio: 'Áudio', code: 'Codar', execute: 'Executar', review: 'Revisar', flow: 'Equipe de IAs' };
const STAGES = ['auto', 'plan', 'image', 'audio', 'code', 'execute', 'review', 'flow'];
const FLOW_STEPS = ['plan', 'code', 'review'];
const APP_NAMES = { chatgpt: 'ChatGPT', claude: 'Claude', copilot: 'Copilot', gemini: 'Gemini', opencode: 'OpenCode' };

let state = { projects: [], chats: [], providers: {}, mediaConfig: {} };
let projectId = null, chatId = null, stage = 'auto', tab = 'team', pending = null;
let attachment = null, imageSource = '';
let chosen = ['gemini'];
let routes = { plan: 'gemini', code: 'gemini', review: 'gemini' };
let fallbacks = [];
let connSelected = null;
let recognition = null, listening = false;

try {
  const prefs = JSON.parse(localStorage.getItem('atlas-prefs') || '{}');
  if (Array.isArray(prefs.chosen) && prefs.chosen.length) chosen = prefs.chosen.filter(id => typeof id === 'string');
  if (prefs.routes && typeof prefs.routes === 'object') routes = { ...routes, ...prefs.routes };
  if (Array.isArray(prefs.fallbacks)) fallbacks = prefs.fallbacks;
} catch {}
function savePrefs() { try { localStorage.setItem('atlas-prefs', JSON.stringify({ chosen, routes, fallbacks })); } catch {} }

/* ---------- Utilidades ---------- */
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function ico(name, cls = '') {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', ('ico ' + cls).trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}
function iconButton(name, title, fn, cls = 'icon-btn') {
  const b = el('button', undefined, cls);
  b.type = 'button'; b.title = title; b.setAttribute('aria-label', title);
  b.append(ico(name)); b.onclick = fn;
  return b;
}
function textButton(text, fn, cls = 'quiet-btn') {
  const b = el('button', text, cls); b.type = 'button'; b.onclick = fn; return b;
}
function input(value = '', placeholder = '') {
  const i = el('input'); i.value = value; i.placeholder = placeholder; return i;
}
function field(label, control) {
  const f = el('label', undefined, 'field');
  f.append(el('span', label), control);
  return f;
}
function formatSize(bytes = 0) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}
let toastTimer;
function toast(message) {
  const t = $('toast'); t.textContent = message; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}
async function act(type, data = {}) {
  let r;
  try {
    r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, ...data }) });
  } catch { throw new Error('Servidor local do Atlas indisponível. Reabra o "Abrir Atlas.bat".'); }
  let out = {};
  try { out = await r.json(); } catch {}
  if (!r.ok) throw new Error(out.error || 'Falha na operação.');
  state = out; return out;
}
async function run(fn) {
  try { return await fn(); } catch (e) { toast(e.message || 'Algo deu errado.'); return undefined; }
}
function currentProject() { return state.projects.find(p => p.id === projectId) || null; }
function currentChat() { return state.chats.find(c => c.id === chatId) || null; }

/* ---------- Texto formatado (blocos de código, negrito, código inline) ---------- */
function inlineRich(parent, text) {
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) parent.append(document.createTextNode(text.slice(last, m.index)));
    const tok = m[0];
    if (tok.startsWith('`')) parent.append(el('code', tok.slice(1, -1)));
    else parent.append(el('strong', tok.slice(2, -2)));
    last = re.lastIndex;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}
function formatRich(parent, text) {
  const parts = String(text ?? '').split('```');
  parts.forEach((part, index) => {
    if (index % 2 === 1) {
      let code = part, lang = '';
      const nl = part.indexOf('\n');
      if (nl > -1 && /^[\w+#.-]*\s*$/.test(part.slice(0, nl))) { lang = part.slice(0, nl).trim(); code = part.slice(nl + 1); }
      code = code.replace(/\n$/, '');
      const block = el('div', undefined, 'code-block'), bar = el('div', undefined, 'code-bar');
      bar.append(el('span', lang || 'código', 'code-lang'));
      bar.append(textButton('Copiar', async () => {
        try { await navigator.clipboard.writeText(code); toast('Código copiado.'); }
        catch { toast('Não foi possível copiar o código.'); }
      }, 'code-copy'));
      const pre = el('pre'); pre.append(el('code', code));
      block.append(bar, pre); parent.append(block);
      return;
    }
    let chunk = part;
    if (index > 0) chunk = chunk.replace(/^\n/, '');
    if (index < parts.length - 1) chunk = chunk.replace(/\n$/, '');
    if (!chunk) return;
    const p = el('div', undefined, 'text-part'); inlineRich(p, chunk); parent.append(p);
  });
}

/* ---------- Navegação lateral ---------- */
function menuIsOpen() { return $('app').classList.contains('menu-open'); }
function openMenu() { $('app').classList.add('menu-open'); }
function closeMenu() { $('app').classList.remove('menu-open'); }
function dismissOnNarrow() { if (window.matchMedia('(max-width: 1040px)').matches) closeMenu(); syncScrim(); }
function openInspector() { $('inspector').classList.add('open'); $('inspector').setAttribute('aria-hidden', 'false'); syncScrim(); }
function closeInspector() { $('inspector').classList.remove('open'); $('inspector').setAttribute('aria-hidden', 'true'); syncScrim(); }
function syncScrim() {
  const narrow = window.matchMedia('(max-width: 1040px)').matches;
  const show = $('inspector').classList.contains('open') || (narrow && menuIsOpen());
  $('scrim').classList.toggle('show', show);
}
function selectProject(id) {
  projectId = id;
  chatId = state.chats.find(c => c.projectId === id)?.id || null;
  closeInspector(); closeMenus(); dismissOnNarrow(); render();
}
function selectChat(id) {
  const c = state.chats.find(x => x.id === id); if (!c) return;
  chatId = id; projectId = c.projectId || null; tab = 'chat';
  closeInspector(); closeMenus(); dismissOnNarrow(); render();
}
function fresh() {
  chatId = null; tab = 'chat'; attachment = null;
  closeInspector(); closeMenus(); dismissOnNarrow(); render(); $('prompt').focus();
}

function renderRailRecents() {
  const box = $('railRecents'); box.replaceChildren();
  for (const c of state.chats.slice(0, 4)) {
    const b = el('button', (c.name || 'C').trim().charAt(0).toUpperCase() || 'C', 'rail-recent' + (c.id === chatId ? ' active' : ''));
    b.type = 'button'; b.title = c.name; b.setAttribute('aria-label', 'Abrir conversa: ' + c.name);
    b.onclick = () => selectChat(c.id);
    box.append(b);
  }
}

function renderNav() {
  const q = $('search').value.toLowerCase().trim();
  const projBox = $('projects'), chatBox = $('chats');
  projBox.replaceChildren(); chatBox.replaceChildren();
  const general = el('button', undefined, 'side-item' + (!projectId && !chatId ? ' active' : ''));
  general.type = 'button'; general.append(ico('spark'), el('span', 'Conversa geral', 'side-item-text'));
  general.onclick = () => { projectId = null; chatId = null; tab = 'chat'; closeInspector(); dismissOnNarrow(); render(); $('prompt').focus(); };
  projBox.append(general);
  for (const p of state.projects.filter(p => p.name.toLowerCase().includes(q))) {
    const b = el('button', undefined, 'side-item' + (p.id === projectId ? ' active' : ''));
    b.type = 'button'; b.title = p.name;
    b.append(ico('folder'), el('span', p.name, 'side-item-text'));
    const count = state.chats.filter(c => c.projectId === p.id).length;
    if (count) b.append(el('small', String(count), 'side-count'));
    b.onclick = () => selectProject(p.id);
    projBox.append(b);
  }
  if (!state.projects.length && !q) projBox.append(el('p', 'Nenhum projeto ainda.', 'side-empty'));

  const chats = state.chats.filter(c => {
    if (!q) return true;
    const p = state.projects.find(p => p.id === c.projectId);
    return c.name.toLowerCase().includes(q) || (p && p.name.toLowerCase().includes(q));
  });
  for (const c of chats) {
    const p = state.projects.find(p => p.id === c.projectId);
    const b = el('button', undefined, 'side-item' + (c.id === chatId ? ' active' : ''));
    b.type = 'button'; b.title = p ? c.name + ' · ' + p.name : c.name;
    b.append(ico('chat', 'ico-sm'), el('span', c.name, 'side-item-text'));
    b.onclick = () => selectChat(c.id);
    chatBox.append(b);
  }
  if (!chats.length) chatBox.append(el('p', q ? 'Nada encontrado.' : 'Nenhuma conversa ainda.', 'side-empty'));
}

/* ---------- Abas e conversa ---------- */
function renderTabs() {
  const inChat = tab === 'chat';
  const inTeam = tab === 'team';
  $('tabTeam').classList.toggle('active',inTeam);$('tabTeam').setAttribute('aria-selected',String(inTeam));
  $('teamView').hidden=!inTeam;
  if(inTeam) renderTeamDashboard();
  $('tabChat').classList.toggle('active', inChat); $('tabChat').setAttribute('aria-selected', String(inChat));
  $('tabTasks').classList.toggle('active', tab === 'tasks'); $('tabTasks').setAttribute('aria-selected', String(tab === 'tasks'));
  $('chatView').hidden = !inChat; $('tasksView').hidden = tab !== 'tasks';
  const p = currentProject(); const open = p ? p.tasks.filter(t => !t.done).length : 0;
  $('taskCount').hidden = !open; $('taskCount').textContent = String(open);
  if (tab === 'tasks') renderTasksView();
}

function messageNode(m, index, c, p) {
  if (m.role === 'user') {
    const wrap = el('div', undefined, 'msg user'), bubble = el('div', undefined, 'user-bubble');
    if (m.imageId) {
      const img = el('img'); img.src = '/api/media/' + m.imageId; img.alt = 'Captura de tela: ' + (m.imageName || 'anexo');
      img.className = 'user-image'; img.loading = 'lazy'; img.title = 'Abrir imagem';
      img.onclick = () => window.open(img.src, '_blank', 'noopener');
      bubble.append(img);
    }
    if (m.text) bubble.append(el('div', m.text, 'msg-text'));
    wrap.append(bubble); return wrap;
  }
  const art = el('article', undefined, 'msg assistant' + (m.error ? ' error' : ''));
  const head = el('div', undefined, 'msg-head'); head.append(ico('spark', 'msg-spark'));
  const by = (state.providers[m.provider]?.name || (m.provider ? m.provider : 'Atlas')) + (m.stage && labels[m.stage] && m.stage !== 'auto' ? ' · ' + labels[m.stage] : '');
  head.append(el('span', by, 'msg-by')); art.append(head);
  if (m.mediaId) {
    if (m.mediaKind === 'audio') {
      const audio = el('audio'); audio.controls = true; audio.preload = 'metadata'; audio.src = '/api/media/' + m.mediaId; art.append(audio);
    } else {
      const img = el('img'); img.src = '/api/media/' + m.mediaId; img.alt = m.text || 'Imagem gerada'; img.className = 'generated-image'; img.loading = 'lazy'; art.append(img);
    }
    const link = el('a', 'Baixar · ' + m.text, 'text-link'); link.href = '/api/file/' + m.mediaId; link.setAttribute('download', m.text || ''); art.append(link);
  } else {
    const body = el('div', undefined, 'msg-body'); formatRich(body, m.text || ''); art.append(body);
    if (!m.error && p && c) {
      art.append(textButton('Salvar no projeto', () => run(async () => {
        const name = window.prompt('Nome do arquivo. O primeiro bloco de código será salvo, se houver.', 'resposta.js');
        if (!name) return;
        await act('artifact.save', { projectId: p.id, chatId: c.id, index, name });
        render(); toast('Arquivo salvo no projeto.');
      }), 'msg-action'));
    }
  }
  return art;
}
function pendingNode() {
  const art = el('div', undefined, 'msg assistant pending');
  const head = el('div', undefined, 'msg-head');
  const waiters = pending?.waiters?.length ? [...new Set(pending.waiters)] : [];
  head.append(ico('spark', 'msg-spark'), el('span', waiters.length ? 'Aguardando ' + waiters.join(' · ') + '…' : 'Aguardando resposta…', 'msg-by'));
  const dots = el('div', undefined, 'typing'); dots.append(el('i'), el('i'), el('i'));
  art.append(head, dots); return art;
}
function renderChat() {
  const c = currentChat(), p = currentProject();
  $('deleteChat').hidden = !c;
  const messages = c?.messages || [];
  const waiting = !!(pending && pending.id === chatId);
  const freshView = !messages.length && !waiting;
  $('chatView').classList.toggle('fresh', freshView);
  const box = $('messages'); box.replaceChildren();
  if (freshView) {
    const hero = el('div', undefined, 'hero'), star = el('div', undefined, 'hero-star');
    star.append(ico('spark'));
    hero.append(star, el('h1', 'Por onde começamos?', 'greeting'));
    box.append(hero); return;
  }
  for (const [index, m] of messages.entries()) box.append(messageNode(m, index, c, p));
  if (waiting) box.append(pendingNode());
  box.scrollTop = box.scrollHeight;
}

/* ---------- Composer ---------- */
function placeholderText() {
  if (stage === 'image') return 'Descreva a imagem que você quer gerar';
  if (stage === 'audio') return 'Escreva o texto que será falado';
  if (stage === 'flow') return 'Descreva o projeto para o fluxo completo';
  if (!chosen.length) return 'Peça ao Atlas';
  if (chosen.length > 1) return 'Peça às ' + chosen.length + ' IAs selecionadas';
  const id = chosen[0], name = state.providers[id]?.name || id;
  if (id === 'custom') return 'Peça à IA personalizada';
  if (id === 'gemini') return 'Peça ao Gemini';
  if (id === 'openai') return 'Peça ao ChatGPT';
  if (id === 'claude') return 'Peça ao Claude';
  return 'Peça ao ' + name;
}
function modelLabel() {
  if (stage !== 'auto') return labels[stage];
  if (!chosen.length) return 'Auto';
  if (chosen.length > 1) return 'Auto · ' + chosen.length + ' IAs';
  return chosen[0] === 'gemini' ? 'Auto' : 'Auto · ' + (state.providers[chosen[0]]?.name || chosen[0]);
}
function refreshComposerMeta() { $('modelBtnLabel').textContent = modelLabel(); $('prompt').placeholder = placeholderText(); }
function updateSendState() {
  const ta = $('prompt'), btn = $('sendBtn'), busy = !!pending;
  const media = stage === 'image' || stage === 'audio';
  const has = media ? !!ta.value.trim() : (!!ta.value.trim() || !!attachment);
  btn.disabled = busy; btn.classList.toggle('busy', busy); btn.classList.toggle('dim', !has && !busy);
  btn.title = media ? 'Gerar' : 'Enviar'; btn.setAttribute('aria-label', btn.title);
}
function autosizePrompt() {
  const ta = $('prompt'); ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight || 34, 220) + 'px';
  updateSendState();
}
function renderComposer() {
  const ta = $('prompt'); ta.placeholder = placeholderText();
  $('modelBtnLabel').textContent = modelLabel();
  const media = stage === 'image' || stage === 'audio';
  const att = $('attachment');
  if (attachment && !media) { att.hidden = false; $('attachmentThumb').src = attachment.previewUrl; }
  else att.hidden = true;
  const mediaBox = $('mediaOptions'); mediaBox.replaceChildren(); mediaBox.hidden = !media;
  if (media) {
    if (stage === 'image') {
      const p = currentProject();
      if (p) {
        const sel = el('select'); sel.id = 'imageSource'; sel.setAttribute('aria-label', 'Imagem de referência');
        const none = el('option', 'Sem imagem de referência'); none.value = ''; sel.append(none);
        for (const f of p.files.filter(f => /\.(png|jpe?g|webp)$/i.test(f.name))) {
          const o = el('option', f.name); o.value = f.id; sel.append(o);
        }
        sel.value = p.files.some(f => f.id === imageSource) ? imageSource : '';
        sel.onchange = () => { imageSource = sel.value; };
        mediaBox.append(sel);
      }
      mediaBox.append(el('p', state.mediaConfig?.image
        ? 'Gerar imagem usa o fluxo do ComfyUI configurado. Escreva a descrição e toque na seta.'
        : 'Importe um fluxo API do ComfyUI em Conexões e modelos para gerar imagens.', 'media-hint'));
    } else {
      mediaBox.append(el('p', 'Gerar áudio usa a voz local do Kokoro (127.0.0.1:8880). Escreva o texto e toque na seta.', 'media-hint'));
    }
  }
  if (!$('modelMenu').hidden) renderModelMenu();
  if (!$('toolsMenu').hidden) renderToolsMenu();
  updateSendState();
}
function closeMenus() {
  $('modelMenu').hidden = true; $('toolsMenu').hidden = true;
  $('modelBtn').setAttribute('aria-expanded', 'false'); $('toolsBtn').setAttribute('aria-expanded', 'false');
}
function toggleToolsMenu() {
  const willOpen = $('toolsMenu').hidden; closeMenus();
  if (!willOpen) return;
  renderToolsMenu(); $('toolsMenu').hidden = false; $('toolsBtn').setAttribute('aria-expanded', 'true');
}
function toggleModelMenu() {
  const willOpen = $('modelMenu').hidden; closeMenus();
  if (!willOpen) return;
  renderModelMenu(); $('modelMenu').hidden = false; $('modelBtn').setAttribute('aria-expanded', 'true');
}
function selectionChanged() { savePrefs(); refreshComposerMeta(); renderModelMenu(); updateSendState(); }
function renderModelMenu() {
  const menu = $('modelMenu'); menu.replaceChildren();
  const entries = Object.entries(state.providers);
  const head = el('div', undefined, 'pop-head');
  head.append(el('strong', 'IAs para esta mensagem'), el('span', chosen.length + ' de ' + entries.length + ' selecionadas', 'muted small-text'));
  menu.append(head);
  const list = el('div', undefined, 'model-list');
  for (const [id, p] of entries) {
    const on = chosen.includes(id);
    const row = el('button', undefined, 'model-row' + (on ? ' on' : '')); row.type = 'button'; row.setAttribute('aria-pressed', String(on));
    row.append(el('span', on ? '✓' : '', 'model-check'));
    const info = el('span', undefined, 'model-info');
    info.append(el('span', p.name, 'model-name'), el('small', p.model || 'modelo não definido', 'model-sub'));
    const statusText = p.ready ? (p.keyInEnv && !p.keyInSession && !p.local ? 'pronta (ambiente)' : 'pronta') : 'sem chave';
    row.append(info, el('span', statusText, 'model-status' + (p.ready ? ' ready' : '')));
    row.onclick = () => {
      if (on) { chosen = chosen.filter(x => x !== id); selectionChanged(); return; }
      if (!p.ready) {
        closeMenus();
        connectionsDialog(id, p.name + ' ainda não está conectada. ' + (p.custom ? 'Informe o endereço, o modelo e, se houver, a chave.' : p.local ? 'Confira o endereço e o modelo do serviço local.' : 'Informe a chave da API para conectá-la.'));
        return;
      }
      chosen = [...chosen, id];
      selectionChanged();
    };
    list.append(row);
  }
  menu.append(list);
  const quick = el('div', undefined, 'pop-quick');
  quick.append(textButton('Selecionar disponíveis', () => {
    chosen = Object.entries(state.providers).filter(([, p]) => p.ready).map(([id]) => id);
    selectionChanged();
  }, 'mini-link'));
  quick.append(textButton('Limpar', () => { chosen = []; selectionChanged(); }, 'mini-link'));
  quick.append(textButton('Conexões e modelos', () => { closeMenus(); connectionsDialog(); }, 'mini-link'));
  menu.append(quick, el('div', undefined, 'pop-sep'), el('div', 'Modo da resposta', 'pop-label'));
  const modes = el('div', undefined, 'mode-grid');
  for (const id of STAGES) {
    const b = el('button', labels[id], 'mode-chip' + (stage === id ? ' active' : '')); b.type = 'button';
    b.onclick = () => { stage = id; imageSource = ''; closeMenus(); refreshComposerMeta(); renderComposer(); renderChat(); };
    modes.append(b);
  }
  menu.append(modes);
  if (stage === 'flow') {
    menu.append(el('p', 'O coordenador cria ordens, o executor entrega e o auditor revisa. Requer APIs configuradas e pode gerar custos.', 'pop-note'));
    menu.append(textButton('Configurar rotas do fluxo', () => { closeMenus(); connectionsDialog(null, null, 'flow'); }, 'mini-link'));
  } else if (stage === 'image' || stage === 'audio') {
    menu.append(el('p', stage === 'image' ? 'Imagens são geradas pelo ComfyUI local, sem enviar o pedido a uma IA de texto.' : 'O áudio é gerado pelo serviço local Kokoro.', 'pop-note'));
  }
}
function menuItem(iconName, title, subtitle, fn) {
  const b = el('button', undefined, 'menu-item'); b.type = 'button';
  const txt = el('span', undefined, 'menu-item-text');
  txt.append(el('strong', title));
  if (subtitle) txt.append(el('small', subtitle));
  b.append(ico(iconName), txt); b.onclick = fn; return b;
}
function renderToolsMenu() {
  const menu = $('toolsMenu'); menu.replaceChildren();
  const p = currentProject();
  menu.append(menuItem('plus', 'Anexar arquivo ao projeto', p ? 'Textos, imagens e scripts (até 10 MB)' : 'Crie ou selecione um projeto primeiro', () => {
    closeMenus();
    if (!currentProject()) { toast('Crie ou selecione um projeto para anexar arquivos.'); projectDialog(); return; }
    $('filePicker').click();
  }));
  menu.append(menuItem('folder', p ? 'Abrir painel do projeto' : 'Criar novo projeto', p ? p.name : 'Notas, tarefas e arquivos', () => {
    closeMenus(); if (currentProject()) openInspector(); else projectDialog();
  }));
  menu.append(el('div', undefined, 'pop-sep'));
  menu.append(menuItem('sliders', 'Conexões e modelos', 'Chaves de API e modelos de cada IA', () => { closeMenus(); connectionsDialog(); }));
  menu.append(menuItem('apps', 'Central de contas', 'Abrir sites e marcar logins feitos', () => { closeMenus(); accountsHubDialog(); }));
  menu.append(menuItem('spark', 'Sala de trabalho sem API', 'Seis IAs em sequencia, com copia e cola', () => { closeMenus(); teamRoomDialog(); }));
  menu.append(menuItem('spark', 'Roteador inteligente gratuito', 'Recomendar ferramentas e preparar prompts sem API', () => { closeMenus(); smartRouterDialog(); }));
    menu.append(menuItem('spark', 'Catálogo de IAs', 'Todas as IAs disponíveis no Atlas', () => { closeMenus(); catalogDialog(); }));
}

async function shareScreen() {
  if (!navigator.mediaDevices?.getDisplayMedia) { toast('Este navegador não permite compartilhar a tela. Use Chrome ou Edge no computador.'); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false }); }
  catch (e) { toast(e && e.name === 'NotAllowedError' ? 'Compartilhamento de tela cancelado.' : 'Não foi possível capturar a tela.'); return; }
  try {
    const video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = stream;
    await new Promise(resolve => {
      let done = false; const finish = () => { if (!done) { done = true; resolve(); } };
      if (video.readyState >= 2) return finish();
      video.onloadeddata = finish; setTimeout(finish, 2500);
    });
    try { await video.play(); } catch {}
    if (!video.videoWidth) throw new Error('Vídeo sem quadro.');
    const scale = Math.min(1, 1600 / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.86);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13);
    attachment = { name: 'tela-' + stamp + '.jpg', mime: 'image/jpeg', data: url.split(',')[1], previewUrl: url };
    renderComposer(); toast('Tela capturada. Ela será enviada com a próxima mensagem.');
  } catch { toast('Não foi possível capturar a tela.'); }
  finally { stream.getTracks().forEach(t => t.stop()); }
}

function toggleMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Ditado por voz não é suportado neste navegador. Use Chrome ou Edge e permita o microfone.'); return; }
  if (listening) { try { recognition.stop(); } catch {} return; }
  const base = $('prompt').value;
  try {
    recognition = new SR(); recognition.lang = 'pt-BR'; recognition.interimResults = false; recognition.continuous = false; recognition.maxAlternatives = 1;
    recognition.onresult = event => {
      const said = Array.from(event.results).map(r => r[0].transcript).join(' ').trim();
      if (!said) return;
      $('prompt').value = (base ? base.replace(/\s+$/, '') + ' ' : '') + said;
      autosizePrompt(); $('prompt').focus();
    };
    recognition.onerror = event => { if (event.error !== 'aborted' && event.error !== 'no-speech') toast('Não foi possível ouvir o microfone (' + event.error + ').'); };
    recognition.onend = () => { listening = false; $('micBtn').classList.remove('recording'); $('micBtn').setAttribute('aria-pressed', 'false'); };
    recognition.start(); listening = true; $('micBtn').classList.add('recording'); $('micBtn').setAttribute('aria-pressed', 'true');
  } catch { listening = false; $('micBtn').classList.remove('recording'); toast('Não foi possível iniciar o microfone.'); }
}

async function attachFile(file) {
  const p = currentProject();
  if (!p) { toast('Selecione ou crie um projeto para anexar arquivos.'); return; }
  if (!file.size) { toast('Arquivo vazio.'); return; }
  if (file.size > 10 * 1024 * 1024) { toast('Limite de 10 MB por arquivo.'); return; }
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('Falha ao ler o arquivo.')); r.readAsDataURL(file);
  });
  const data = String(dataUrl).split(',')[1] || '';
  await act('file.add', { projectId: p.id, name: file.name, data });
  render(); toast('Arquivo "' + file.name + '" salvo no projeto.');
}

async function send() {
  if (pending) return;
  if (stage === 'image' || stage === 'audio') return generate();
  const ta = $('prompt'), text = ta.value.trim();
  if (!text && !attachment) { toast('Escreva uma mensagem.'); ta.focus(); return; }
  if (stage === 'flow') {
    for (const step of FLOW_STEPS) {
      const id = routes[step] || chosen[0] || 'gemini';
      if (!state.providers[id]?.ready) {
        connectionsDialog(id, 'A IA da etapa "' + labels[step] + '" ainda não está conectada. Configure-a para usar o Fluxo completo.', 'flow');
        return;
      }
    }
  } else {
    if (!chosen.length) { toast('Selecione pelo menos uma IA no botão Auto.'); toggleModelMenu(); return; }
    const missing = chosen.find(id => !state.providers[id]?.ready);
    if (missing) {
      const p = state.providers[missing] || {};
      connectionsDialog(missing, (p.name || missing) + ' ainda não está conectada. ' + (p.custom || p.local ? 'Confira o endereço e o modelo do serviço.' : 'Informe a chave da API para conectá-la.'));
      return;
    }
  }
  const image = attachment ? { name: attachment.name, mime: attachment.mime, data: attachment.data } : undefined;
  const restore = attachment;
  const waiters = stage === 'flow'
    ? FLOW_STEPS.map(step => state.providers[routes[step] || chosen[0] || 'gemini']?.name || 'IA')
    : chosen.map(id => state.providers[id]?.name || id);
  closeMenus();
  await run(async () => {
    if (!chatId) { await act('chat.create', { projectId }); chatId = state.chats[0].id; }
    const id = chatId;
    pending = { id, text, waiters };
    ta.value = ''; attachment = null; autosizePrompt(); render();
    try {
      const payload = { id, text, stage, providers: chosen, routes, fallbacks };
      if (image) payload.image = image;
      await act('chat.send', payload);
    } catch (e) {
      ta.value = text; attachment = restore; autosizePrompt(); throw e;
    } finally { pending = null; render(); }
  });
}

async function generate() {
  if (pending) return;
  const ta = $('prompt'), text = ta.value.trim(), kind = stage;
  if (kind === 'image' && !state.mediaConfig?.image) {
    toast('Importe um fluxo API do ComfyUI em Conexões e modelos.');
    connectionsDialog(null, 'Importe um fluxo API do ComfyUI para gerar imagens.', 'media');
    return;
  }
  if (!text) { toast(kind === 'image' ? 'Descreva a imagem que você quer gerar.' : 'Escreva o texto que será falado.'); ta.focus(); return; }
  const imageId = kind === 'image' ? ($('imageSource')?.value || '') : '';
  closeMenus();
  await run(async () => {
    if (!chatId) { await act('chat.create', { projectId }); chatId = state.chats[0].id; }
    const id = chatId;
    pending = { id, text, waiters: [kind === 'image' ? 'ComfyUI local' : 'Kokoro local'] };
    ta.value = ''; autosizePrompt(); render();
    try { await act('media.generate', { chatId: id, kind, text, imageId }); }
    catch (e) { ta.value = text; autosizePrompt(); throw e; }
    finally { pending = null; render(); }
  });
}

/* ---------- Painel do projeto ---------- */
function panelSection(title) { const s = el('section', undefined, 'panel-section'); s.append(el('h3', title)); return s; }
function taskRow(p, t) {
  const row = el('div', undefined, 'task-row');
  const check = el('input'); check.type = 'checkbox'; check.checked = !!t.done; check.setAttribute('aria-label', 'Concluir: ' + t.text);
  check.onchange = () => run(async () => { await act('task.toggle', { projectId: p.id, id: t.id }); render(); });
  const label = el('label', t.text, 'task-text' + (t.done ? ' done' : ''));
  label.onclick = e => { e.preventDefault(); check.click(); };
  row.append(check, label, iconButton('trash', 'Excluir tarefa', () => run(async () => { await act('task.delete', { projectId: p.id, id: t.id }); render(); })));
  return row;
}
function executeFile(p, f) {
  if (!window.confirm('Executar "' + f.name + '" no seu computador? O código terá acesso aos seus arquivos. Confira o conteúdo antes.')) return;
  run(async () => {
    const result = await act('script.run', { projectId: p.id, id: f.id });
    const b = modal('Resultado da execução', true);
    b.append(el('p', 'Código de saída: ' + result.execution.code, 'muted small-text'), el('pre', result.execution.output || 'Sem saída.', 'exec-output'));
    b.append(dialogButtons(textButton('Fechar', closeDialog, 'quiet-btn')));
  });
}
function fileRow(p, f) {
  const row = el('div', undefined, 'file-row');
  if (/\.(png|jpe?g|webp)$/i.test(f.name)) {
    const thumb = el('img'); thumb.src = '/api/media/' + f.id; thumb.alt = ''; thumb.loading = 'lazy'; thumb.className = 'file-thumb'; row.append(thumb);
  } else {
    row.append(ico(/\.(js|mjs)$/i.test(f.name) ? 'code' : 'file'));
  }
  const link = el('a', undefined, 'file-link'); link.href = '/api/file/' + f.id; link.title = 'Baixar ' + f.name; link.setAttribute('download', f.name);
  link.append(el('span', f.name), el('small', formatSize(f.size), 'file-size'));
  row.append(link);
  const actions = el('div', undefined, 'file-actions');
  if (/\.(js|mjs)$/i.test(f.name)) actions.append(iconButton('play', 'Executar JavaScript', () => executeFile(p, f)));
  actions.append(iconButton('close', 'Excluir arquivo', () => {
    if (window.confirm('Excluir o arquivo "' + f.name + '"?')) run(async () => { await act('file.delete', { projectId: p.id, id: f.id }); render(); toast('Arquivo excluído.'); });
  }));
  row.append(actions);
  return row;
}
function renderInspector() {
  const p = currentProject(), panel = $('projectPanel');
  panel.replaceChildren();
  $('projectTitle').textContent = p?.name || 'Seu espaço';
  if (!p) {
    panel.append(el('p', 'Organize notas, tarefas e arquivos em projetos. Selecione um projeto na barra lateral ou crie um novo.', 'panel-empty'));
    panel.append(textButton('＋ Novo projeto', () => projectDialog(), 'primary-btn'));
    return;
  }
  const notes = panelSection('Notas do projeto');
  const area = el('textarea'); area.rows = 5; area.value = p.notes || ''; area.placeholder = 'Objetivos, contexto e decisões do projeto…'; area.setAttribute('aria-label', 'Notas do projeto');
  const saveNotes = textButton('Salvar notas', () => run(async () => { await act('project.update', { id: p.id, notes: area.value }); toast('Notas salvas.'); }), 'quiet-btn small');
  notes.append(area);
  const notesActions = el('div', undefined, 'panel-actions'); notesActions.append(saveNotes); notes.append(notesActions);
  panel.append(notes);
  const phases = state.phases || ['Problema','Solucao','App funcional','Testes reais','Visual e comercializacao','Otimizacao'];
  const phaseSection = panelSection('Etapa atual do trabalho');
  const phaseSelect = el('select'); phaseSelect.className='phase-select'; phaseSelect.setAttribute('aria-label','Etapa atual');
  phases.forEach((name,i)=>{const opt=el('option', (i+1)+'. '+name);opt.value=String(i);phaseSelect.append(opt);});
  phaseSelect.value=String(p.phase || 0);
  phaseSelect.onchange=()=>run(async()=>{await act('project.phase',{id:p.id,phase:Number(phaseSelect.value)});render();toast('Etapa atualizada.');});
  phaseSection.append(el('p','Acompanhe o progresso do projeto. Avance apenas quando os criterios da etapa forem cumpridos.','muted small-text'),phaseSelect);
  panel.append(phaseSection);

  const tasks = panelSection('Tarefas');
  if (p.tasks.length) { const list = el('div', undefined, 'task-list'); for (const t of p.tasks) list.append(taskRow(p, t)); tasks.append(list); }
  const taskForm = el('div', undefined, 'inline-form');
  const newTask = input('', 'Nova tarefa…'); newTask.setAttribute('aria-label', 'Nova tarefa');
  const addTask = textButton('Adicionar', () => run(async () => {
    if (!newTask.value.trim()) throw new Error('Informe a tarefa.');
    await act('task.add', { projectId: p.id, text: newTask.value }); render();
  }), 'quiet-btn small');
  newTask.onkeydown = e => { if (e.key === 'Enter') addTask.click(); };
  taskForm.append(newTask, addTask); tasks.append(taskForm);
  panel.append(tasks);

  const files = panelSection('Arquivos');
  if (p.files.length) for (const f of p.files) files.append(fileRow(p, f));
  else files.append(el('p', 'Nenhum arquivo ainda.', 'muted small-text'));
  const attachBtn = textButton('＋ Anexar arquivo', () => $('filePicker').click(), 'quiet-btn small');
  const filesActions = el('div', undefined, 'panel-actions'); filesActions.append(attachBtn); files.append(filesActions);
  files.append(el('p', 'Limite de 10 MB por arquivo. Arquivos de texto entram no contexto das IAs.', 'muted small-text'));
  panel.append(files);

  const manage = panelSection('Gerenciar');
  const rename = textButton('Renomear', () => projectDialog(p), 'quiet-btn small');
  const del = textButton('Excluir projeto', () => {
    if (window.confirm('Excluir projeto, conversas e arquivos permanentemente?')) run(async () => {
      await act('project.delete', { id: p.id }); projectId = null; chatId = null; closeInspector(); render(); toast('Projeto excluído.');
    });
  }, 'quiet-btn small danger');
  const actions = el('div', undefined, 'panel-actions'); actions.append(rename, del); manage.append(actions);
  panel.append(manage);
}

function renderTasksView() {
  const p = currentProject(), body = $('tasksBody');
  body.replaceChildren();
  $('tasksTitle').textContent = p ? 'Tarefas · ' + p.name : 'Tarefas';
  $('tasksNewProject').hidden = !!p;
  if (!p) {
    body.append(el('p', 'As tarefas ficam guardadas dentro de um projeto. Escolha um projeto abaixo ou crie um novo.', 'tasks-empty'));
    if (state.projects.length) {
      const grid = el('div', undefined, 'project-cards');
      for (const pr of state.projects) {
        const open = pr.tasks.filter(t => !t.done).length;
        const card = el('button', undefined, 'project-card'); card.type = 'button';
        card.append(ico('folder'), el('strong', pr.name), el('small', open + ' tarefa(s) aberta(s) · ' + pr.files.length + ' arquivo(s)', 'muted small-text'));
        card.onclick = () => { projectId = pr.id; chatId = state.chats.find(c => c.projectId === pr.id)?.id || null; render(); };
        grid.append(card);
      }
      body.append(grid);
    }
    return;
  }
  const card = el('div', undefined, 'tasks-card');
  const total = p.tasks.length, done = p.tasks.filter(t => t.done).length;
  const progress = el('div', undefined, 'progress'), fill = el('i'); fill.style.width = total ? Math.round(done / total * 100) + '%' : '0%'; progress.append(fill);
  card.append(el('p', total ? done + ' de ' + total + ' tarefa(s) concluída(s)' : 'Nenhuma tarefa ainda. Adicione a primeira!', 'muted small-text'), progress);
  if (total) { const list = el('div', undefined, 'task-list'); for (const t of p.tasks) list.append(taskRow(p, t)); card.append(list); }
  const form = el('div', undefined, 'inline-form');
  const ti = input('', 'Nova tarefa…'); ti.id = 'taskInputView'; ti.setAttribute('aria-label', 'Nova tarefa');
  const add = textButton('Adicionar', () => run(async () => {
    if (!ti.value.trim()) throw new Error('Informe a tarefa.');
    await act('task.add', { projectId: p.id, text: ti.value }); render();
    const again = $('taskInputView'); if (again) again.focus();
  }), 'primary-btn');
  ti.onkeydown = e => { if (e.key === 'Enter') add.click(); };
  form.append(ti, add); card.append(form);
  body.append(card);
}

/* ---------- Diálogos ---------- */
function modal(title, wide = false) {
  const body = $('dialogBody');
  body.replaceChildren(); body.className = wide ? 'dialog-wide' : '';
  body.append(el('h2', title));
  if (!$('dialog').open) $('dialog').showModal();
  return body;
}
function closeDialog() { if ($('dialog').open) $('dialog').close(); }
function dialogButtons(...buttons) { const row = el('div', undefined, 'dialog-actions'); for (const b of buttons) row.append(b); return row; }

function projectDialog(existing) {
  const b = modal(existing ? 'Renomear projeto' : 'Novo projeto');
  const name = input(existing?.name || '', 'Ex.: Meu aplicativo');
  name.maxLength = 100;
  b.append(field('Nome do projeto', name));
  const save = textButton('Salvar', () => run(async () => {
    if (!name.value.trim()) throw new Error('Informe um nome para o projeto.');
    if (existing) {
      await act('project.update', { id: existing.id, name: name.value }); toast('Projeto renomeado.');
    } else {
      await act('project.create', { name: name.value });
      projectId = state.projects[0].id; chatId = null; toast('Projeto criado.');
    }
    closeDialog(); render();
    if (tab === 'chat') $('prompt').focus();
  }), 'primary-btn');
  name.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } };
  b.append(dialogButtons(textButton('Cancelar', closeDialog, 'quiet-btn'), save));
  setTimeout(() => name.focus(), 30);
}

function connectionsDialog(providerId, message, section) {
  const b = modal('Conexões e modelos', true);
  const ids = Object.keys(state.providers);
  connSelected = providerId && state.providers[providerId] ? providerId
    : (connSelected && state.providers[connSelected] ? connSelected : ids[0]);
  b.append(el('p', message || 'Conecte todas as suas IAs com chaves de API. As chaves ficam apenas na memória desta sessão; também é possível usar variáveis de ambiente do Windows. Cada IA selecionada no botão Auto responde de forma independente.', 'dialog-note'));
  const layout = el('div', undefined, 'conn-layout');
  const list = el('div', undefined, 'conn-list'); list.setAttribute('role', 'tablist'); list.setAttribute('aria-label', 'Provedores');
  const editor = el('div', undefined, 'conn-editor');
  layout.append(list, editor); b.append(layout);

  const more = el('details', undefined, 'conn-more');
  if (section === 'flow' || section === 'media') more.open = true;
  more.append(el('summary', 'Fluxo completo e mídia local'));
  more.append(el('p', 'Equipe de IAs: Coordenador → Executor → Auditor. Cada etapa recebe o resultado anterior. Requer conexoes API configuradas.', 'flow-hint'));
  const grid = el('div', undefined, 'flow-grid');
  for (const step of FLOW_STEPS) {
    const sel = el('select'); sel.id = 'route-' + step; sel.setAttribute('aria-label', 'IA da etapa ' + labels[step]);
    for (const [id, p] of Object.entries(state.providers)) { const o = el('option', p.name); o.value = id; sel.append(o); }
    sel.value = state.providers[routes[step]] ? routes[step] : ids[0];
    routes[step] = sel.value;
    sel.onchange = () => { routes[step] = sel.value; savePrefs(); };
    grid.append(field(labels[step], sel));
  }
  more.append(grid);
  const wf = el('input'); wf.type = 'file'; wf.accept = '.json'; wf.id = 'workflowFile';
  wf.onchange = () => run(async () => {
    if (!wf.files[0]) return;
    let obj; try { obj = JSON.parse(await wf.files[0].text()); } catch { throw new Error('O arquivo não é um JSON válido.'); }
    await act('media.workflow', { workflow: obj }); toast('Fluxo de imagem do ComfyUI carregado.'); render();
  });
  const mediaWrap = el('div', undefined, 'flow-media');
  mediaWrap.append(field('Fluxo API do ComfyUI (.json)', wf));
  mediaWrap.append(el('p', 'ComfyUI em 127.0.0.1:8188 e Kokoro em 127.0.0.1:8880 precisam estar instalados e em execução. Exporte o fluxo no formato API, use {{prompt}} no texto e, para edição, {{image}} no nome da imagem de entrada. O fluxo de imagem fica salvo em dados/.', 'flow-hint'));
  more.append(mediaWrap);
  b.append(more);
  b.append(dialogButtons(textButton('Fechar', closeDialog, 'quiet-btn')));

  function renderConnList() {
    list.replaceChildren();
    for (const [id, p] of Object.entries(state.providers)) {
      const item = el('button', undefined, 'conn-item' + (id === connSelected ? ' active' : '')); item.type = 'button';
      item.setAttribute('role', 'tab'); item.setAttribute('aria-selected', String(id === connSelected));
      item.append(el('i', undefined, 'dot' + (p.ready ? ' on' : '')));
      const txt = el('span', undefined, 'conn-item-text');
      const sub = p.local ? 'Serviço local' : p.ready ? (p.keyInEnv && !p.keyInSession ? 'Conectada (ambiente)' : 'Conectada') : 'Sem chave';
      txt.append(el('strong', p.name), el('small', sub, 'conn-sub'));
      item.append(txt);
      item.onclick = () => { connSelected = id; renderConnList(); fillEditor(id); };
      list.append(item);
    }
  }

  function fillEditor(id) {
    const p = state.providers[id]; if (!p) return;
    editor.replaceChildren();
    const head = el('div', undefined, 'conn-head');
    head.append(el('h3', p.name), el('span', p.ready ? 'Conectada' : 'Desconectada', 'pill' + (p.ready ? ' on' : '')));
    editor.append(head);
    const statusNote = p.ready
      ? (p.local ? 'Serviço local: não precisa de chave. O modelo precisa estar instalado e o serviço em execução.' : p.keyInEnv && !p.keyInSession ? 'Chave detectada na variável de ambiente ' + p.env + '.' : 'Pronta para responder. Você pode trocar a chave ou o modelo salvando novamente.')
      : (p.custom ? 'Informe o endereço compatível com OpenAI (ex.: http://127.0.0.1:1234/v1) e o nome do modelo.' : p.local ? 'Confira o endereço do serviço local e o nome do modelo instalado.' : 'Informe sua chave de API' + (p.keyInSession ? ' (chave da sessão salva).' : ' para conectar.'));
    editor.append(el('p', statusNote, 'conn-status muted small-text'));

    const modelInput = input(p.model || '', p.custom ? 'Ex.: meu-modelo' : 'Nome do modelo');
    editor.append(field('Modelo', modelInput));

    let baseInput = null;
    if (p.custom || p.local || p.kind === 'openai-chat') {
      baseInput = input(p.baseUrl || '', p.custom ? 'https://servidor/v1' : 'https://…');
      baseInput.inputMode = 'url';
      editor.append(field(p.custom || p.local ? 'Endereço da API (URL)' : 'Endereço da API (opcional — deixe como está para usar o oficial)', baseInput));
      if (p.local) editor.append(el('p', id === 'ollama' ? 'Instale o Ollama, execute "ollama pull ' + (p.model || 'llama3.2') + '" e mantenha o serviço aberto.' : 'Abra o servidor local do LM Studio e carregue um modelo. O nome do modelo é o exibido no servidor.', 'muted small-text'));
    }

    let keyInput = null;
    if (p.kind !== 'ollama') {
      keyInput = input('', p.local || p.custom ? 'Opcional para serviços locais' : 'Cole aqui a chave da API');
      keyInput.type = 'password'; keyInput.autocomplete = 'off'; keyInput.spellcheck = false;
      if (p.keyInSession) keyInput.placeholder = 'Chave salva nesta sessão — deixe em branco para manter';
      editor.append(field(p.local || p.custom ? 'Chave da API (opcional)' : 'Chave da API', keyInput));
      if (p.keyInEnv) editor.append(el('p', 'Variável de ambiente detectada: ' + p.env + '.', 'muted small-text'));
      if (p.keyUrl) {
        const a = el('a', 'Obter chave e documentação ↗', 'text-link small-text'); a.href = p.keyUrl; a.target = '_blank'; a.rel = 'noreferrer';
        editor.append(a, el('br'));
      }
    }

    const save = textButton('Salvar conexão', () => run(async () => {
      const data = { provider: id, model: modelInput.value.trim() };
      if (baseInput) data.baseUrl = baseInput.value.trim();
      if (keyInput && keyInput.value.trim()) data.key = keyInput.value.trim();
      if (!data.model) throw new Error('Informe o nome do modelo.');
      if ((p.custom || p.local) && !data.baseUrl) throw new Error('Informe o endereço da API.');
      if (p.kind !== 'ollama' && !p.local && !p.custom && !data.key && !state.providers[id].ready) throw new Error('Informe a chave da API para conectar ' + p.name + '.');
      await act('settings.update', data);
      toast(state.providers[id].ready ? p.name + ' conectada.' : 'Conexão salva.');
      renderConnList(); fillEditor(id); render();
    }), 'primary-btn');
    const actions = el('div', undefined, 'conn-actions'); actions.append(save);
    if (keyInput && (state.providers[id].keyInSession || state.providers[id].keyInEnv)) {
      const clear = textButton(state.providers[id].keyInSession ? 'Limpar chave da sessão' : 'Limpar chave', () => run(async () => {
        await act('settings.update', { provider: id, key: '' });
        const stillEnv = !!state.providers[id]?.keyInEnv;
        toast('Chave removida desta sessão.' + (stillEnv ? ' A variável de ambiente continua ativa.' : ''));
        renderConnList(); fillEditor(id); render();
      }), 'quiet-btn'); actions.append(clear);
    }
    editor.append(actions);
    const onEnter = e => { if (e.key === 'Enter') { e.preventDefault(); save.click(); } };
    modelInput.onkeydown = onEnter; if (baseInput) baseInput.onkeydown = onEnter; if (keyInput) keyInput.onkeydown = onEnter;
  }
  renderConnList(); fillEditor(connSelected);
}

  async function smartRouterDialog() {
    const b = modal('Roteador inteligente gratuito', true);
    b.append(el('p', 'Descreva sua tarefa. O Atlas recomenda ferramentas usando regras locais, sem consumir creditos de API. Confira os limites de cada servico.', 'dialog-note'));
    const task = el('textarea'); task.value = $('prompt').value; task.rows = 4; task.placeholder = 'Ex.: criar uma landing page para minha loja'; task.className = 'router-task';
    b.append(field('O que voce precisa fazer?', task));
    const result = el('div'); result.setAttribute('aria-live','polite'); b.append(result);
    const go = textButton('Encontrar ferramentas', async () => {
      result.replaceChildren();
      try {
        const response = await fetch('/api/recommend?task=' + encodeURIComponent(task.value));
        const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Falha na recomendacao');
        result.append(el('h3', 'Sugestoes para: ' + data.category, 'router-heading'));
        for (const t of data.recommendations) {
          const row = el('div', undefined, 'router-row');
          const link = el('a', t.name + ' ↗', 'text-link'); link.href = t.url; link.target='_blank'; link.rel='noopener noreferrer';
          row.append(link, el('small', t.access, 'muted')); result.append(row);
        }
        result.append(el('h3', 'Prompts para copiar', 'router-heading'));
        for (const step of data.steps) {
          const box = el('div', undefined, 'router-step');
          box.append(el('strong', step.title), el('p', step.prompt));
          box.append(textButton('Copiar prompt', async () => { try { await navigator.clipboard.writeText(step.prompt); toast('Prompt copiado.'); } catch { toast('Nao foi possivel copiar. Selecione o texto manualmente.'); } }, 'quiet-btn small'));
          result.append(box);
        }
      } catch(e) { result.append(el('p', e.message, 'muted')); }
    }, 'primary-btn');
    b.append(dialogButtons(textButton('Fechar',closeDialog,'quiet-btn'),go));
    task.focus();
  }
const safely=fn=>run(fn); // dentro da prévia, "run" é o botão Rodar
let cameraPlaying=null; // projeto que está rodando na prévia
function renderTeamDashboard() {
  const box=$('teamDashboard');if(!box)return;box.replaceChildren();
  const obra=projectId,key='atlas-stage-room-'+(obra||'geral');
  let data={};try{data=JSON.parse(localStorage.getItem(key)||'{}');}catch{}
  const outputs=Array.isArray(data.outputs)?data.outputs.slice(0,8):[];
  const persist=()=>{try{localStorage.setItem(key,JSON.stringify({job:job.value,outputs,preview:previewCode.value}));}catch{toast('Armazenamento local indisponivel.');}};
  const layout=el('div',undefined,'command-layout');
  const center=el('section',undefined,'command-center');
  center.append(el('div','COORDENADOR','command-title'),el('small','Central de ordens · etapa 3/6: app funcional','command-subtitle'));
  const job=el('textarea');job.className='command-input';job.rows=3;job.placeholder='Peca ao coordenador: qual trabalho vamos realizar?';job.value=data.job||'';job.addEventListener('input',persist);
  center.append(job,el('p','A ordem de cada IA e preparada aqui. A execucao gratuita usa copiar e colar nos sites oficiais.','muted small-text'));

  // ----- Câmera da obra -----
  const preview=el('section',undefined,'live-preview');
  const option=(value,label)=>{const o=el('option',label);o.value=value;return o;};
  const files=()=>currentProject()?.files||[];
  const pages=()=>files().filter(f=>/\.html?$/i.test(f.name));
  const projectSelect=el('select',undefined,'preview-select');projectSelect.setAttribute('aria-label','Projeto em obra');
  projectSelect.append(option('','Nenhum projeto'),...state.projects.map(p=>option(p.id,p.name)));projectSelect.value=obra||'';
  projectSelect.addEventListener('change',()=>selectProject(projectSelect.value||null));
  const projectBar=el('div',undefined,'preview-controls');
  projectBar.append(el('span','Obra:','preview-label'),projectSelect,textButton('+ Novo',()=>projectDialog(),'team-btn'));
  const previewCode=el('textarea');previewCode.rows=4;previewCode.placeholder='Cole aqui um documento HTML completo';previewCode.value=data.preview||'';
  const manual=el('details',undefined,'preview-manual');manual.append(el('summary','Colar código à mão'),previewCode);
  const version=el('select',undefined,'preview-select preview-version');version.setAttribute('aria-label','O que aparece na tela');
  const sizes={'1920x1080':'Computador 1920×1080','1366x768':'Notebook 1366×768','768x1024':'Tablet 768×1024','390x844':'Celular 390×844'};
  const resolution=el('select',undefined,'preview-select preview-size');resolution.setAttribute('aria-label','Resolução');
  resolution.append(...Object.entries(sizes).map(([v,l])=>option(v,l)));
  let saved='';try{saved=localStorage.getItem('atlas-preview-size')||'';}catch{}
  resolution.value=sizes[saved]?saved:'1366x768';

  const frame=el('iframe');frame.className='preview-frame';frame.setAttribute('sandbox','');frame.title='Previa do projeto';
  // Janela do proprio Atlas, separada da previa do codigo das IAs.
  const inside=window.self!==window.top; // evita um Atlas dentro do outro sem fim
  const live=el('iframe');live.className='preview-live';live.title='Atlas rodando';
  const screen=el('div',undefined,'preview-screen');screen.append(live,frame);
  const fit=()=>{
    const [w,h]=resolution.value.split('x').map(Number),cw=screen.clientWidth,ch=screen.clientHeight;if(!cw||!ch)return;
    const k=Math.min(cw/w,ch/h);
    for(const f of [live,frame]){f.style.width=w+'px';f.style.height=h+'px';f.style.left=(cw-w*k)/2+'px';f.style.top=(ch-h*k)/2+'px';f.style.transform='scale('+k+')';}
  };
  new ResizeObserver(fit).observe(screen);
  resolution.addEventListener('change',()=>{try{localStorage.setItem('atlas-preview-size',resolution.value);}catch{}fit();});

  // Prefere o bloco que traz a pagina completa; trechos so servem para olhar.
  const htmlIn=text=>{const t=String(text||'');const blocks=[...t.matchAll(/```html[^\n]*\n([\s\S]*?)```/gi)].map(m=>m[1]);const full=blocks.filter(b=>/<\/html>/i.test(b)).pop();if(full)return full;const page=t.match(/(<!doctype html|<html[\s>])[\s\S]*<\/html>/i);return page?page[0]:blocks.pop()||'';};
  // Junta no HTML os arquivos .css e .js salvos no mesmo projeto.
  const projectPage=async name=>{
    const read=async f=>{const r=await fetch('/api/file/'+f.id);if(!r.ok)throw new Error();return r.text();};
    const page=pages().find(f=>f.name===name);if(!page)return '';
    let html=await read(page);
    for(const f of files()){
      const safe=f.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      if(/\.css$/i.test(f.name)){const re=new RegExp('<link[^>]*href=["\'](?:\\./)?'+safe+'["\'][^>]*>','gi');if(re.test(html)){const css=await read(f);html=html.replace(re,()=>'<style>'+css+'</style>');}}
      if(/\.m?js$/i.test(f.name)){const re=new RegExp('<script[^>]*src=["\'](?:\\./)?'+safe+'["\'][^>]*>\\s*</script>','gi');if(re.test(html)){const js=await read(f);html=html.replace(re,()=>'<script>addEventListener("DOMContentLoaded",()=>{'+js.replace(/<\/script/gi,'<\\/script')+'\n});</script>');}}
    }
    return html;
  };
  // Rodando isolado nao existe localStorage; esta memoria temporaria evita que o projeto quebre.
  const withMemory=code=>{
    const shim='<script>for(const n of ["localStorage","sessionStorage"]){const m=new Map();Object.defineProperty(window,n,{value:{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()}});}</script>';
    const at=code.match(/<head[^>]*>/i)||code.match(/<!doctype[^>]*>/i);
    return at?code.slice(0,at.index+at[0].length)+shim+code.slice(at.index+at[0].length):shim+code;
  };
  // Sem "Rodar" o codigo so aparece. Rodando, fica isolado: sem allow-same-origin nao le os dados do Atlas.
  const where=obra||'geral';
  let playing=cameraPlaying===where,turn=0;
  const setPlaying=v=>{playing=v;cameraPlaying=v?where:null;};
  const play=textButton('▶ Rodar',()=>{setPlaying(!playing);showPreview();},'team-btn');
  const showPreview=async()=>{
    const mine=++turn,value=version.value,atlas=value==='atlas';
    live.hidden=!atlas;frame.hidden=atlas;play.hidden=atlas;play.textContent=playing?'■ Parar':'▶ Rodar';
    if(atlas){if(!live.getAttribute('src'))live.src='/';fit();return;}
    let code='';
    try{code=value===''?previewCode.value:value.startsWith('file:')?await projectPage(value.slice(5)):htmlIn(outputs[Number(value)]);}catch{toast('Não consegui abrir o arquivo do projeto.');}
    if(mine!==turn)return;
    frame.setAttribute('sandbox',playing?'allow-scripts allow-forms allow-modals':'');
    const empty=obra&&value.startsWith('file:')?'Obra vazia. Cole a resposta de uma IA com a página completa.':'Sua prévia aparecerá aqui.';
    frame.srcdoc=code?(playing?withMemory(code):code):'<div style="font-family:Arial;padding:48px;color:#666;text-align:center;font-size:28px">'+empty+'</div>';
    fit();
  };
  const listVersions=prefer=>{
    const current=prefer!==undefined?String(prefer):version.value;
    const names=pages().map(f=>f.name);
    if(obra&&!names.includes('index.html'))names.unshift('index.html');
    const items=[...new Set(names)].map(n=>['file:'+n,'Projeto: '+n]);
    if(!inside)items.push(['atlas','Atlas rodando']);
    items.push(['','Colado por mim']);
    if(typeof roles!=='undefined')roles.forEach((r,i)=>{if(htmlIn(outputs[i]))items.push([String(i),'Versão do '+r[0]]);});
    version.replaceChildren(...items.map(([v,l])=>option(v,l)));
    const fallback=obra?'file:index.html':inside?'':'atlas';
    version.value=items.some(([v])=>v===current)&&(prefer!==undefined||version.dataset.ready)?current:fallback;
    version.dataset.ready='1';
    showPreview();
  };
  version.addEventListener('change',()=>{setPlaying(false);showPreview();});

  // Aplica no projeto a pagina completa que a IA mandou, guardando a versao anterior.
  let projectCode='',queue=Promise.resolve();
  const cameraStatus=el('span','','camera-status');cameraStatus.setAttribute('aria-live','polite');
  const undo=textButton('↩ Desfazer',()=>change('project.undo',{},'Voltou para a versão anterior'),'team-btn');
  const refreshProject=async()=>{
    undo.disabled=!currentProject()?.history?.length;
    try{projectCode=obra?await projectPage('index.html'):'';}catch{projectCode='';}
    update();
  };
  const change=(type,extra,message)=>queue=queue.then(()=>safely(async()=>{
    await act(type,{projectId:obra,...extra});
    cameraStatus.textContent='● '+message+' · '+new Date().toLocaleTimeString('pt-BR');
    renderInspector();await refreshProject();listVersions('file:index.html');
  }));
  const publish=(text,author)=>{
    if(!obra)return false;
    const code=htmlIn(text);
    if(!/<\/html>/i.test(code)){
      if(code||/```(css|js|javascript)/i.test(text))cameraStatus.textContent='⚠ '+author+' mandou só um trecho: nada mudou. Peça a página completa.';
      return false;
    }
    change('project.publish',{content:code},'Obra atualizada por '+author);return true;
  };
  const timers={};
  const later=(id,fn)=>{clearTimeout(timers[id]);timers[id]=setTimeout(fn,500);};
  previewCode.addEventListener('input',()=>{
    persist();
    if(obra){later('manual',()=>publish(previewCode.value,'você'));return;}
    version.value='';setPlaying(false);showPreview();
  });

  const fullscreen=textButton('⛶ Tela cheia',async()=>{
    if(document.fullscreenElement){await document.exitFullscreen();return;}
    if(preview.classList.contains('expanded')){preview.classList.remove('expanded');fullscreen.textContent='⛶ Tela cheia';return;}
    try{await preview.requestFullscreen();}catch{preview.classList.add('expanded');fullscreen.textContent='Sair da tela cheia';}
  },'team-btn');
  preview.addEventListener('fullscreenchange',()=>{fullscreen.textContent=document.fullscreenElement?'Sair da tela cheia':'⛶ Tela cheia';});
  const controls=el('div',undefined,'preview-controls');controls.append(version,resolution);
  const actions=el('div',undefined,'preview-controls');actions.append(play,undo,fullscreen,cameraStatus);
  // Puxando o canto com o mouse a câmera cresce ou diminui, dentro de um limite.
  const grip=el('button','⤡','cam-grip');grip.type='button';grip.title='Arraste para mudar o tamanho (duplo clique volta ao normal)';grip.setAttribute('aria-label','Mudar o tamanho da câmera');
  const MIN=360,START=460;let wanted=START;try{wanted=Number(localStorage.getItem('atlas-cam-width'))||START;}catch{}
  const limit=()=>Math.max(MIN,Math.min(1100,layout.clientWidth-340));
  const size=()=>layout.style.setProperty('--cam',Math.min(limit(),Math.max(MIN,wanted))+'px');
  const resize=v=>{wanted=Math.round(Math.min(limit(),Math.max(MIN,v)));size();try{localStorage.setItem('atlas-cam-width',String(wanted));}catch{}};
  let drag=null;
  grip.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,w:preview.offsetWidth};grip.setPointerCapture(e.pointerId);e.preventDefault();});
  grip.addEventListener('pointermove',e=>{if(!drag)return;const dx=drag.x-e.clientX,dy=(e.clientY-drag.y)*16/9;resize(drag.w+(Math.abs(dx)>Math.abs(dy)?dx:dy));});
  for(const end of ['pointerup','pointercancel'])grip.addEventListener(end,()=>{drag=null;});
  grip.addEventListener('dblclick',()=>resize(START));
  grip.addEventListener('keydown',e=>{const step={ArrowLeft:40,ArrowRight:-40}[e.key];if(step){e.preventDefault();resize(preview.offsetWidth+step);}});
  preview.append(el('h3','CÂMERA DA OBRA'),el('p','Cole a resposta da IA e veja a mudança aqui. Puxe o canto para aumentar.','muted small-text'),controls,screen,actions,manual,grip);
  const chips=el('nav',undefined,'ai-chips');chips.setAttribute('aria-label','Situação das IAs');
  const top=el('div',undefined,'team-top');top.append(projectBar,chips);
  const stage=el('div',undefined,'team-flow');
  const wires=document.createElementNS('http://www.w3.org/2000/svg','svg');wires.setAttribute('class','team-wires');wires.setAttribute('aria-hidden','true');
  layout.append(center,preview);stage.append(layout,wires);box.append(top,stage);size();

  // ----- Equipe -----
  const team=el('section',undefined,'agents-stage');
  team.append(el('h2','I.A. TRABALHANDO JUNTAS'),el('p','8 especialistas · clique em Copiar e abrir, envie na IA e cole a resposta aqui','muted small-text'));
  var roles=[
    ['Gemini','Coordenacao','https://gemini.google.com/','Crie ordens e criterios de aceite.'],
    ['ChatGPT','Planejamento','https://chatgpt.com/','Refine a estrategia e entregue passos concretos.'],
    ['Claude','Revisao','https://claude.ai/','Identifique erros e proponha correcoes.'],
    ['Copilot','Produtividade','https://copilot.microsoft.com/','Organize a entrega e as tarefas.'],
    ['DeepSeek','Programacao','https://chat.deepseek.com/','Implemente a parte tecnica solicitada.'],
    ['Perplexity','Pesquisa','https://www.perplexity.ai/','Pesquise com fontes e indique incertezas.'],
    ['Qwen','Otimizacao','https://chat.qwen.ai/','Otimize o resultado e documente melhorias.'],
    ['Canva','Design','https://www.canva.com/','Crie orientacoes visuais e de apresentacao.']
  ];
  const cards=el('div',undefined,'agents-row');
  const views=[];
  // Se a propria ordem for colada no lugar da resposta, ela nao conta como respondida.
  const isOrder=i=>(outputs[i]||'').trimStart().startsWith('Voce e '+roles[i][0]+' (');
  const answered=i=>!!(outputs[i]||'').trim()&&!isOrder(i);
  const orderFor=i=>{
    const [name,role,,instruction]=roles[i];
    let text='Voce e '+name+' ('+role+'). '+instruction+'\nPEDIDO: '+(job.value.trim()||'[Preencha o coordenador]');
    if(obra){
      text+='\nPROJETO: '+(currentProject()?.name||'')+'\nREGRA: se mudar o app, devolva a pagina COMPLETA em um unico arquivo HTML (CSS e JavaScript dentro), num bloco ```html, de <!DOCTYPE html> ate </html>. Nunca mande so trechos.';
      text+=projectCode?'\nCODIGO ATUAL DO PROJETO:\n```html\n'+projectCode+'\n```':'\nO projeto ainda esta vazio.';
    }
    if(i){
      let previous=answered(i-1)?outputs[i-1]:'[Cole a resposta da IA anterior]';
      if(obra)previous=previous.replace(/```html[\s\S]*?```|(<!doctype html|<html[\s>])[\s\S]*<\/html>/gi,'[codigo desta resposta omitido]');
      text+='\nRESULTADO ANTERIOR:\n'+previous;
    }
    return text;
  };
  const progress=el('strong',undefined,'team-progress');progress.setAttribute('aria-live','polite');
  const update=()=>{
    const next=roles.findIndex((_,i)=>!answered(i));
    const total=roles.filter((_,i)=>answered(i)).length;
    chips.querySelectorAll('button').forEach((chip,i)=>{chip.className='ai-chip agent-color-'+i+(isOrder(i)?' warn':answered(i)?' done':i===next?' next':'');chip.title=roles[i][0]+': '+(isOrder(i)?'colou a ordem':answered(i)?'respondida':'pendente');});
    progress.textContent=total+' de '+roles.length+' respondidas'+(next<0?' · equipe completa':' · próxima: '+roles[next][0]);
    views.forEach(({card,order,status},i)=>{
      order.value=orderFor(i);
      status.textContent=isOrder(i)?'⚠ Você colou a ordem, não a resposta':answered(i)?'✓ Respondida':'Pendente';
      status.className='agent-status'+(isOrder(i)?' warn':answered(i)?' done':'');
      card.classList.toggle('next',i===next);
    });
  };
  const copyText=async(text,message)=>{try{await navigator.clipboard.writeText(text);toast(message);return true;}catch{toast('O navegador não deixou copiar. Selecione o texto e use Ctrl+C.');return false;}};
  const copyAll=textButton('Copiar todas as respostas',()=>{
    const done=roles.map((r,i)=>answered(i)?'=== '+r[0]+' ('+r[1]+') ===\n'+outputs[i].trim():'').filter(Boolean);
    if(!done.length){toast('Ainda não há respostas para copiar.');return;}
    const missing=roles.filter((_,i)=>!answered(i)).map(r=>r[0]);
    copyText('PEDIDO: '+(job.value.trim()||'[sem pedido]')+'\n\n'+done.join('\n\n')+(missing.length?'\n\nSEM RESPOSTA: '+missing.join(', '):'')+'\n\nCompare as respostas, aponte concordancias e diferencas e recomende o proximo passo.',done.length+' resposta(s) copiada(s).');
  },'team-btn');
  const reset=textButton('Nova rodada',()=>{
    if(!window.confirm('Apagar as respostas desta rodada? O pedido do coordenador continua.'))return;
    outputs.length=0;views.forEach(v=>v.response.value='');persist();update();listVersions();
  },'team-btn');
  const toolbar=el('div',undefined,'team-toolbar');toolbar.append(progress,copyAll,reset);
  job.addEventListener('input',update);
  roles.forEach(([name,role,url],i)=>{
    const card=el('article',undefined,'agent-card agent-color-'+i);
    card.append(el('span',['Ge','GP','Cl','Co','DS','Px','Qw','Ca'][i],'agent-icon'),el('h3','IA '+(i+1)+' : '+name),el('p',role,'agent-role'));
    const chip=el('button',name,'ai-chip');chip.type='button';
    chip.addEventListener('click',()=>{card.scrollIntoView({behavior:'smooth',block:'center'});card.querySelector('.agent-go').focus({preventScroll:true});});
    chips.append(chip);
    const link=el('a','Só abrir ↗','agent-link');link.href=url;link.target='_blank';link.rel='noopener noreferrer';card.append(link);
    const status=el('span','Pendente','agent-status');card.append(status);
    const order=el('textarea');order.readOnly=true;order.rows=4;order.setAttribute('aria-label','Ordem para '+name);
    const response=el('textarea');response.rows=4;response.value=outputs[i]||'';response.placeholder='Cole a resposta';response.setAttribute('aria-label','Resposta de '+name);
    const seeOrder=el('details',undefined,'agent-order');seeOrder.append(el('summary','Ver ordem'),order);
    card.append(textButton('Copiar e abrir',()=>{
      // Copia e abre no mesmo clique, antes de qualquer espera, para o navegador nao bloquear a aba.
      update();const copying=copyText(order.value,'Ordem copiada. No '+name+', aperte Ctrl+V e Enter.');
      window.open(url,'_blank','noopener,noreferrer');return copying;
    },'agent-copy agent-go'));
    card.append(textButton('Só copiar',()=>{update();copyText(order.value,'Ordem copiada para '+name);},'agent-copy'));
    card.append(seeOrder,el('label','Resultado','agent-label'),response);
    response.addEventListener('input',()=>{
      outputs[i]=response.value;persist();update();
      if(isOrder(i))return;
      if(obra)later(i,()=>{if(!publish(response.value,name))listVersions();});
      else{const has=htmlIn(response.value);if(has)setPlaying(false);listVersions(has?i:undefined);}
    });
    views.push({card,order,status,response});
    cards.append(card);
  });
  team.append(cards,toolbar);stage.insertBefore(team,wires);update();listVersions();refreshProject();
  // Linhas do coordenador até cada IA (só quando os 8 cartões cabem em uma fileira).
  const draw=()=>{
    wires.replaceChildren();if(!stage.clientWidth||!views.length)return;
    if(views.some(v=>v.card.offsetTop!==views[0].card.offsetTop))return;
    const base=stage.getBoundingClientRect(),from=job.getBoundingClientRect();
    const x=from.left+from.width/2-base.left,y=center.getBoundingClientRect().bottom-base.top+2;
    views.forEach(({card},i)=>{
      const to=card.getBoundingClientRect(),cx=to.left+to.width/2-base.left,cy=to.top-base.top,mid=(y+cy)/2;
      const node=(tag,attrs)=>{const n=document.createElementNS(wires.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
      const g=node('g',{class:'agent-color-'+i});
      g.append(node('path',{d:'M'+(x+(i-3.5)*16)+' '+y+' C '+(x+(i-3.5)*16)+' '+mid+' '+cx+' '+(mid-30)+' '+cx+' '+cy}),node('circle',{cx,cy,r:5}));
      wires.append(g);
    });
  };
  const watch=new ResizeObserver(()=>{size();draw();});watch.observe(stage);watch.observe(layout);watch.observe(center);watch.observe(job);
}
function accountsHubDialog() {
  const b=modal('Central de contas · acesso gratuito',true);
  b.append(el('p','Entre nos sites oficiais usando sua conta Google quando a opcao estiver disponivel. O Atlas nao recebe senha, token ou sessao do Google e nao consegue confirmar o login automaticamente. Marque manualmente os acessos que voce concluiu.','dialog-note'));
  const services=[
    ['Gemini','https://gemini.google.com/'],['DeepSeek','https://chat.deepseek.com/'],
    ['Claude','https://claude.ai/'],['ChatGPT','https://chatgpt.com/'],
    ['Qwen','https://chat.qwen.ai/'],['Canva','https://www.canva.com/'],
    ['Perplexity','https://www.perplexity.ai/'],['Microsoft Copilot','https://copilot.microsoft.com/']
  ];
  let done={};try {done=JSON.parse(localStorage.getItem('atlas-login-checklist')||'{}');}catch{}
  const list=el('div',undefined,'account-grid');
  for(const [name,url] of services){
    const row=el('div',undefined,'account-row');
    const link=el('a','Abrir '+name+' ↗','text-link');link.href=url;link.target='_blank';link.rel='noopener noreferrer';
    const label=el('label',undefined,'account-check');const check=el('input');check.type='checkbox';check.checked=!!done[name];
    check.onchange=()=>{done[name]=check.checked;try{localStorage.setItem('atlas-login-checklist',JSON.stringify(done));}catch{toast('Nao foi possivel salvar a lista.');}};
    label.append(check,el('span','Login feito (marcacao manual)'));row.append(link,label);list.append(row);
  }
  b.append(list,el('p','A mesma conta Google pode ser escolhida nos servicos que oferecem esse metodo. Isso nao conecta as IAs entre si e algumas plataformas podem exigir outro tipo de conta. Nunca cole sua senha no Atlas.','flow-hint'));
  b.append(dialogButtons(textButton('Fechar',closeDialog,'primary-btn')));
}
function teamRoomDialog() {
  const b = modal('Sala de trabalho · sem API', true);
  b.append(el('p','Todas as etapas ficam organizadas no Atlas. Abra a IA em outra aba, copie a ordem, cole a resposta no painel e avance. Sites externos geralmente bloqueiam exibicao dentro de outros aplicativos.','dialog-note'));
  const key = 'atlas-team-room-' + (projectId || 'geral');
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}'); } catch {}
  const job = el('textarea'); job.className='room-job'; job.rows=3; job.placeholder='Descreva o trabalho que sua equipe vai realizar';
  job.value=saved.job || $('prompt').value || '';
  b.append(field('Pedido principal',job));
  const stages = [
    ['Coordenador','Gemini','https://gemini.google.com/','Defina o problema, objetivo, tarefas e criterios de aceite. Distribua ordens claras para os proximos especialistas.'],
    ['Pesquisador','Perplexity','https://www.perplexity.ai/','Pesquise informacoes necessarias, identifique fontes e lacunas. Nao invente referencias.'],
    ['Executor','DeepSeek','https://chat.deepseek.com/','Execute a tarefa de forma concreta. Para codigo, entregue arquivos e orientacoes de teste.'],
    ['Designer','Canva','https://www.canva.com/','Proponha identidade visual, experiencia de uso e materiais de apresentacao.'],
    ['Auditor','Claude','https://claude.ai/','Revise o resultado em relacao ao pedido e aos criterios. Aponte problemas verificaveis.'],
    ['Otimizador','Qwen','https://chat.qwen.ai/','Melhore a solucao considerando clareza, eficiencia, seguranca e proximos passos.']
  ];
  const outputs = Array.isArray(saved.outputs) ? saved.outputs.slice(0,stages.length) : [];
  const save = () => { try { localStorage.setItem(key,JSON.stringify({job:job.value,outputs})); } catch { toast('Nao foi possivel salvar o trabalho neste navegador.'); } };
  job.addEventListener('input',save);
  const grid = el('div',undefined,'room-grid');
  stages.forEach(([role,name,url,instruction],i)=>{
    const card=el('section',undefined,'room-card');
    card.append(el('span','ETAPA '+(i+1)+' DE '+stages.length,'room-number'),el('h3',role),el('p',name,'room-provider'));
    const open=el('a','Abrir '+name+' ↗','room-link');open.href=url;open.target='_blank';open.rel='noopener noreferrer';card.append(open);
    const prompt=el('textarea');prompt.readOnly=true;prompt.rows=7;prompt.className='room-prompt';prompt.setAttribute('aria-label','Ordem para '+name);
    const response=el('textarea');response.rows=7;response.className='room-response';response.placeholder='Cole aqui a resposta do '+name;response.value=outputs[i] || '';response.setAttribute('aria-label','Resposta de '+name);
    const refresh=()=>{
      const previous=i ? (outputs[i-1] || '') : '';
      prompt.value='Voce e '+role+'. '+instruction+'\n\nPEDIDO ORIGINAL:\n'+(job.value.trim() || '[Preencha o pedido principal]')+(i?'\n\nENTREGA DA ETAPA ANTERIOR:\n'+(previous || '[Cole primeiro a resposta da etapa '+i+']'):'');
    };
    card.append(el('label','Ordem para copiar','room-label'),prompt);
    card.append(textButton('Copiar ordem',async()=>{
      refresh();try {await navigator.clipboard.writeText(prompt.value);toast('Ordem copiada para '+name+'.');} catch {prompt.select();toast('Selecione e copie o texto manualmente.');}
    },'quiet-btn small'));
    card.append(el('label','Resultado recebido','room-label'),response);
    response.addEventListener('input',()=>{outputs[i]=response.value;save();grid.querySelectorAll('.room-prompt').forEach((node,j)=>{if(j>i) node.value='Atualize a ordem depois de colar o resultado anterior.';});});
    card.append(el('p',i===0?'Comece por aqui.':'Use a resposta anterior antes de copiar a ordem.','muted small-text'));
    grid.append(card);refresh();
  });
  b.append(grid);
  b.append(dialogButtons(textButton('Limpar respostas',()=>{
    if(!window.confirm('Apagar as respostas desta sala de trabalho?')) return;
    outputs.length=0;save();closeDialog();teamRoomDialog();
  },'quiet-btn'),textButton('Fechar',closeDialog,'primary-btn')));
}

function catalogDialog() {
  const b = modal('Catálogo de IAs', true);
  b.append(el('p', 'Todas as IAs abaixo podem ser conectadas ao Atlas e usadas juntas: selecione várias no botão Auto para receber respostas independentes de cada uma. Chaves ficam apenas na memória desta sessão.', 'dialog-note'));
  const grid = el('div', undefined, 'catalog-grid');
  for (const p of Object.values(state.providers)) {
    const card = el('div', undefined, 'catalog-card');
    card.append(el('strong', p.name));
    card.append(el('small', p.local ? 'Serviço local — não precisa de chave' : p.custom ? 'Qualquer API compatível com OpenAI' : p.keyInEnv ? 'Variável ' + p.env + ' detectada' : 'Variável de ambiente: ' + (p.env || '—'), 'muted small-text'));
    card.append(el('p', 'Modelo padrão: ' + (p.model || 'defina em Conexões e modelos'), 'small-text'));
    if (p.keyUrl) { const a = el('a', 'Chave e documentação ↗', 'text-link small-text'); a.href = p.keyUrl; a.target = '_blank'; a.rel = 'noreferrer'; card.append(a); }
    grid.append(card);
  }
  b.append(grid);
  b.append(el('h3', 'Mídia local (opcional)', 'catalog-title'));
  const media = [
    ['Qwen2.5-Coder — código local via Ollama', 'https://ollama.com/library/qwen2.5-coder'],
    ['FLUX.1 schnell — gerar imagens no ComfyUI', 'https://huggingface.co/black-forest-labs/FLUX.1-schnell'],
    ['Qwen-Image-Edit — editar imagens no ComfyUI', 'https://huggingface.co/Qwen/Qwen-Image-Edit'],
    ['Kokoro — voz local, inclusive em português', 'https://huggingface.co/hexgrad/Kokoro-82M'],
    ['Whisper — transcrição de áudio (sugestão futura)', 'https://github.com/openai/whisper']
  ];
  for (const [name, url] of media) {
    const row = el('div', undefined, 'catalog-row');
    const a = el('a', name + ' ↗', 'text-link small-text'); a.href = url; a.target = '_blank'; a.rel = 'noreferrer';
    row.append(a); b.append(row);
  }
  b.append(el('p', 'Os modelos de imagem e voz não são instalados automaticamente. Verifique requisitos, licenças e custos de cada serviço.', 'flow-hint'));
  b.append(dialogButtons(textButton('Fechar', closeDialog, 'quiet-btn')));
}

function appsDialog() {
  const b = modal('Aplicativos do Windows');
  b.append(el('p', 'Abra os aplicativos de IA instalados neste computador. As conversas deles continuam nos próprios aplicativos — abrir não conecta o histórico ao Atlas.', 'dialog-note'));
  for (const [id, name] of Object.entries(APP_NAMES)) {
    const btn = textButton('Abrir ' + name, () => run(async () => { await act('app.open', { app: id }); toast('Abrindo ' + name + '…'); }), 'quiet-btn wide');
    btn.style.marginTop = '6px';
    b.append(btn);
  }
  b.append(el('p', 'O Canva é um serviço online. A integração oficial via MCP exige autorização no Canva e não está conectada a este app; o link abaixo apenas abre o site.', 'flow-hint'));
  const canva = el('a', 'Abrir Canva ↗', 'text-link small-text'); canva.href = 'https://www.canva.com/chat'; canva.target = '_blank'; canva.rel = 'noreferrer';
  b.append(canva);
  b.append(dialogButtons(textButton('Fechar', closeDialog, 'quiet-btn')));
}

function upgradeDialog() {
  connectionsDialog(null, 'O Atlas IA é local e gratuito — não há plano pago para assinar. O "upgrade" aqui é conectar mais IAs: adicione chaves de API ou use serviços locais como Ollama e LM Studio.');
}

/* ---------- Render geral e eventos ---------- */
function render() {
  if (projectId && !state.projects.some(p => p.id === projectId)) projectId = null;
  if (chatId && !state.chats.some(c => c.id === chatId)) chatId = null;
  const c = currentChat();
  document.title = c ? c.name + ' · Atlas IA' : 'Atlas IA';
  renderRailRecents(); renderNav(); renderTabs(); renderChat(); renderComposer(); renderInspector();
}

$('menuBtn').onclick = () => { if (menuIsOpen()) closeMenu(); else openMenu(); syncScrim(); };
$('sidebarClose').onclick = () => { closeMenu(); syncScrim(); };
$('scrim').onclick = () => { if ($('inspector').classList.contains('open')) closeInspector(); closeMenu(); syncScrim(); };
$('railSearch').onclick = () => { openMenu(); syncScrim(); $('search').focus(); };
$('search').oninput = renderNav;
$('newChatBtn').onclick = fresh;
$('sideNewChat').onclick = fresh;
$('newProject').onclick = () => projectDialog();
$('tasksNewProject').onclick = () => projectDialog();
$('railApps').onclick = appsDialog;
$('railSettings').onclick = () => { closeMenus(); connectionsDialog(); };
$('apps').onclick = () => { dismissOnNarrow(); appsDialog(); };
$('catalog').onclick = () => { dismissOnNarrow(); catalogDialog(); };
$('settings').onclick = () => { dismissOnNarrow(); connectionsDialog(); };
$('upgradeRail').onclick = upgradeDialog;
$('upgradeBtn').onclick = upgradeDialog;
$('tabChat').onclick = () => { tab = 'chat'; render(); };
$('tabTeam').onclick = () => { tab = 'team'; render(); };
$('tabTasks').onclick = () => { tab = 'tasks'; render(); };
$('deleteChat').onclick = () => {
  if (!chatId) return;
  if (window.confirm('Excluir esta conversa?')) run(async () => { await act('chat.delete', { id: chatId }); chatId = null; render(); toast('Conversa excluída.'); });
};
$('projectToggle').onclick = () => { if ($('inspector').classList.contains('open')) closeInspector(); else openInspector(); };
$('inspectorClose').onclick = closeInspector;
$('scopeBtn').onclick = () => {
  const p = currentProject();
  toast(p ? 'Conversa no projeto "' + p.name + '". Use Projeto para ver notas, tarefas e arquivos.' : 'Conversa geral: não vinculada a projeto. Escolha um projeto na barra lateral para dar contexto às IAs.');
};
$('toolsBtn').onclick = toggleToolsMenu;
$('modelBtn').onclick = toggleModelMenu;
$('screenBtn').onclick = () => { closeMenus(); shareScreen(); };
$('micBtn').onclick = toggleMic;
$('sendBtn').onclick = send;
$('attachmentRemove').onclick = () => { attachment = null; renderComposer(); };
$('prompt').addEventListener('input', autosizePrompt);
$('prompt').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
$('filePicker').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) run(() => attachFile(f)); };
document.addEventListener('click', e => {
  const path = e.composedPath();
  if (!path.some(n => n.classList?.contains('popover') || n.id === 'modelBtn' || n.id === 'toolsBtn')) closeMenus();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('dialog').open) {
    closeMenus();
    if ($('inspector').classList.contains('open')) closeInspector();
  }
});
window.addEventListener('resize', syncScrim);

run(async () => {
  let r;
  try { r = await fetch('/api/state'); } catch { throw new Error('Servidor local do Atlas indisponível. Reabra o "Abrir Atlas.bat".'); }
  if (!r.ok) throw new Error('Não foi possível carregar o estado do Atlas.');
  state = await r.json();
  state.projects ||= []; state.chats ||= []; state.providers ||= {}; state.mediaConfig ||= {};
  const ids = Object.keys(state.providers);
  chosen = chosen.filter(id => state.providers[id]);
  if (!chosen.length) chosen = [state.providers.gemini ? 'gemini' : (ids[0] || 'gemini')];
  for (const step of FLOW_STEPS) if (!state.providers[routes[step]]) routes[step] = state.providers.gemini ? 'gemini' : (ids[0] || 'gemini');
  syncScrim(); render(); autosizePrompt();
});
