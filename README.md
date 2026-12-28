# Hybrid — checklist diário de treino e alimentação

**Planeje uma vez. Abra todos os dias. Marque o que realizou. Acompanhe sua evolução.**

Aplicativo web instalável (PWA), pensado para o iPhone, sem etapa de build e sem dependências em tempo de execução.
Funciona offline e guarda os dados no próprio aparelho (IndexedDB). A sincronização com a nuvem (Supabase) é **opcional**.

## Filosofia
**Planejamento completo. Execução simples. Análise objetiva.** O planejamento mensal é preparado no Claude, importado por arquivo JSON e executado como um checklist diário. Sem IA no app, sem recomendações automáticas, sem GPS e sem integrações automáticas (a única integração é a do Garmin, opcional e manual: enviar as corridas planejadas e buscar as feitas).

## Áreas (seis destinos)

| Aba | O que faz |
|---|---|
| **Hoje** | Data, progresso e checklist na ordem Alimentação → Musculação → Corrida → Hidratação → Hábitos. Um toque no círculo conclui (com desfazer); tocar no nome abre o registro detalhado opcional. Itens concluídos descem para o fim da seção. Grade semanal compacta (realizado / planejado por categoria). |
| **Planejar** | Botão principal *Importar planejamento* (selecionar → conferir prévia → confirmar), calendário do mês, planejamentos importados e atalhos para os editores. |
| **Musculação** | Treinar (peso e repetições de cada série, com o último valor usado em cinza ao lado; o andamento fica guardado no aparelho até salvar), fichas (exercícios e séries: aquecimento, feeder, normal, até a falha; repetição exata ou faixa; carga), biblioteca essencial de 125 exercícios + personalizados, registros e evolução (frequência, séries, grupos, carga/repetições por exercício, recordes). |
| **Corrida** | Planejamento com os 7 tipos, distância (m/km), ritmo-alvo e blocos; registro de distância, tempo, ritmo calculado, FC e esforço; km semanais, ritmo e planejado × realizado. |
| **Alimentação** | Refeições com alimentos da TACO 4ª ed. (597 alimentos, por 100 g) e quantidades; aderência semanal e por refeição; banco alimentar com os valores publicados (Tr/NA/não analisado não viram zero). |
| **Perfil** | Dados pessoais, objetivos definidos pelo usuário, medidas corporais com histórico, hidratação (meta e botões rápidos) e hábitos. Engrenagem → Ajustes (backup, sincronização opcional). |

## Importação do planejamento (protocolo v1.0)
Contrato oficial em `docs/HYBRID_PROTOCOLO_IMPORTACAO_V1.md`, esquema em `data/import-schema-v1.json` e exemplo (fictício, recusado de propósito pelos IDs) em `docs/HYBRID_IMPORT_EXEMPLO_V1.json`.
- O arquivo é validado contra o esquema e semanticamente (datas, referências, IDs dos catálogos, faixas de repetições, blocos de corrida, uma meta de água por dia). Erros são específicos (ex.: `corrida > tiros > bloco b1: informe distância ou duração`) e bloqueiam a confirmação; nada é gravado parcialmente.
- Cada importação vira uma *camada* com período e módulos. Para cada data e módulo vale a camada mais recente que cobre a data; módulos ausentes mantêm o planejamento anterior. Exceções substituem a lista do dia da semana.
- Datas passadas e o dia de hoje já iniciado são preservados; dias ajustados manualmente aparecem como conflito e são mantidos. Limite aplicado: 31 dias por arquivo.
- `plano_id + revisao`: mesmo conteúdo não duplica; mesma revisão com conteúdo diferente é conflito; revisão antiga é recusada.
- Editar uma ficha/refeição/corrida importada cria uma nova camada a partir de hoje (ou amanhã), sem reescrever o passado.

## Resumo do mês para o Claude
**Planejar → Exportar resumo do mês para o Claude**: escolha o período (padrão: 31 dias até hoje), confira os totais e gere um `.txt` com treinos, cargas, corridas, refeições cumpridas, água, hábitos, medidas e observações. No celular abre o menu de compartilhar; no computador, baixa. Só lê os registros (`js/resumo.js`), não inclui nome, nascimento nem conta, e separa planejado, feito e sem registro.

