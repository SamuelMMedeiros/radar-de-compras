# Radar de Compras — arquitetura, segurança e publicação

Documento da Frente D (arquitetura, segurança, banco e publicação), 2026-12-20,
atualizado na virada de conceito do mesmo dia. O site está publicado
(Netlify, deploy automático da `main`); publicar mudança nova continua
dependendo de validação local e da aprovação de quem mantém o site.

**Conceito vigente:** buscar a loja pelo nome → confirmar se é a loja
correta → salvar como favorita (só no aparelho). Sem vitrine/grade de lojas
prontas; a única loja fixa é o Mercado Livre (afiliado). Os `data/*.json`
são o **diretório interno/base de cupons conhecidos** que casa por
nome/domínio com a busca e com as favoritas — não são navegação. Busca
fora do diretório passa pela função `buscar-loja` (desenho e contrato em
[`busca-de-loja.md`](busca-de-loja.md)); colar link de produto
(`extrair`) é ação secundária.

## 1. Decisão de arquitetura

**Site estático + duas funções serverless + JSON versionado no Git +
`localStorage`. Sem banco, sem login, sem build.**

```
GitHub (repositório radar-de-compras)   <- fonte da verdade, histórico
        |  push na main (com aprovação)
        v
Netlify (deploy automático, publish na raiz, headers do netlify.toml)
        |
        +-- funções: buscar-loja (busca externa de loja) e extrair (link de produto)
        v
Navegador: index.html + assets/ + fetch de data/*.json (diretório interno)
        |
        +-- favoritas, produtos salvos e preferências: localStorage (só no aparelho)
```

| Peça | Escolha | Por quê |
|---|---|---|
| Front | HTML/CSS/JS estático, sem framework e sem build | Mesmo padrão dos sites de quem mantém o site; abre rápido no celular, não quebra com atualização de dependência e qualquer pessoa consegue revisar o que foi ao ar. |
| Dados | `data/meus-sites.json`, `data/marketplaces.json`, `data/anunciantes-instagram.json` | Diretório interno público e igual para todo mundo: base de lojas conhecidas + cupons conferidos para casamento por nome/domínio, não vitrine. No Git, cada mudança de cupom vira diff revisável e reversível — melhor que uma tabela editada sem histórico. |
| Contrato | `data/schema.json` (JSON Schema 2020-12) + `scripts/validar.py` (só stdlib) | Quem regenera os dados (Muse, cron ou quem mantém o site na mão) tem uma regra única e um comando que reprova dado torto antes do commit. |
| Estado pessoal | `localStorage` (favoritas, produtos salvos, tema) | Não exige conta para a primeira visita ser útil e não guarda dado pessoal em servidor nenhum. Favorita fora do diretório guarda nome+domínio+URL no aparelho e passa a mostrar cupons quando a loja entrar na base (casamento por domínio, feito no aparelho). |
| Funções | `netlify/functions/buscar-loja` e `netlify/functions/extrair` | O navegador não lê a fonte pública de busca nem a página da loja direto (CORS) e chave nenhuma vai para o front. Sem estado, sem guardar o que recebem: termo de busca e link colado só atravessam a função (texto público em `privacidade.html`). |
| Hospedagem | Netlify com deploy automático do GitHub | Padrão já usado no CineRadar; HTTPS e headers de segurança pelo `netlify.toml`, sem servidor para manter. |
| Banco/login | **Fora da v1**; desenho pronto em `supabase/schema.sql` | Ver seção 2. |

### Por que a v1 estática não perde nada do pedido

O pedido é: a pessoa busca a loja que usa, confirma, favorita e acompanha
os cupons dela, com o Mercado Livre fixo pelo link de afiliado e a base de
cupons atualizada com frequência. Quase nada disso exige servidor — só as
duas leituras que o navegador não faz direto:

- **Diretório e cupons** são leitura pública — JSON estático serve, e o
  cache de revalidação do `netlify.toml` faz a atualização do dia aparecer
  sem prender ninguém em versão velha. O casamento favorita ↔ diretório
  acontece no aparelho.
- **Favoritas** são preferência de um aparelho só na v1; `localStorage`
  resolve sem pedir login antes de a pessoa ver valor no site.
- **Busca fora do diretório e extração de link** são as duas funções
  serverless: sem estado, sem banco, sem guardar termo/link. Candidato
  externo é sugestão para confirmar, nunca selo de loja oficial
  (`busca-de-loja.md`).
- **Atualização da base** é regenerar JSON + validar + commit: a checagem
  diária faz a conferência e o push (com aprovação) é o deploy. Não há
  processo rodando 24h para cair, nem custo de banco.
- **Afiliado** é só um link com parâmetro — um ponto único de config
  (seção 5), sem backend.

