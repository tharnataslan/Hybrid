# HYBRID | Protocolo de importação v1.0

**Contrato técnico aprovado conceitualmente em 19/12/2026.** Destinado ao desenvolvimento do importador Hybrid e à futura Skill do Claude. O aplicativo ainda não implementa este contrato.

## 1. Princípios

O Claude planeja; o Hybrid importa, organiza, permite ajustes manuais, registra a execução e acompanha a evolução. O Hybrid não gera prescrições, não chama API de IA e não importa automaticamente histórico, medidas corporais, contas ou dados de execução.

O arquivo é um JSON UTF-8, com datas civis locais ISO AAAA-MM-DD e horários locais HH:mm (24 horas). O esquema formal está em HYBRID_IMPORT_SCHEMA_V1.json e o exemplo em HYBRID_IMPORT_EXEMPLO_V1.json. O exemplo é sintético, não é um plano para ser seguido e possui IDs fictícios de catálogos. Deve passar na validação estrutural, mas ser recusado pelo importador real até que IDs e versões existentes sejam fornecidos.

## 2. Envelope

| Campo | Contrato |
|---|---|
| versao | Obrigatório, fixo "1.0"; versões desconhecidas são rejeitadas. |
| plano_id | Identificador estável do plano, sem informações pessoais. |
| revisao | Inteiro positivo; incrementa para cada correção do mesmo plano. |
| nome | Título legível. |
| periodo | inicio e fim, inclusivos; um intervalo de datas válido, sugerido de até 31 dias por planejamento mensal (importador deve informar o limite aplicado). |
| catalogos | Versão do catálogo de exercícios e/ou da TACO, obrigatórias quando o módulo correspondente estiver presente. |
| modulos | Um ou mais módulos: musculacao, corrida, alimentacao, hidratacao, habitos. Ausência de um módulo significa preservar seu planejamento. |

## 3. Calendário híbrido

Todos os módulos têm:
- **modelos**: fichas de treino, corridas, refeições, metas ou hábitos reutilizáveis; cada objeto tem ID único no módulo.
- **semana**: sete chaves obrigatórias (seg, ter, qua, qui, sex, sab, dom) com listas ordenadas de IDs. Uma lista vazia significa que não há atividades planejadas naquele módulo no dia.
- **excecoes**: mapa de datas específicas para listas ordenadas de IDs. Uma exceção substitui integralmente a lista do dia da semana naquele módulo; não acrescenta itens. Uma lista vazia remove o planejamento daquele módulo somente naquela data. As datas devem estar dentro do período.

Para cada data, usar a exceção quando existir, caso contrário usar a lista do dia da semana. Modelos podem ser compartilhados em várias datas; alterações específicas utilizam novo modelo ou exceção. Descanso é uma lista vazia. Não permitir IDs repetidos na lista de um dia: para realizar algo duas vezes, criar dois modelos com IDs distintos.

Planejamento completo e parcial usam a mesma estrutura. Uma importação parcial inclui somente os módulos que devem mudar. Um módulo explicitamente presente e vazio pode limpar o **planejamento futuro daquele módulo dentro do intervalo**, exigindo destaque na prévia e confirmação. Nunca limpa histórico.

## 4. Módulos

### Musculação
Cada modelo possui nome e lista ordenada de exercícios. Cada ocorrência de exercício tem ID local e exercicio_id do catálogo Hybrid; cada série tem ID local, tipo (aquecimento, feeder, normal, ate_falha), repeticoes_min, repeticoes_max, carga_kg e observação opcional.
- Repetição fixa: mínimo igual ao máximo. Range: mínimo menor ou igual ao máximo.
- Carga em kg; null representa carga não definida ou não aplicável. Zero é carga externa explicitamente zero, não valor ausente.
- last-session, carga real, repetições realizadas, marcação, recordes e dados de execução pertencem ao Hybrid, não ao plano importado.
- `feeder` (acréscimo de 22/12/2026) é a série de aproximação, com carga crescente, entre o aquecimento e as séries de trabalho. O campo `versao` continua "1.0": arquivos sem `feeder` valem como antes, e uma versão do app anterior a esse acréscimo recusa o arquivo sem gravar nada.
- Separar aquecimentos e feeders de séries normais/até a falha nas estatísticas. Não inferir execução a partir da série prevista.
- A opção de conclusão rápida gera sessão concluída como planejada, mas sem fingir que valores reais individuais foram confirmados: distinguir planejado de efetivamente informado.