## Enviar corridas para Garmin (opcional)
Aba **Corrida → Enviar corridas para Garmin**: prévia somente leitura das corridas planejadas de um período e envio, após confirmação, ao Intervals.icu (que repassa ao Garmin Connect e ao relógio). Desligada por padrão; a chave fica só no servidor (função na Vercel) e apenas o proprietário autenticado pode enviar. Configuração, uso, desativação e limitações em `docs/GARMIN.md`.

No sentido contrário, **Corrida → Registros → Buscar corridas do relógio** lê as corridas feitas (distância, tempo e FC média) para você conferir e salvar, sem duplicar as já registradas.

## Como funciona o armazenamento

- **Banco local IndexedDB** (`performance-dashboard`), com gravação atômica por ação. Se a conexão cair ou a gravação for interrompida, o app reabre o banco e tenta de novo; se ainda falhar, avisa e nada fica gravado pela metade. Se o banco existir mas não abrir, o app mostra o erro em vez de parecer vazio. Só quando o navegador não oferece IndexedDB, usa `localStorage`; se nada estiver disponível (ex.: navegação privada restrita), o app avisa que os dados não serão mantidos.
- O app pede ao navegador armazenamento persistente (`navigator.storage.persist`).
- **Planejado × executado** ficam separados:
  - `kv/versions`: versões da rotina padrão, cada uma com data de início. Um dia sem registro usa a versão vigente **naquela data**.
  - `days`: ao primeiro toque em um dia, o planejado daquele dia é **congelado** junto com a execução (itens marcados, água, meta). Mudanças posteriores na rotina não afetam esse registro.
  - `runs` e `strength`: históricos. Registros criados a partir do checklist têm um vínculo único `data|item` — reabrir, remarcar ou registrar manualmente não duplica.
- As estatísticas só consideram dias a partir do início de uso até hoje; gráficos sem dados mostram um estado vazio.
- **Backup**: Ajustes → *Exportar backup* gera um JSON completo; *Importar backup* mostra a data do arquivo e pede confirmação: o que está no backup substitui a versão atual; o que só existe no aparelho continua.
- **Apagar tudo**: com a sincronização ligada, escolhe-se entre só este aparelho (a conta é desconectada e os dados voltam ao entrar de novo) e aparelho e nuvem (a exclusão chega aos outros aparelhos). Sem rotina, *Já uso o Hybrid: recuperar dados* abre os Ajustes para entrar na conta ou importar um backup.
- **Catálogos para o Claude**: Ajustes → *Exportar catálogos para o Claude* gera o arquivo com os IDs oficiais de exercícios e alimentos.
- **Dados do app anterior** (Fitness Tracker): corridas e treinos do cache local são importados automaticamente ao criar a rotina. Os registros já importados continuam no histórico.

### Sincronização opcional (Supabase)
Sem ela, **os dados ficam só neste aparelho e não são compartilhados entre dispositivos**.
Para ativar:
1. No SQL Editor do seu projeto Supabase, execute `supabase/schema.sql` (cria a tabela `pp_records` com RLS; não mexe nas tabelas antigas). Se você já o executou antes de 22/12/2026, execute de novo: ele passa a aceitar planejamentos importados e medidas, sem apagar nada.
2. Mantenha `SUPABASE_URL` e a chave **anon/publishable** em `config.js` (nunca a `service_role`).
3. No app: Ajustes → *Sincronização na nuvem* → entrar com e-mail e senha.

Cada registro é enviado como uma linha; ao abrir o app, ao voltar a ele e alguns segundos após cada alteração, ele recebe as novidades e envia as pendências. Em conflito, vence a alteração mais recente do registro inteiro. No registro do dia, as marcações e a água feitas em lugares diferentes são **somadas** (`mergeDay` em `js/model.js`).

