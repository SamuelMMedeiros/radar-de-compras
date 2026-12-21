# Radar de Compras — arquitetura, segurança e publicação

Documento da Frente D (arquitetura, segurança, banco e publicação), 2026-12-20.
Vale para a v1 do site e para a evolução com conta. Nada aqui foi publicado:
publicar depende das pendências no fim deste documento e da aprovação de quem mantém o site.

## 1. Decisão de arquitetura

**v1: site estático + JSON versionado no Git + `localStorage`. Sem banco, sem
login, sem build.**

```
GitHub (quem mantém o siteMMedeiros/radar-de-compras)   <- fonte da verdade, histórico
        |  push na main
        v
Netlify (deploy automático, publish na raiz, headers do netlify.toml)
        |
        v
Navegador: index.html + assets/ + fetch de data/*.json
        |
        +-- favoritos, lojas adicionadas e preferências: localStorage
```

| Peça | Escolha | Por quê |
|---|---|---|
| Front | HTML/CSS/JS estático, sem framework e sem build | Mesmo padrão dos sites de quem mantém o site; abre rápido no celular, não quebra com atualização de dependência e qualquer pessoa consegue revisar o que foi ao ar. |
| Dados | `data/meus-sites.json`, `data/marketplaces.json`, `data/anunciantes-instagram.json` | Catálogo é público e igual para todo mundo. No Git, cada mudança de cupom vira diff revisável e reversível — melhor que uma tabela editada sem histórico. |
| Contrato | `data/schema.json` (JSON Schema 2020-12) + `scripts/validar.py` (só stdlib) | Quem regenera os dados (Muse, cron ou quem mantém o site na mão) tem uma regra única e um comando que reprova dado torto antes do commit. |
| Estado pessoal | `localStorage` (favoritos, adições, tema) | Não exige conta para a primeira visita ser útil e não guarda dado pessoal em servidor nenhum. |
| Hospedagem | Netlify com deploy automático do GitHub | Padrão já usado no CineRadar; HTTPS e headers de segurança pelo `netlify.toml`, sem servidor para manter. |
| Banco/login | **Fora da v1**; desenho pronto em `supabase/schema.sql` | Ver seção 2. |

### Por que a v1 estática não perde nada do pedido

O pedido é: acompanhar cupons de marketplaces do Brasil, anunciantes de
eletrônicos/roupas do Instagram e os sites de quem mantém o site, com o link de afiliado
do Mercado Livre, atualizado com frequência. Nada disso exige servidor:

- **Catálogo e cupons** são leitura pública — JSON estático serve, e o cache
  de revalidação do `netlify.toml` faz a atualização do dia aparecer sem
  prender ninguém em versão velha.
- **Favoritos** são preferência de um aparelho só na v1; `localStorage`
  resolve sem pedir login antes de a pessoa ver valor no site.
- **Atualização** é regenerar JSON + validar + commit: o cron diário já
  existente faz a conferência e o push é o deploy. Não há processo rodando
  24h para cair, nem custo de banco.
- **Afiliado** é só um link com parâmetro — um ponto único de config
  (seção 5), sem backend.

O que a v1 **não** faz, de propósito: sincronizar entre aparelhos, alertar
por e-mail/push, aceitar cupom sugerido por visitante e contar cliques.
Nenhum desses itens estava no pedido inicial; todos entram na fase Supabase
sem reescrever o front, porque o catálogo continua sendo os mesmos JSONs.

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
- `loja_id` é o **slug do JSON** (texto, sem chave estrangeira): o catálogo
  continua no Git; o banco guarda só o que é do usuário. Por isso o id de
  loja é estável para sempre — renomear id quebra favorito salvo.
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

## 5. Onde colar o link de afiliado do Mercado Livre

**Um único lugar: `assets/js/config.js`** (frente C), na propriedade
`mercadoLivreAfiliadoUrl` de `window.RADAR_CONFIG`. O link ainda **não foi
informado pelquem mantém o site** — até ele enviar, a propriedade fica vazia (`""`) e
o front usa a página pública de cupons da loja, sem inventar parâmetro de
afiliado. Conferido em 2026-12-20: o front entregue não usa script/style
inline nem recurso externo, então a CSP estrita do `netlify.toml` é
compatível com ele como está.

