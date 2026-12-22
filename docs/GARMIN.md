# Enviar corridas para Garmin (integração V1, opcional)

O Hybrid pode enviar as corridas planejadas de um período ao **Intervals.icu**, que repassa ao **Garmin Connect** e ao relógio. A integração é **opcional, desligada por padrão e reversível**: com ela desligada, o Hybrid funciona exatamente como antes.

```text
Hybrid (planejamento salvo no aparelho)
  → prévia e confirmação explícita (aba Corrida)
  → função do próprio Hybrid na Vercel (/api/garmin/send), com a chave guardada só no servidor
  → Intervals.icu (POST /api/v1/athlete/0/events/bulk?upsert=true)
  → conexão Intervals.icu → Garmin Connect (já autorizada por você)
  → relógio
```

**Uso pessoal:** um único proprietário e uma única conta do Intervals.icu. Um produto com vários usuários precisaria do fluxo OAuth oficial do Intervals.icu, com credenciais por conta; isso não faz parte desta versão.

## 1. Pré-requisitos no Intervals.icu (uma vez)
1. Em *Settings → Connections → Garmin Connect*, mantenha a conexão ativa com a opção de **enviar treinos planejados** (upload planned workouts) ligada.
2. Em *Settings → Run*, confira o **ritmo de limiar real** (threshold pace). Sem esse campo, o relógio pode receber as etapas **sem alvo de ritmo**, mesmo com o ritmo no treino. O valor 5:30/km usado na prova de conceito foi provisório; use um valor medido por você. A integração **não altera** essa configuração.
3. Em *Settings → Developer Settings*, gere a sua **chave pessoal de API**. Não cole essa chave no chat, no GitHub, no código nem em prompts.

## 2. Configuração no servidor (uma vez)
A autenticação usada é a **sincronização na nuvem que o Hybrid já tem** (Supabase). Só a conta do proprietário consegue enviar.

1. No app, entre em *Perfil → Ajustes → Sincronização na nuvem* com a sua conta.
2. Descubra o seu **ID de usuário** no Supabase: *Authentication → Users*, coluna *UID* da sua conta (um UUID).
3. Na Vercel, projeto do Hybrid → *Settings → Environment Variables*, ambiente **Production** (e *Preview*, se quiser testar numa prévia de branch), crie:

| Variável | Valor | Tipo |
|---|---|---|
| `INTERVALS_API_KEY` | sua chave pessoal do Intervals.icu | **Sensitive** |
| `HYBRID_GARMIN_OWNER_ID` | o UID da sua conta no Supabase | normal |
| `SUPABASE_URL` | a mesma URL pública de `config.js` | normal |
| `SUPABASE_ANON_KEY` | a mesma chave *anon/publishable* de `config.js` (nunca a `service_role`) | normal |
| `HYBRID_GARMIN_ENABLED` | `true` para ligar (qualquer outro valor = desligado) | normal |

4. Faça um **novo deploy** (variáveis só valem em deploys feitos depois de criadas ou alteradas).

Nenhuma dessas variáveis é lida pelo navegador. A chave do Intervals.icu nunca vai para o JavaScript do app, para respostas HTTP, armazenamento do navegador ou logs. Para testar localmente com `vercel dev`, use um arquivo `.env.local` (ignorado pelo Git) com valores de teste; não copie a chave de produção.

### Diagnóstico da autenticação
- **Credenciais não correspondem**: confira as duas variáveis públicas com o arquivo `config.js` do mesmo deploy. Se estiver em Preview, confira esse ambiente (não apenas Production). Faça novo deploy após qualquer ajuste.
- **Chave pública recusada**: confira a chave anon/publishable no Supabase. Nunca use a service_role.
- **Sessão não validada**: o Hybrid tenta renovar a sessão uma vez ao consultar o status. Se continuar falhando, entre novamente na sincronização; se persistir, confira o deploy e os logs de autenticação. O envio de corridas nunca é repetido automaticamente.
- **Conta não autorizada**: confira o UID do proprietário (não o e-mail). Não altere RLS ou permissões para contornar a validação.

## 3. Como usar no celular
1. Aba **Corrida → Plano → Enviar corridas para Garmin**.
2. Ajuste o período (sugestão: do primeiro dia elegível até o fim do planejamento importado).
3. Confira a prévia: datas, nomes, etapas, repetições, distâncias/tempos e ritmos exatamente como irão.
   - **Escolha necessária:** etapas com distância *e* duração pedem que você escolha qual encerra a etapa no Garmin (vale só para o envio).
   - **Avisos a confirmar:** por exemplo, etapas sem ritmo-alvo (irão sem alvo; o ritmo geral nunca é usado no lugar) ou corridas que saíram do plano (o evento antigo continua no Intervals.icu).
   - **Fica só no Hybrid:** horário, observações e FC/esforço.
4. Toque em **Enviar N corridas ao Intervals.icu**. O resultado diz quantas o Intervals.icu confirmou.
5. Confira o calendário do Intervals.icu e o do Garmin Connect, e sincronize o relógio. A Garmin recebe os treinos **aos poucos, geralmente os dos próximos 7 dias**, mesmo com o mês inteiro no Intervals.icu.