### Widget do iPhone (opcional)
Um web app não pode ter widget próprio no iOS. `widget/hybrid-widget.js` roda no app gratuito [Scriptable](https://scriptable.app) (1.8 ou mais novo, iOS 17 ou mais novo) e lê e grava o mesmo registro do dia na nuvem, com a conta da sincronização. Instalação em `/widget/`. A senha não é guardada; a sessão fica no Keychain. Toques sem conexão ficam numa fila e são enviados depois. O arquivo é gerado: depois de mudar `js/util.js`, `js/model.js`, `config.js` ou `widget/widget.src.js`, rode `node tools/build-widget.mjs` e copie o código de novo para o Scriptable.

## Rodar, publicar e instalar
- Local: `npm start` → http://localhost:3000 (ou qualquer servidor estático na raiz).
- Vercel: importe o repositório (Framework *Other*, sem build, output = raiz).
- iPhone: abra a URL no **Safari** → Compartilhar → **Adicionar à Tela de Início**. Abra pelo ícone.
- Ao mudar a lista de arquivos, aumente `V` em `sw.js`.

## Estrutura
```
index.html  css/app.css  config.js  sw.js  manifest.webmanifest
js/util.js      datas, formatação
js/db.js        IndexedDB (+ fallback) e fila de alterações para a nuvem
js/model.js     regras puras: plano, camadas importadas, geração do dia, estatísticas
js/importer.js  validação e prévia da importação (protocolo v1.0)
js/catalog.js   catálogos oficiais (125 exercícios, TACO) e totais nutricionais
js/store.js     estado + ações que gravam no banco
js/draft.js     treino em andamento guardado no aparelho até ser salvo
js/ui.js        componentes (cartões, folha inferior, toast, ícones)
js/charts.js    gráficos SVG
js/forms.js     registro de corrida/musculação
js/editors.js   editores do planejamento e do dia
js/sync.js      sincronização opcional (Supabase)
js/views/*.js   telas (dashboard = Hoje, plan, strength, runs, food, profile, settings)
data/           catálogos e esquema oficiais
docs/           protocolo, LEIA-MEs e exemplo
widget/         widget para o Scriptable e página de instalação
tools/          gerador do widget
supabase/schema.sql
tests/          unitários (node:test) e ponta a ponta (Playwright)
```

## Testes
- `npm test` — regras de negócio e importador (catálogos, esquema, erros específicos, calendário híbrido, exceções, revisões, preservação do passado, módulos ausentes, grade semanal, evolução só com dados informados).
- `node tests/e2e.mjs` (com o app servido em `localhost:3000`) — fluxo completo em viewport de iPhone 15: primeira abertura com importação, ordem das seções, conclusão em um toque com desfazer, conclusão rápida sem dados fictícios, registro detalhado sem duplicar, hidratação, grade semanal, reimportação idêntica, persistência, corrida com blocos, biblioteca, edição de ficha importada, TACO, medidas e navegação.
- `node tests/storage.e2e.mjs` — falhas de gravação e de abertura do banco (conexão fechada, interrupção, falta de espaço), sem perder nem trocar dados.
- `node tests/garmin.e2e.mjs` — envio para Garmin com servidor e Supabase simulados (prévia, confirmação, estados de erro, offline).
- `node tests/ida-e-volta.e2e.mjs` — dia de corrida completo com as funções reais do servidor (Intervals.icu simulado).
- `node tests/relogio.e2e.mjs` — corridas trazidas do relógio com servidor simulado (conferência, sem duplicar, erros).
- `node tests/sync.e2e.mjs` — sincronização entre dois aparelhos com um Supabase **simulado**.
- `node tests/semana.e2e.mjs` — nomes curtos, pranchas por tempo, contador de descanso, resumo da semana e tamanho das áreas de toque.
- `node tests/resumo.e2e.mjs` — resumo para o Claude: prévia, período, arquivo e compartilhamento, sem alterar os dados.
- `node tests/correcoes.e2e.mjs` — tempo digitado só com números, confirmação do backup e treino movido para hoje.

## Limitações conhecidas
- A sincronização foi testada apenas com um servidor simulado; faça um teste após executar o `schema.sql` no seu projeto.
- Conflito na sincronização é resolvido por registro: prevalece o último a sincronizar. No dia, marcações e água se somam, mas observações e itens alterados em dois lugares seguem a versão mais nova.
- Sem sincronização, apagar os dados do site no Safari ou desinstalar o app remove o histórico — exporte backups periodicamente.
- Dias personalizados no futuro guardam a versão completa do dia; uma mudança posterior na rotina padrão não é aplicada a eles (use *Restaurar padrão*).
- Sem notificações, sem contagem diária de alimentos e sem integrações automáticas, conforme o escopo (Garmin: envio e busca só manuais, opcionais, ver `docs/GARMIN.md`).
- Exercícios de tempo (pranchas): registrados em segundos na sessão (`sec`). O protocolo de importação 1.0 não prevê duração, então a meta de tempo é definida na ficha, dentro do app, e não vem no arquivo.
- O contador de descanso não toca som e, no iPhone, não avisa com a tela bloqueada; ao desbloquear, mostra o tempo certo.