Quando ele enviar:

1. colar o link **exatamente como gerado** no programa de afiliados, só
   nessa constante (não espalhar em JSON nem em HTML);
2. conferir que o front aplica esse link nos botões do Mercado Livre com
   `rel="sponsored nofollow noopener noreferrer"` e que o disclosure está
   visível;
3. commit + push (deploy automático). O cache de `assets/` é de 1 hora com
   revalidação justamente para essa troca não ficar presa;
4. testar no site publicado: clicar, cair na página certa do Mercado Livre
   e confirmar no painel de afiliado que o clique registrou (se o programa
   mostrar isso).

Se depois entrarem outros programas (Amazon, Shopee etc.), cada um ganha
sua constante no mesmo `config.js` — nunca link de afiliado dentro dos
`data/*.json`, que são catálogo público e regenerados pelo cron.

## 6. Passo a passo de publicação

Pré-condição: front e dados das outras frentes prontos e
`python3 scripts/validar.py` verde.

1. **Criar o repositório `radar-de-compras` no GitHub** (conta
   `quem mantém o siteMMedeiros`, público, sem README/licença automáticos para não
   conflitar com o primeiro push).
   - Limitação conhecida: o conector do GitHub do Muse já falhou ao criar
     repositório novo com **403 "Resource not accessible by integration"**
     (foi assim no `pra-assistir`, em 20/12/2026), mesmo com o cartão de
     aprovação aceito — o app não cria repo novo. Não adianta repetir a
     tentativa pelo conector esperando resultado diferente.
   - Rota que funciona: criar pelo **navegador com o login de quem mantém o site**
     (github.com → New repository → `radar-de-compras`), ou ele criar na
     mão e avisar. Depois de criado, o conector consegue trabalhar nos
     arquivos (commit/push) se o app do Muse tiver acesso ao repositório
     — conferir em Settings → Applications/Installations se o repo novo
     entrou no acesso ("All repositories" já cobre).
2. **Primeiro push** do conteúdo de `~/workspace/radar-de-compras/` para a
   `main` (com aprovação de quem mantém o site no cartão, como nos outros sites).
   Conferir no GitHub que não subiu nada fora do esperado (sem `.env`, sem
   arquivo local) — o `.gitignore` ajuda, a conferência é obrigatória.
3. **Conectar no Netlify**: Add new site → Import an existing project →
   GitHub → `quem mantém o siteMMedeiros/radar-de-compras`. Build settings: **sem build
   command**, publish directory **`.`** (raiz) — é o que o `netlify.toml`
   já declara; se a tela sugerir outra coisa, vale o `netlify.toml`.
   Nenhuma variável de ambiente na v1.
4. **Deploy e conferência**: abrir a URL `*.netlify.app`, testar busca/
   filtros/favorito (recarregar e ver se persistiu), clicar em loja e em
   cupom, abrir `privacidade.html` e `termos.html`, e conferir os headers
   (DevTools → Network → documento: CSP presente, `data/*.json` com
   `must-revalidate`). Testar também no celular.
5. **Nome/domínio**: renomear o site no Netlify para algo como
   `radar-de-compras.netlify.app` (se livre). Domínio próprio é opcional e
   decisão de quem mantém o site (custo anual); se comprar, apontar no Netlify
   (Domain settings) e o HTTPS é automático. Sem domínio próprio, o
   endereço `.netlify.app` já serve para divulgar.
6. **SEO básico**: título/descrição/Open Graph no `index.html` (frente do
   front), `robots.txt`/`sitemap.xml` se o front os trouxer; depois de no
   ar, enviar o sitemap no Google Search Console é opcional e pode esperar
   o site ter uso real.

Rollback: qualquer deploy ruim se desfaz revertendo o commit no GitHub
(deploy automático republica) ou pelo botão de rollback do Netlify.

## 7. Sincronização: painel do Muse + site + cron diário

Hoje já existe o painel "Sites para compras" no Muse e um cron diário por
volta das **10h30 (-03)** que confere cupons/promoções dos sites do painel e
avisa só novidade. Proposta para o site entrar no mesmo fluxo, sem duplicar
trabalho nem fonte da verdade:

- **Fonte da verdade do catálogo público: os `data/*.json` do repositório.**
  O painel do Muse continua sendo a visão pessoal/operacional de quem mantém o site
  (cards, candidatos, histórico de conferência); o site é a vitrine.
- Na rodada diária (~10h30), depois de conferir as fontes:
  1. regenerar/atualizar os três JSONs a partir do que foi conferido,
     mantendo **ids estáveis** (loja que já existe mantém o slug; loja nova
     ganha slug novo; loja removida some do JSON, e favorito salvo dela no
     navegador simplesmente deixa de aparecer);
  2. rodar `python3 scripts/validar.py` — **erro = não commita**, avisa o
     quem mantém o site com o erro; aviso (ex.: validade vencida) vira ajuste de status
     ou entra no aviso do dia;
  3. comparar com a versão anterior (diff dos JSONs): **novidade** é cupom/
     oferta novo, desconto melhorado ou status que mudou para confirmado.
     Sem novidade, sem commit e sem aviso — silêncio é o comportamento
     certo, como já é no painel;
  4. havendo novidade: commit + push **com aprovação de quem mantém o site no cartão**
     (deploy automático publica) e aviso curto só com o que mudou, igual à
     regra atual de não repetir a mesma oferta;
  5. atualizar os cards do painel "Sites para compras" na mesma rodada,
     para painel e site nunca contarem histórias diferentes. Site novo que
     quem mantém o site mandar guardar entra primeiro no painel; se for para o site
     público, entra no JSON da seção certa na rodada seguinte (ou na hora,
     se ele pedir).
- Cupom de fora da loja continua **candidato** nos dois lugares até ser
  confirmado na fonte oficial/testado; expirado sai do destaque e, na
  regeneração, pode ser removido do JSON (o histórico fica no Git).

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
- O que dá para fazer, e é o desenho da seção `anunciantes-instagram`:
  **curadoria manual assistida** — quem mantém o site manda o link/@ do anunciante que
  viu (ou salva o post), Muse confere perfil, site oficial e página de
  cupons fora do Instagram, e a loja entra no JSON com fonte e data.
  Cupom que só existe em story/reel entra como candidato com a fonte
  indicada, porque story some e não dá para reconferir depois.
- Preço/cupom de anunciante pequeno muda rápido e some sem aviso: por isso
  `conferido_em` visível e a conferência diária tratar essa seção como a
  mais perecível. Se a loja sumir ou o perfil cair, sai do catálogo na
  regeneração — sem manter link morto no ar.
- Nada de automatizar login, seguir, curtir ou mandar mensagem em nome do
  quem mantém o site para "caçar" cupom. Se um dia ele quiser monitoramento de perfis
  específicos, é decisão separada, com os riscos ditos antes.

## 9. Pendências exatas para publicar

1. **Link de afiliado do Mercado Livre** — quem mantém o site ainda não enviou; colar em
   `assets/js/config.js` quando enviar (seção 5). Sem ele o site pode ir ao
   ar com link normal da loja, mas sem comissão.
2. **Criar o repositório `radar-de-compras`** no GitHub pela rota do
   navegador com login de quem mantém o site (conector não cria repo — 403 conhecido) e
   confirmar o acesso do app do Muse ao repo novo.
3. **Front e dados das outras frentes** integrados e
   `python3 scripts/validar.py` verde com os dados reais.
4. **Conectar o repo no Netlify** (login dele), deploy automático na `main`,
   publish na raiz, sem variáveis de ambiente.
5. **Conferência pós-deploy**: headers/CSP, cache dos JSONs, favorito
   persistindo, links externos com `rel="sponsored ..."` e disclosure
   visível, privacidade/termos abrindo.
6. **Decisão de domínio**: ficar no `*.netlify.app` ou registrar domínio
   próprio (custo de quem mantém o site).
7. **Ajustar o cron diário (~10h30)** para regenerar JSON + validar +
   commit/push com aprovação + avisar só novidade (seção 7) — só depois do
   site no ar, para não automatizar publicação de algo que ainda não existe.
8. Supabase/login: **fora da v1**, desenho pronto; só aplicar quando uma
   necessidade da seção 2 aparecer e quem mantém o site aprovar criar o projeto.