### Corrida
- Nome livre e tipo padronizado (rodagem_leve, regenerativo, limiar, intervalado, longao, progressivo ou prova_teste), distância total planejada em metros, ritmo-alvo em segundos por quilômetro. null = não definido, nunca zero fictício.
- Blocos em ordem: aquecimento, trabalho, recuperacao, desaquecimento ou livre.
- Cada bloco deve ter uma distância ou duração positiva, podendo ter ambas; repeticoes é positivo. Recuperação interna opcional com distância e/ou duração; ocorre entre repetições, não depois da última. Se for desejada uma recuperação final, criar bloco explícito.
- O ritmo por bloco é opcional. Totais planejados e realizados são distintos. Se todos os blocos têm distância, o importador consegue conferir a soma incluindo recuperações internas; divergências numéricas devem ser apontadas na prévia, sem sobrescrever silenciosamente.
- Tempo real, ritmo real (calculado quando houver distância e tempo), FC e percepção de esforço são registrados no Hybrid, não importados como executados.

### Alimentação
- Nome, horário, alimentos e observação opcional.
- Identificação por alimento_id do catálogo TACO incorporado ao Hybrid; quantidade_g sempre positiva, em gramas.
- Não importar calorias/macros calculados pelo Claude como fonte oficial; valores nutricionais, quando exibidos, serão calculados pelo catálogo fornecido, conforme seus dados e unidades efetivamente verificados. Não inventar fatores de conversão, porções caseiras ou códigos.
- A tela Hoje marca cumprimento da refeição sem exigir digitação diária de alimentos. O planejamento é editável e observações de execução são opcionais.

### Hidratação
Meta diária em mililitros, explicitamente definida pelo usuário. Não criar valores automáticos a partir dos outros campos. Cada data admite no máximo uma meta; lista vazia significa sem meta planejada nesse módulo. O consumo real e botões rápidos são configurações/registros do Hybrid.

### Hábitos
Nome, horário opcional e observação. Cada hábito pode repetir na semana ou ter exceção pontual. A conclusão é feita no checklist, não no arquivo.

## 5. Catálogos

Os catálogos oficiais preparados são TACO4-2011-T1-V1 e HYBRID-EXERCICIOS-ESSENCIAL-V1 (125 exercícios). A biblioteca ampla anterior não deve ser usada na interface ou na Skill. O aplicativo deve disponibilizar ao Claude os IDs e nomes oficiais da versão de cada catálogo, inclusive IDs de exercícios personalizados aplicáveis ao usuário. Nomes podem ser exibidos para ajudar a escolha, mas **não substituem o ID**; não haverá correspondência silenciosa por texto parecido. Desconhecido, versão não disponível ou ID ambíguo: bloquear confirmação até resolver; apresentar indicação da linha/entidade e permitir corrigir o arquivo ou vincular manualmente com confirmação. Não inventar IDs.

## 6. Validação e segurança de dados