O que a v1 **não** faz, de propósito: sincronizar entre aparelhos, alertar
por e-mail/push, aceitar cupom sugerido por visitante e contar cliques.
Nenhum desses itens estava no pedido inicial; todos entram na fase Supabase
sem reescrever o front, porque o diretório continua sendo os mesmos JSONs.

## 2. Quando o Supabase entra

Entra quando pelo menos um destes virar necessidade real:

1. sincronizar favoritos/alertas entre celular e computador;
2. login (Google, igual ao CineRadar) para "minhas lojas" valer em qualquer aparelho;
3. alerta de cupom novo por e-mail;
4. visitante sugerir cupom/loja com moderação.

O desenho já está em [`supabase/schema.sql`](../supabase/schema.sql) — **não
aplicado em projeto nenhum**. Resumo:

- Tabelas: `profiles`, `favoritos`, `alertas`, `adicoes_usuario`,
  `cupons_sugeridos`.
- `loja_id` é o **slug do JSON** (texto, sem chave estrangeira): o diretório
  continua no Git; o banco guarda só o que é do usuário. Por isso o id de
  loja é estável para sempre — renomear id quebra favorita salva. Favorita
  fora do diretório, numa evolução com conta, precisaria guardar também
  nome+domínio+URL (como já guarda no `localStorage`).
- **RLS em tudo**: usuário só lê/escreve o próprio (`auth.uid() = user_id`).
  A única leitura pública é cupom sugerido com `status = 'aprovado'`.
  Usuário nunca se auto-aprova: insert/update só valem como `pendente`;
  aprovar é da curadoria (painel do Supabase ou função com `service_role`
  no servidor).
- Chave `anon`/publishable pode ir no front (é pública por desenho; quem
  protege é o RLS). **`service_role` nunca** vai para o front, para o repo
  nem para arquivo — só em variável de ambiente do servidor/função.
- Ao ligar o Supabase, o `netlify.toml` precisa liberar a origem dele no
  `connect-src` (e no `img-src` se houver avatar), de propósito e só ela.
  Também entram páginas de login na política de privacidade (LGPD: o que
  guarda, por quê, como apagar a conta — o schema já apaga em cascata).

## 3. Segurança

- **CSP estrita** no `netlify.toml`: `default-src 'self'; script-src 'self';
  style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src
  'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self';
  form-action 'self'`. Consequência prática para o front: **nada de script
  ou style inline, nada de fonte/CDN/logo externa**. Se algo "não funcionar"
  por CSP, a correção é mover para `assets/` ou liberar a origem exata —
  nunca `'unsafe-inline'`.
