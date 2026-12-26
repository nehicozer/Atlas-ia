# Atlas IA - plano de desenvolvimento

A etapa atual e registrada no painel **Projeto**. Ela nao avanca sozinha: a pessoa responsavel confirma os criterios.

1. **Problema**: definir publico, tarefas mais frequentes, limites de gratuidade e criterios de sucesso. Entrega: escopo do MVP.
2. **Solucao**: desenhar catalogo, roteamento, politica de custo, permissoes e fluxo de agentes. Entrega: especificacao e prototipo.
3. **App funcional**: projetos, chat, conectores opcionais, roteador local e equipe Coordenador > Executor > Auditor. Entrega: fluxo utilizavel.
4. **Testes reais**: validar conexoes autorizadas, falhas 429/402/503, persistencia, UX e recuperacao de erros. Entrega: relatorio de testes.
5. **Visual e comercializacao**: identidade visual, acessibilidade, onboarding, licencas, privacidade e politica de custos. Entrega: versao apresentavel.
6. **Otimizacao**: melhorar latencia, logs, custos, seguranca e manutencao. Entrega: versao estabilizada.

## Alternancia de provedores
No menu **Auto > Equipe de IAs > Conexoes e modelos**, escolha as IAs para Planejar, Codar e Revisar, e marque provedores de reserva conectados.
Se a API retornar HTTP 429, 402 ou 503, o Atlas tenta a proxima reserva. A IA que falhou entra em pausa de 60 segundos nesta sessao. Reservas alternam a ordem a cada chamada.
Isso nao cria creditos nem garante disponibilidade. As cotas nao sao conhecidas pelo Atlas. Nao utilize multiplas contas para contornar limites dos provedores.
A execucao automatica exige APIs validas e pode gerar custos. O roteador local continua gratuito.

## Limitacoes atuais
- Os testes de alternancia usam provedores simulados, nao contas reais.
- Falhas de chave ou configuracao nao disparam troca automatica.
- O fluxo nao executa codigo gerado automaticamente.
- A execucao manual de scripts existente no projeto nao e isolada: rode somente codigo confiavel.
- Nao exponha o servidor local a redes publicas.