1. Ler e interpretar o JSON localmente, sem execução de conteúdo. Limites de tamanho e complexidade definidos no aplicativo e comunicados de modo claro.
2. Validar esquema, versão, tipos, campos obrigatórios e ausência de propriedades não suportadas.
3. Validar semântica: datas civis reais, período e exceções, IDs únicos por módulo e objetos aninhados, referências existentes, intervalos de repetições, medidas de corrida, cardinalidade da meta de hidratação e catálogos/IDs.
4. Comparar revisão e conteúdo normalizado: a chave lógica plano_id + revisao identifica uma importação. Mesma chave e mesmo conteúdo = não duplicar; mesma chave com conteúdo diferente = conflito, pedir nova revisão; revisão antiga não sobrescreve revisão recente.
5. Calcular as atividades propostas por módulo e data; gerar prévia com período, módulos, dias, itens adicionados/removidos/substituídos, dados preservados, avisos e erros.
6. Sem confirmação explícita, não gravar nada. Erros bloqueantes impedem confirmação. Alterações locais manuais já existentes devem aparecer como conflitos no resumo, nunca ser apagadas discretamente.
7. Aplicar substituição somente aos módulos presentes e às datas permitidas dentro do período, em gravação atômica. Datas fora do período e módulos ausentes permanecem intactos. Dados realizados, registros históricos, medidas, objetivos pessoais e configurações nunca são substituídos pelo plano.
8. Datas passadas são preservadas e excluídas da aplicação, com aviso na prévia. Dia atual ainda não iniciado pode ser aplicado; dia atual já iniciado fica preservado por padrão. Qualquer alteração pontual nesse dia deve ser escolha explícita via editor, preservando marcações válidas e a execução original.
9. Materializar as ocorrências por data com identidade estável e separar snapshot planejado e execução efetiva. Não criar sessão de treino, corrida ou refeição concluída durante a importação.
10. Guardar metadados de importação, inclusive chave, revisão, data, módulos, resultado e vínculo ao planejamento anterior. Reimportação idempotente não cria nova execução nem duplica checklist. Preservar armazenamento local, exportação e compatibilidade/migração de dados legados; não alterar a sincronização nesta etapa.

## 7. Interface e critérios de aceitação

Planejar > Importar planejamento > selecionar JSON > prévia > confirmar.
- Prévia identifica módulos ausentes como "sem alteração" e dias vazios como "sem atividade".
- Erros são específicos: ex.: "musculacao > treino_a > ex_a: exercício inexistente" ou "corrida > corrida_a > bloco b1: informe distância ou duração".
- Reimportar o mesmo arquivo não gera duplicatas.
- Importar apenas corrida não altera alimentação, hábitos, hidratação nem musculação.
- Exceções valem exclusivamente nas datas indicadas.
- Alterar uma série executada não altera a ficha prevista. Alterar o plano não reescreve uma sessão do passado.
- A aba Hoje permanece uma lista de execução com a ordem alimentação, musculação, corrida, hidratação, hábitos; o Perfil permanece separado.
- Os modelos importados podem ser editados manualmente conforme regras de versionamento. Nenhuma funcionalidade de recomendação automática, GPS, rede social ou integração externa será adicionada.

## 8. Diretrizes para a futura Skill do Claude

A Skill será criada após fechamento dos catálogos e implementação do importador. Deve receber o período, os objetivos autorizados, os dados/catálogos e o esquema v1.0. Deve gerar somente JSON conforme o contrato, usar IDs existentes, conservar o plano_id e incrementar revisao em correções, incluir apenas módulos pedidos, respeitar dados fornecidos e não inventar valores ou IDs. Se informação necessária não estiver disponível, perguntar ao usuário antes de produzir plano importável. Não acessar nem alterar diretamente o Hybrid. Não produzir recomendações inseguras.

## 9. Status e próximas ações

- Decisões de produto sobre importação: aprovadas.
- Protocolo v1.0, esquema e exemplo: preparados para revisão técnica.
- Insumos preparados: catálogo TACO e biblioteca essencial de exercícios; falta integrá-los ao importador.
- Implementar importador e regras de histórico no repositório Hybrid em mudança separada após aprovação; depois criar a Skill do Claude.
- Sincronização não é prioridade nesta fase. Nenhum código do repositório foi alterado e nenhum teste do aplicativo foi executado. O esquema e o exemplo passaram apenas na validação estrutural local de JSON Schema.