- Headers complementares: HSTS, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy` fechando câmera/microfone/geolocalização/pagamento,
  `Cross-Origin-Opener-Policy: same-origin`.
- **Sem segredos no repositório.** O repo é público e o Netlify publica a
  raiz, então `docs/`, `scripts/` e `supabase/` também ficam acessíveis pela
  URL. O `.gitignore` bloqueia `.env`, chaves, keystores e `*service_role*`,
  mas a regra é humana: segredo não se escreve em arquivo nenhum do projeto.
- **Dado de terceiro é texto, não HTML.** Nome de loja, título de cupom e
  condições vêm de fonte externa; o front deve inserir com `textContent`
  (ou escape equivalente), nunca `innerHTML` com dado do JSON. URL de loja/
  fonte só `http`/`https` — o validador já reprova outro esquema
  (`javascript:` etc.).
- **Cupom candidato é rotulado como não testado**, com fonte e data de
  conferência visíveis. Cupom confirmado idem. Sem fonte, o validador não
  deixa entrar. Isso é segurança do visitante e credibilidade do site.
- Sem analytics, pixel ou fonte externa na v1: nada de rastrear visitante
  sem necessidade. Se um dia entrar, atualiza CSP + privacidade antes.

## 4. Links de afiliado: `rel` e disclosure

- Todo link de afiliado (e, por consistência, todo link externo de loja)
  sai com `target="_blank"` e
  `rel="sponsored nofollow noopener noreferrer"`. `sponsored` é o marcador
  que o Google pede para link pago/afiliado; `noopener noreferrer` evita
  que a página de destino manipule a aba do site.
- **Disclosure visível, não escondido no rodapé em letra miúda**: um aviso
  curto perto dos links/seção, ex.: *"Alguns links são de afiliado: se você
  comprar por eles, o Radar de Compras pode receber uma comissão, sem custo
  extra para você. O preço e as condições são os da loja."* E a mesma
  explicação em `privacidade.html`/`termos.html`. É exigência de boa-fé com
  o visitante (CDC) e das regras dos programas de afiliado; esconder o
  vínculo pode derrubar a conta de afiliado.
- Nada de cloaking, redirecionamento disfarçado ou link que finge ser da
  loja: o destino é o link oficial do programa, como ele foi gerado.
- Preço/desconto exibido é o conferido na data indicada, com aviso de que
  pode ter mudado — cupom vencido não pode parecer válido (ver cache de
  `data/*.json` com revalidação e status `expirado` no contrato).

## 5. Link de afiliado do Mercado Livre: um único lugar

**`assets/js/config.js`** é o ponto único de configuração do afiliado
(etiqueta e código da ferramenta; o link foi enviado por quem mantém o
site em 2026-12-20 e já está configurado). O Mercado Livre é a única loja
fixa do site e todo link dele (loja, página de cupons, destino de cupom,
produto colado) sai com os parâmetros de afiliado a partir dessa config,
com `rel="sponsored nofollow noopener noreferrer"` e disclosure visível
sem nome pessoal ("comissão para quem mantém o site"). Janela de
atribuição de 24 horas após o clique — detalhe e fonte em
`verificacao-cupons.md`.

Regras que continuam valendo:

1. Link de afiliado **só** na config — nunca espalhado em JSON, HTML ou
   documento, e nenhum nome pessoal em arquivo do site/repo (só a etiqueta
   dentro do próprio link de afiliado permanece).
2. Trocar o link é editar a constante, validar, commit + push com
   aprovação e testar no ar (clicar, cair na página certa do Mercado
   Livre). O cache de `assets/` com revalidação evita a troca ficar presa.
3. Se depois entrarem outros programas (Amazon, Shopee etc.), cada um
   ganha sua constante no mesmo `config.js` — nunca link de afiliado
   dentro dos `data/*.json`, que são diretório público regenerado pela
   checagem diária.

## 6. Publicação: estado e fluxo de mudança

O site já está publicado: repositório `radar-de-compras` no GitHub e site
no Netlify com deploy automático da branch `main` (sem build command,
publish na raiz, funções em `netlify/functions/` detectadas no mesmo
deploy). Registro útil para o futuro: o conector do GitHub **não cria
repositório novo** (403 "Resource not accessible by integration", visto no
`pra-assistir` em 20/12/2026); repo novo se cria pelo navegador com o login
de quem mantém o site, conferindo o acesso do app ao repositório.

Fluxo de qualquer mudança (conceito, função, dado ou texto):

1. **Validar local**: `python3 scripts/validar.py` verde e sem avisos;
   `node --check` nos JS; com funções, testar via `npx netlify dev`
   (servidor estático simples não roda `buscar-loja`/`extrair`).
2. **Conferir o diff**: nada sensível (`.gitignore` barra `.env`, chaves e
   keystores, mas a conferência é humana) e **nenhum nome pessoal** em
   arquivo do site/repo — só a etiqueta de afiliado dentro do link do
   Mercado Livre, em `assets/js/config.js`.
3. **Assets versionados**: subir `?v=` dos CSS/JS e a versão do cache do
   `sw.js` na mesma rodada (lição do `AGENTS.md`: HTML novo com asset velho
   em cache quebra no celular).
4. **Commit/push com aprovação** de quem mantém o site; o Netlify
   republica sozinho.
5. **Conferir no ar** antes de pedir o teste dele: busca de loja do
   diretório e de fora dele (candidato como sugestão, sem selo de
   oficial), confirmação e favorita persistindo, Mercado Livre fixo com
   afiliado/disclosure, barra de link, privacidade/termos descrevendo o
   comportamento publicado, CSP/headers, funções presentes no deploy
   (aba Functions do Netlify) e visual no celular. Checklist da busca em
   [`busca-de-loja.md`](busca-de-loja.md), seção 7.

Rollback: reverter o commit no GitHub (deploy automático republica) ou
rollback pelo painel do Netlify. Domínio próprio continua opcional e
decisão de quem mantém o site; o endereço `*.netlify.app` já serve.

## 7. Sincronização: painel do Muse + site + cron diário

Existe o painel "Sites para compras" no Muse e uma checagem diária por
volta das **10h30 (-03)** que confere cupons/promoções e avisa só novidade.
No conceito atual, o site **não tem vitrine para atualizar**: o que a
checagem mantém é a base que a busca e as favoritas consultam.

- **Fonte da verdade da base pública: os `data/*.json` do repositório**
  (diretório interno de lojas conhecidas + cupons conferidos). O painel do
  Muse continua sendo a visão pessoal/operacional de quem mantém o site
  (cards, candidatos, histórico de conferência).
- Na rodada diária (~10h30), depois de conferir as fontes:
  1. regenerar/atualizar os três JSONs a partir do que foi conferido,
     mantendo **ids estáveis** (loja que já existe mantém o slug; loja nova
     ganha slug novo; loja que sair do diretório deixa a favorita salva no
     aparelho sem cupons da base, sem apagar a favorita da pessoa);
  2. rodar `python3 scripts/validar.py` — **erro = não commita**, avisa o
     quem mantém o site com o erro; aviso (ex.: validade vencida) vira ajuste de status
     ou entra no aviso do dia;
  3. comparar com a versão anterior (diff dos JSONs): **novidade** é cupom/
     oferta novo, desconto melhorado, loja nova no diretório ou status que
     mudou para confirmado. Sem novidade, sem commit e sem aviso —
     silêncio é o comportamento certo, como já é no painel;
  4. havendo novidade: commit + push **com aprovação de quem mantém o site no cartão**
     (deploy automático publica) e aviso curto só com o que mudou, igual à
     regra atual de não repetir a mesma oferta;
  5. atualizar os cards do painel "Sites para compras" na mesma rodada,
     para painel e base nunca contarem histórias diferentes. Loja nova que
     quem mantém o site mandar guardar entra primeiro no painel; para
     entrar no diretório público, passa pela conferência das fontes
     oficiais na rodada seguinte (ou na hora, se ele pedir). Loja que
     entrar na base passa a mostrar cupons para quem já a tinha favoritada
     por fora do diretório — casamento por domínio, sem ação da pessoa e
     sem a checagem ter acesso às favoritas de ninguém.
- Cupom de fora da loja continua **candidato** nos dois lugares até ser
  confirmado na fonte oficial; vencido vira `expirado` antes do push,
  mantido como histórico. A proposta de texto do ajuste dessa checagem
  para o novo conceito está em `verificacao-cupons.md` (proposta, não
  aplicada por esta frente).

Isso mantém um único fluxo de conferência, com o validador como porteiro e
aprovação humana antes de qualquer publicação.

## 8. Limites honestos do Instagram

- **Não há captura automática dos anúncios que quem mantém o site vê.** Anúncio de
  Instagram é segmentado por pessoa; não existe API pública que liste "os
  anúncios que apareceram para esta conta", e raspar o app/site logado
  viola os termos da Meta e arrisca a conta dele. A Biblioteca de Anúncios
  da Meta cobre principalmente anúncios políticos/sociais (e, em algumas
  regiões, todos os anúncios ativos de uma página) — não é a lista pessoal
  dele nem garante cupom.
- O que dá para fazer é **curadoria manual assistida** alimentando o
  diretório interno: quem mantém o site manda o link/@ do anunciante que
  viu (ou salva o post), Muse confere perfil, site oficial e página de
  cupons fora do Instagram, e a loja entra no JSON com fonte e data. Para
  o visitante, o caminho é buscar a loja pelo nome e confirmar, ou
  colar/compartilhar o link — nunca captura automática de anúncio.
  Cupom que só existe em story/reel entra como candidato com a fonte
  indicada, porque story some e não dá para reconferir depois.
- Preço/cupom de anunciante pequeno muda rápido e some sem aviso: por isso
  `conferido_em` visível e a conferência diária tratar essa seção como a
  mais perecível. Se a loja sumir ou o perfil cair, sai do diretório na
  regeneração — sem manter link morto na base.
- Nada de automatizar login, seguir, curtir ou mandar mensagem em nome do
  quem mantém o site para "caçar" cupom. Se um dia ele quiser monitoramento de perfis
  específicos, é decisão separada, com os riscos ditos antes.

## 9. Pendências e conferências da virada de conceito

1. **Integrar front + função `buscar-loja`** pelo coordenador, seguindo o
   desenho/contrato de [`busca-de-loja.md`](busca-de-loja.md): diretório
   primeiro, candidato externo como sugestão sem selo de oficial,
   confirmação explícita, favorita só no aparelho, Mercado Livre fixo.
2. **Privacidade/termos acompanhando**: `privacidade.html` precisa dizer
   que o termo de busca de loja vai à função do próprio site e à fonte
   pública de busca nomeada, antes de a função ir ao ar; nenhuma página
   pode continuar descrevendo vitrine/grade de lojas. Datas de
   "Atualizado em" trocadas nas duas páginas.
3. **Validar e publicar com aprovação** pelo fluxo da seção 6, incluindo
   assets versionados + versão do cache do `sw.js` na mesma rodada e
   conferência no ar (checklist em `busca-de-loja.md`, seção 7) antes de
   pedir o teste de quem mantém o site no celular.
4. **Aplicar (ou não) a proposta de texto da checagem diária** registrada
   em `verificacao-cupons.md` — decisão do agente principal com quem
   mantém o site ciente; esta frente só propôs o texto.
5. Supabase/login: **fora da v1**, desenho pronto; só aplicar quando uma
   necessidade da seção 2 aparecer e quem mantém o site aprovar criar o
   projeto.
