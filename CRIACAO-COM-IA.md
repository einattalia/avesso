# Laboratório IA

Acesso pelo menu da agência e pela página de cada cliente, sempre com seletor do cliente a ser trabalhado. Ferramentas: planejamento mensal, posts, carrosséis, roteiros, direção visual e revisão de conteúdo.

## Ativação

Escolha entre ChatGPT (OpenAI) e Claude (Anthropic) no campo "IA para esta criação". Configure as conexões desejadas como variáveis Secret de servidor na Vercel e publique novamente:

| Conexão | Chave | Modelo padrão | Substituição opcional |
| --- | --- | --- | --- |
| ChatGPT (OpenAI) | `OPENAI_API_KEY` | `gpt-6-luna` | `OPENAI_TEXT_MODEL` |
| Claude (Anthropic) | `ANTHROPIC_API_KEY` | `claude-sonnet-5-5` | `ANTHROPIC_TEXT_MODEL` |

Cada conexão pode ser ativada independentemente, com cobrança na respectiva conta de API. Nunca use o prefixo NEXT_PUBLIC e nunca salve chaves no Git. A seleção não autoriza fallback: falhas não redirecionam o briefing para o outro fornecedor. "Chave cadastrada" indica presença da chave, não comprova saldo ou validade; faça uma geração para validar a conexão real.

Sem a chave da IA selecionada, a tela informa que a geração está inativa. Preparar/copiar o briefing, editar, salvar versões e enviar para Produção continuam disponíveis. Não há geração simulada.

## Fluxo

1. Selecione o cliente e salve as orientações da marca.
2. Escolha a ferramenta e descreva o pedido.
3. Gere e revise o texto. Anexos e URLs não são lidos automaticamente.
4. Salve versões no histórico interno. Cada salvamento cria uma referência privada na categoria Criação com IA; o histórico existente de referências continua disponível.
5. Envie para Produção. O mecanismo existente de conversão de referência evita duplicar o card da mesma versão. Para enviar uma revisão ao mesmo card, edite o card existente; salvar uma nova versão gera uma referência independente.

O planejamento gera uma proposta textual revisável; não distribui automaticamente as ideias em cards ou no calendário. A exploração visual entrega direção de arte textual, não arquivos de imagem. O designer finaliza as peças antes do fluxo habitual de aprovação.

## Consumo e limites

Somente membros ativos da equipe têm acesso à geração. Contexto limitado a Branding do cliente selecionado; contratos, dados financeiros e anexos não são enviados. Chamadas usam `store:false`, timeout de 50 segundos e até 4.000 tokens de saída. Respostas incompletas e falhas não são apresentadas como sucesso.

O bloqueio de chamadas simultâneas é local à instância; não constitui cota mensal nem limite financeiro global. O teto interno é aplicado pelo controle financeiro descrito ao final. Configure também orçamento/alertas na conta da API; o limite interno não cobre consumo fora do Avesso.

## Avesso AI — piloto da equipe de agentes

O Laboratório IA passa a ter um fluxo colaborativo iniciado pelo botão Executar equipe. Atlas (diagnóstico de contexto), Gaia (estratégia), Luna (conteúdo) e Steve (revisão) executam em sequência, cada um recebendo a missão original e a saída anterior. Se houver falha, o fluxo para e indica a etapa. A seleção do cliente e do provedor é mantida durante a execução.

O piloto usa os endpoints autorizados e as novas tabelas de configuração e consumo, sem n8n e sem pesquisa web. Cada execução pode gerar até quatro chamadas cobradas separadamente pelo provedor. A duração depende do provedor, e a execução exige a página aberta. O resultado final pode ser editado e salvo no histórico privado existente. O envio manual para Produção, se escolhido, mantém o comportamento atual de criar um único card; não cria um calendário nem publica conteúdo.

Os agentes ainda não têm agenda automática, memória independente, acesso a métricas, pesquisa externa, ferramentas próprias ou execução em segundo plano. Antes do uso em produção, validar a chave do provedor, orçamento e permissões em uma prévia com cliente piloto.


## Financeiro > Consumo de IA
Antes de publicar, instale `database/ai-finance-setup.sql` no projeto Supabase correto. O orçamento inicia pausado, com sugestão de R$ 50/mês e câmbio efetivo R$ 6,50/US$ (valor configurável, não cotação em tempo real). Apenas agency_owner, agency_admin ou super_admin ativo na organização configuram ou consultam dados financeiros. Ative a IA explicitamente depois de escolher o orçamento e câmbio; configure também limites/créditos no provedor.
Cada chamada (individual ou de agente) reserva um valor conservador baseado no tamanho UTF-8 do prompt, margem de enquadramento e 4.000 tokens de saída. O banco serializa reservas por organização. O limite mensal global da agência e limites opcionais por cliente/atividade são verificados antes de acessar o provedor. Sem banco, tarifa, ou autorização, a chamada não vai ao provedor.
A liquidação usa tokens informados pelo provedor e tarifa padrão sem descontos de cache, multiplicada pelo câmbio efetivo congelado na chamada. A estimativa pode diferir da fatura (câmbio, cache, impostos, tarifas e consumo externo). Valores incertos permanecem reservados inclusive no próximo mês; não há liberação automática. Após conferir o ID/horário/modelo e os registros da conta de API, o administrador pode conciliar manualmente uma reserva incerta ou parada há mais de 10 minutos. Deve indicar tokens confirmados, justificativa e confirmação; o registro guarda o responsável. Zero é aceitável somente quando não houve cobrança. Uma requisição sem tokens confirmados nunca é contabilizada como zero automaticamente.
O painel sinaliza 50%, 80% e 100% do comprometimento enquanto aberto/atualizado, sem notificações externas. Exibe totais mensais por cliente/atividade e as últimas 100 chamadas (incluindo reservas pendentes). Não cria despesas duplicadas no financeiro operacional nem importa faturas antigas.
Tarifas padrão verificadas em 14/12/2026: GPT-6 Luna 0,10/0,50; GPT-6 Sol e GPT-6.2 Sol 2/10; Claude Sonnet 5.5 2/10 (US$ por milhão de tokens de entrada/saída). Fontes: https://developers.openai.com/api/docs/pricing e https://platform.claude.com/docs/en/models/sonnet-5-5/overview. Modelos não tabelados bloqueiam novas chamadas até revisão do catálogo de tarifas.
Testes: `node --experimental-vm-modules --test tests/ai-finance.test.mjs tests/agent-team.test.mjs tests/ai-creation.test.mjs` e `node tests/database/ai-finance.mjs`.


## Configuração dos agentes
No Laboratório IA > Configuração dos agentes, a equipe pode consultar as missões, responsabilidades e entregas esperadas de Atlas, Gaia, Luna e Steve. Administradores ativos podem personalizar os três campos, restaurar os padrões e salvar para toda a agência. Não há consumo de IA ao configurar. A ordem e os limites técnicos, financeiros, de acesso e de aprovação humana são fixos. O briefing e Branding continuam específicos por cliente. As configurações vêm exclusivamente do banco no servidor; o navegador não pode substituir procedimentos ao gerar conteúdo. Alterações não salvas impedem iniciar a equipe; alteração concorrente da revisão interrompe o fluxo antes da chamada ao provedor, exigindo atualização e nova missão.
A configuração é instalada pelo mesmo script SQL de consumo, ainda não publicado. Teste: `node --experimental-vm-modules --test tests/agent-config.test.mjs`.
