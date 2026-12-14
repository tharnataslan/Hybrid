# Performance — Dashboard pessoal de rotina, alimentação e treinos

**Planeje uma vez. Abra todos os dias. Marque o que realizou. Acompanhe sua evolução.**

Aplicativo web instalável (PWA), pensado para o iPhone, sem etapa de build e sem dependências em tempo de execução.
Funciona offline e guarda os dados no próprio aparelho (IndexedDB). A sincronização com a nuvem (Supabase) é **opcional**.

## Áreas

| Aba | O que faz |
|---|---|
| **Hoje** (Dashboard) | Rotina do dia gerada automaticamente: checklist de treinos, refeições e hábitos, controle de água, progresso do dia, indicadores da semana e gráficos de consistência (diária, semanal e mensal). Permite consultar e marcar dias anteriores. |
| **Planejar** | Rotina padrão da semana (refeições, musculação, corrida, hábitos e meta de água) e alterações de um dia específico. |
| **Corridas** | Histórico, km por semana e por mês, ritmo médio, evolução da distância e do ritmo. |
| **Musculação** | Histórico de sessões, sessões por semana e por mês, frequência média, grade de consistência e grupos musculares. |
| **Alimentação** | Refeições do dia ou de datas anteriores, planejamento alimentar e aderência (diária, semanal, mensal e por refeição). |
| **Ajustes** (engrenagem no Dashboard) | Informações de armazenamento, backup, importação do app anterior, sincronização e exclusão de dados. |

## Como configurar a rotina inicial

1. Na primeira abertura, ajuste nomes, horários e alimentos das 5 refeições e a meta de água → **Criar minha rotina**.
2. Você vai para **Planejar → Treinos**: adicione a musculação (nome, grupos musculares, dias) e as corridas (tipo, distância, ritmo opcional, dias).
3. Em **Hábitos**, adicione mobilidade, alongamento, sono etc., escolhendo os dias.
4. Pronto: a aba **Hoje** passa a mostrar automaticamente o que está planejado para cada dia.

No dia a dia basta tocar nos círculos para marcar. Ao concluir uma corrida ou musculação, o app cria o registro no histórico e oferece **Adicionar dados** (distância, tempo, exercícios) — nada é obrigatório naquele momento.

### Alterações
- **Rotina padrão** (Planejar): vale a partir de **hoje** se o dia ainda não foi iniciado; se você já marcou algo hoje, vale a partir de **amanhã** (o Dashboard oferece "Aplicar hoje também").
- **Só um dia** (botão *Alterar só este dia* ou Planejar → *Ajustar dia*): remove/adiciona atividades, muda horário ou alimentos e a meta de água apenas naquela data. *Restaurar padrão* desfaz.
- Dias passados nunca são reescritos por mudanças na rotina.

## Como funciona o armazenamento

- **Banco local IndexedDB** (`performance-dashboard`), com gravação atômica por ação. Se o IndexedDB estiver indisponível, usa `localStorage`; se nada estiver disponível (ex.: navegação privada restrita), o app avisa que os dados não serão mantidos.
- O app pede ao navegador armazenamento persistente (`navigator.storage.persist`).
- **Planejado × executado** ficam separados:
  - `kv/versions`: versões da rotina padrão, cada uma com data de início. Um dia sem registro usa a versão vigente **naquela data**.
  - `days`: ao primeiro toque em um dia, o planejado daquele dia é **congelado** junto com a execução (itens marcados, água, meta). Mudanças posteriores na rotina não afetam esse registro.
  - `runs` e `strength`: históricos. Registros criados a partir do checklist têm um vínculo único `data|item` — reabrir, remarcar ou registrar manualmente não duplica.
- As estatísticas só consideram dias a partir do início de uso até hoje; gráficos sem dados mostram um estado vazio.
- **Backup**: Ajustes → *Exportar backup* gera um JSON completo; *Importar backup* mescla pelo identificador.
- **Dados do app anterior** (Fitness Tracker): corridas e treinos do cache local são importados automaticamente ao criar a rotina; com a sincronização ativa, *Importar do app anterior* traz também as tabelas antigas do Supabase. Reimportar não duplica.

### Sincronização opcional (Supabase)
Sem ela, **os dados ficam só neste aparelho e não são compartilhados entre dispositivos**.
Para ativar:
1. No SQL Editor do seu projeto Supabase, execute `supabase/schema.sql` (cria a tabela `pp_records` com RLS; não mexe nas tabelas antigas).
2. Mantenha `SUPABASE_URL` e a chave **anon/publishable** em `config.js` (nunca a `service_role`).
3. No app: Ajustes → *Sincronização na nuvem* → entrar com e-mail e senha.

Cada registro é enviado como uma linha; ao abrir o app, ao voltar a ele e alguns segundos após cada alteração, ele recebe as novidades e envia as pendências. Em conflito, vence a alteração mais recente **do registro inteiro**.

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
js/model.js     regras puras: plano, geração do dia, estatísticas
js/store.js     estado + ações que gravam no banco
js/ui.js        componentes (cartões, folha inferior, toast, ícones)
js/charts.js    gráficos SVG
js/forms.js     registro de corrida/musculação
js/editors.js   editores do planejamento e do dia
js/sync.js      sincronização opcional (Supabase)
js/views/*.js   telas
supabase/schema.sql
tests/          unitários (node:test) e ponta a ponta (Playwright)
```

## Testes
- `npm test` — regras de negócio (geração por dia da semana, progresso, versões do plano, histórico intacto, estatísticas).
- `node tests/e2e.mjs` (com o app servido em `localhost:3000`) — fluxo completo em viewport de iPhone 15: onboarding, cadastro, marcações, persistência após recarregar, vínculo sem duplicidade, alteração da rotina, alteração pontual, virada de data, gráficos, backup e ausência de overflow/erros.
- `node tests/sync.e2e.mjs` — sincronização entre dois aparelhos com um Supabase **simulado**.

## Limitações conhecidas
- A sincronização foi testada apenas com um servidor simulado; faça um teste após executar o `schema.sql` no seu projeto.
- Conflito na sincronização é resolvido por registro: se o mesmo dia for marcado em dois aparelhos offline, prevalece o último a sincronizar.
- Sem sincronização, apagar os dados do site no Safari ou desinstalar o app remove o histórico — exporte backups periodicamente.
- Dias personalizados no futuro guardam a versão completa do dia; uma mudança posterior na rotina padrão não é aplicada a eles (use *Restaurar padrão*).
- Sem notificações, sem contagem de calorias/macros e sem integrações (Garmin/Strava), conforme o escopo.
