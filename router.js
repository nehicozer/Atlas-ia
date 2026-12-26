// Roteamento local e deterministico: nao consome tokens nem envia dados externos.
export const catalog = [
  {id:'deepseek',name:'DeepSeek',url:'https://chat.deepseek.com/',categories:['codigo','analise'],access:'Chat gratuito sujeito a limites; API separada'},
  {id:'gemini',name:'Gemini',url:'https://gemini.google.com/',categories:['pesquisa','texto','analise'],access:'Acesso gratuito sujeito a limites'},
  {id:'claude',name:'Claude',url:'https://claude.ai/',categories:['texto','codigo','analise'],access:'Plano gratuito sujeito a limites'},
  {id:'chatgpt',name:'ChatGPT',url:'https://chatgpt.com/',categories:['texto','codigo','planejamento'],access:'Plano gratuito sujeito a limites'},
  {id:'canva',name:'Canva',url:'https://www.canva.com/',categories:['design','imagem'],access:'Recursos gratuitos e premium'},
  {id:'qwen',name:'Qwen',url:'https://chat.qwen.ai/',categories:['codigo','analise'],access:'Acesso gratuito sujeito a limites'},
  {id:'perplexity',name:'Perplexity',url:'https://www.perplexity.ai/',categories:['pesquisa'],access:'Plano gratuito sujeito a limites'},
  {id:'ollama',name:'Ollama',url:'https://ollama.com/',categories:['codigo','texto','analise'],access:'Execucao local; requer hardware e modelos'},
  {id:'opencode',name:'OpenCode',url:'https://opencode.ai/',categories:['codigo'],access:'Ferramenta; custo depende do provedor/modelo'}
];
const rules = [
  ['codigo', /c[oó]digo|program|site|app|aplicativ|javascript|python|bug|erro|api|software|landing page/i],
  ['design', /design|logo|marca|banner|cartaz|post|apresenta[cç][aã]o|identidade visual/i],
  ['imagem', /imagem|ilustra|foto|desenh|arte visual/i],
  ['pesquisa', /pesquis|fontes|refer[eê]ncias|not[ií]cia|investig|estud/i],
  ['texto', /escrev|texto|email|e-mail|artigo|roteiro|copy|legenda|revis[aã]o textual/i],
  ['analise', /an[aá]lis|dados|planilha|compar|relat[oó]rio/i]
];
export function recommend(input) {
  const task = String(input ?? '').trim().slice(0,3000);
  if (!task) throw new Error('Descreva a tarefa para receber recomendacoes.');
  const matches = rules.filter(([,re])=>re.test(task)).map(([category])=>category);
  const category = matches[0] || 'planejamento';
  const ranking = catalog.map(tool=>({tool,score:tool.categories.includes(category)?3:0})).filter(x=>x.score).slice(0,4);
  if (!ranking.length) ranking.push(...catalog.filter(t=>['chatgpt','gemini'].includes(t.id)).map(tool=>({tool,score:1})));
  return {task,category,method:'regras locais (sem chamada a IA)',recommendations:ranking.map(({tool})=>tool),steps:[
    {title:'Planejar',prompt:`Organize a seguinte tarefa em etapas claras, entregaveis e criterios de qualidade. Nao invente informacoes: ${task}`},
    {title:'Executar',prompt:`Execute a tarefa a seguir. Explique escolhas e entregue um resultado utilizavel. Se faltar informacao, declare suas suposicoes: ${task}`},
    {title:'Revisar',prompt:`Revise criticamente o resultado da tarefa: ${task}. Aponte erros, lacunas e melhorias praticas. Nao afirme ter testado algo que nao testou.`}
  ]};
}
