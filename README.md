# Atlas IA

Plataforma de produtividade que reúne várias inteligências artificiais, organizadas por um coordenador central para executar, revisar e otimizar tarefas em conjunto.

Roda localmente no seu computador, sem dependências externas além do Node.js.

## Como usar

1. Instale o [Node.js](https://nodejs.org/) 18 ou superior.
2. Baixe o projeto (**Code > Download ZIP**) e extraia em uma pasta.
3. No Windows, abra `Abrir-Atlas.bat`. Em outros sistemas, rode `npm start`.
4. Acesse <http://127.0.0.1:4317>.

## O que ele faz

| Recurso | Como funciona | Precisa de chave de API? |
| --- | --- | --- |
| **Equipe (8 IAs)** | **Copiar e abrir**, colar na IA e trazer a resposta; há contador e **Copiar todas as respostas** | Não |
| **Câmera da obra** | Escolha o projeto, cole a resposta da IA e a página muda na hora, com **Desfazer**, resoluções, tela cheia e tamanho ajustável com o mouse | Não |
| **Roteador gratuito** | Regras locais sugerem ferramentas e preparam os prompts | Não |
| **Chat** | Envia a mensagem para uma ou mais IAs conectadas | Sim, exceto modelos locais |
| **Equipe de IAs automática** | Coordenador planeja, Executor faz e Auditor revisa | Sim, exceto modelos locais |
| **Projetos** | Notas, tarefas, arquivos e etapas do projeto | Não |
| **Imagem e voz** | Usa ComfyUI e Kokoro instalados no computador | Não |

### Conexões disponíveis

Gemini, ChatGPT, Claude, Grok, DeepSeek, Qwen, Mistral, Groq, OpenRouter, Perplexity, Together, Ollama, LM Studio e APIs compatíveis com o formato da OpenAI.

As APIs são cobradas conforme as regras de cada provedor, mesmo quando o site da IA tem plano gratuito.

Quando um provedor retorna limite ou indisponibilidade (429, 402, 503 ou tempo esgotado), a equipe automática tenta as IAs de reserva configuradas.

## Segurança e privacidade

- Chaves de API digitadas no app ficam só na memória e somem ao fechá-lo. Também podem vir de variáveis de ambiente, como `GEMINI_API_KEY`.
- Projetos e conversas ficam na pasta `dados/`, que não vai para o Git.
- Ao usar uma API, o pedido e o contexto do projeto são enviados ao provedor escolhido.
- A execução de scripts JavaScript **não é isolada**: rode apenas código em que você confia.
- O servidor foi feito para uso local. Não o exponha na internet.

## Desenvolvimento

```bash
npm test
```

| Arquivo | Conteúdo |
| --- | --- |
| `server.js` | Servidor local, conexões com as IAs e dados |
| `app.js`, `index.html`, `style.css` | Interface |
| `router.js` | Roteador local |
| `test.js` | Testes automáticos |

O planejamento está em [PLANO-DO-PROJETO.md](PLANO-DO-PROJETO.md).