Reenviar o mesmo período **atualiza** os mesmos eventos (mesmo identificador), sem duplicar. Se uma nova revisão do plano **reorganizar** as corridas de um dia (trocar a ordem ou mover uma corrida que já estava no dia para outra posição), esse dia fica **bloqueado**, porque o identificador por posição apontaria para um treino diferente: tire o dia do período e ajuste o evento no Intervals.icu manualmente. Só um envio acontece por vez; fechar a janela durante o envio não o cancela nem repete, e o resultado aparece ao reabrir. Nada é apagado no Intervals.icu: se uma corrida sair do plano ou mudar de dia, remova o evento antigo manualmente lá, se quiser.

## 3b. Buscar as corridas feitas (só leitura)
**Corrida → Registros → Buscar corridas do relógio** lê os últimos 14 dias do Intervals.icu (`POST /api/garmin/runs`, com a mesma proteção do envio) e lista as corridas ainda não trazidas. Ao tocar em uma, a tela de registro abre preenchida com distância, tempo em movimento e FC média; nada é salvo sem confirmação e nada muda no Intervals.icu.

- **Pré-requisito:** no Intervals.icu, *Settings → Connections → Garmin*, a opção de **baixar atividades** precisa estar ligada. Atividades que chegam só pelo Strava vêm sem dados (restrição do Strava); o app avisa quantas são.
- **Sem duplicar:** cada atividade guarda o seu identificador no registro (`watchId`) e não volta a aparecer. Se já houver uma corrida parecida no dia (distância ou tempo com até 25% de diferença), a sugestão é completar esse registro: o que foi digitado é mantido e só os campos vazios são preenchidos.
- **Planejada no dia:** a sugestão é concluir a corrida planejada. Em “Salvar como” dá para escolher outra opção.
- Excluir o registro faz a corrida reaparecer na busca.

## 4. Desligar, trocar a chave e reativar
- **Desligar na hora:** mude `HYBRID_GARMIN_ENABLED` para `false` (ou apague) e faça novo deploy. O botão continua no app, mas o servidor recusa qualquer envio. Nenhum dado do Hybrid é apagado. Treinos já enviados continuam no calendário do Intervals.icu/Garmin.
- **Trocar a chave:** gere uma nova no Intervals.icu, atualize `INTERVALS_API_KEY` na Vercel, faça novo deploy e revogue a antiga.
- **Reativar:** volte `HYBRID_GARMIN_ENABLED` para `true` e faça novo deploy.

## 5. Validação real sugerida (depois de revisar o código)
1. Com a integração ligada, crie no Hybrid (ou num plano de teste) **três corridas fictícias** em datas futuras escolhidas por você: uma contínua, uma com aquecimento/trabalho/desaquecimento e uma intervalada com recuperação interna (ex.: 3 × 400 m com 90 s).
2. Envie só esse período. Confira no Intervals.icu, no Garmin Connect e no relógio: datas, etapas, ritmos, repetições (3 esforços e 2 recuperações) e se não houve duplicação.
3. Reenvie o mesmo período e confirme que os eventos foram **atualizados**, não duplicados.
4. Depois de validado, apague manualmente os eventos fictícios e envie o mês real.

Exemplos não são prescrição. Formatos ainda não conferidos no aparelho (ex.: etapas por distância com recuperação por distância) devem ser verificados antes de serem considerados compatíveis.

## 6. Limitações da V1
- Uso pessoal; exige a sincronização na nuvem ativa no aparelho (é ela que identifica o proprietário).
- Só corridas planejadas de hoje em diante; concluídas e registradas ficam de fora. A de hoje pode ser enviada até a meia-noite, enquanto não for concluída, mesmo com outros itens do dia marcados.
- Envio manual, sempre com prévia e confirmação. Nada é enviado ao importar, salvar, abrir o app ou reconectar.
- Sem busca automática das corridas feitas (só ao tocar) e sem remoção automática de eventos.
- A recuperação interna dos blocos é guardada pelo app **sem ritmo** (o importador 1.0 não a armazena); por isso ela vai sem alvo, com aviso. O arquivo Garmin gerado pelo Hybrid Coach (`exportar_garmin.py`) continua disponível como alternativa manual quando o plano trouxer esse ritmo.
- Limites: 100 corridas e 92 dias por envio; até 50 passos por treino e nome com até 90 caracteres (nada é truncado nem dividido automaticamente).

## Referência técnica
- Código: `js/garmin/workout.js` (conversão pura, usada no app e no servidor), `js/garmin/plan.js` (leitura somente leitura do planejamento), `js/garmin/ui.js` (folha de envio, carregada sob demanda), `server/garmin/handler.js` e `api/garmin/*.js` (função na Vercel). Busca das corridas feitas: `server/garmin/runs.js`, `js/garmin/watch.js` (tela) e `js/garmin/match.js` (regras puras).
- Identidade: corridas vindas de importação usam `hybrid-import-v1-plano-{data}-{posição}-{hash}`, igual ao `exportar_garmin.py` (SHA-256 de `[plano_id, data, posição]`). Corridas da rotina semanal do app usam `hybrid-app-v1-{data}-{hash}`.
- Testes: `npm test` (unitários, incluindo paridade com a saída do conversor Python em `tests/fixtures/garmin-python-golden.json`) e `node tests/garmin.e2e.mjs` (interface, com servidor e Supabase simulados).
