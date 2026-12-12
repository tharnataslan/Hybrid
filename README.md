# Fitness Tracker (PWA + Supabase)

Aplicativo web instalável (PWA), sem etapa de build. Dados na nuvem (Supabase/PostgreSQL), isolados por usuário via RLS, com fila offline.

## Estrutura
```
index.html  app.js  sync.js  sw.js  config.js  manifest.webmanifest  vercel.json  package.json
vendor/supabase.js        supabase-js empacotado (funciona offline)
icons/                    ícones, maskable e tela de abertura (scripts/make_icons.py)
supabase/schema.sql       tabelas, relacionamentos, RLS
```
`app.js` = interface; `sync.js` = login, fila de sincronização e cache; `sw.js` = offline.

## 1. Supabase
1. Crie um projeto em supabase.com.
2. **SQL Editor** → cole e execute `supabase/schema.sql`.
3. **Authentication → Providers → Email**: habilitado. Decida se exige confirmação de e-mail (recomendado).
4. **Authentication → URL Configuration**: em *Site URL* coloque a URL final do app (ex.: `https://seu-app.vercel.app`) e adicione-a em *Redirect URLs* (necessário para confirmação de e-mail e recuperação de senha).
5. **Project Settings → API**: copie *Project URL* e a chave **anon / publishable**.
6. Cole ambos em `config.js`. A chave anon é pública por design; a segurança vem do RLS. **Nunca** use a `service_role` no frontend.

## 2. Rodar localmente
`npm start` → http://localhost:3000 (o Service Worker funciona em localhost). Em `localhost` o e-mail de confirmação precisa apontar para essa URL (adicione-a em Redirect URLs).

## 3. Publicar na Vercel
- Pelo GitHub: suba a pasta, importe em vercel.com (Framework: *Other*, sem build command, output = raiz), ou
- Pela CLI: `npx vercel --prod` dentro da pasta.
Depois atualize *Site URL*/*Redirect URLs* no Supabase com o domínio gerado. Para novas versões, altere `V` em `sw.js` apenas se mudar a lista `SHELL`; mudanças em arquivos são atualizadas sozinhas (aparecem na abertura seguinte).

## 4. Instalar no iPhone 15
1. Abra a URL **no Safari** → toque em Compartilhar → **Adicionar à Tela de Início** → Adicionar.
2. Abra pelo ícone (modo standalone). Faça login uma vez; a sessão persiste.
3. Para abrir offline pela primeira vez, abra o app online ao menos uma vez após instalar.

## Como funciona o offline
- Cada alteração é salva no aparelho e entra numa fila; os registros usam UUID gerado no aparelho e são enviados com *upsert* (reenvio não duplica).
- Faixa no topo mostra offline, pendências ou falha. Só aparece "Sincronizado com a nuvem ✓" depois da confirmação do servidor.
- Registro rejeitado pelo servidor (ex.: violação de regra) é descartado da fila, o app recarrega a nuvem e avisa.
- A nuvem é a fonte da verdade: ao abrir ou voltar ao app, ele recarrega os dados (se não houver pendências).
- **Sair** com pendências pede confirmação, pois apaga a fila local.

## Limitações conhecidas
- Não foi testado contra um projeto Supabase real neste ambiente (apenas com um servidor simulado em memória): faça um teste completo após configurar.
- Conflitos: vale a última escrita por registro; edição simultânea em dois aparelhos offline pode sobrescrever.
- O iOS pode apagar o armazenamento local de PWAs pouco usados; por isso o que importa é estar sincronizado.
- Sem notificações push. Fontes (Inter) vêm do Google Fonts online e caem para a fonte do sistema offline na 1ª vez.
- Se estiver offline com a sessão expirada, o app abre com o cache; o login é refeito ao voltar a conexão.
