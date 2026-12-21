# Radar de Compras

Site de cupons e promoções criado a partir do painel **"Sites para compras"** do Samuel, seguindo o padrão dos outros sites dele (CineRadar / Football Radar):
mobile-first, barra superior no desktop e barra inferior no celular
(Início/Marketplaces/Adicionar/Favoritos/Tema), cards clicáveis com detalhes,
tema claro/escuro, placeholder desenhado sem emoji, SEO, privacidade/termos e
disclosure de afiliado.

**Estado em 2026-12-20:** publicado — código em
`SamuelMMedeiros/radar-de-compras` (GitHub) e site no Netlify com deploy
automático da branch `main`. Melhorias posteriores entram pelo mesmo fluxo:
validar local, commit/push com aprovação do Samuel.

## O que tem

- **Meus sites** — os 3 sites do painel, preservados: Berzerk Oversized (favorito),
  Alpha Co (assumida a partir de "o site da Alpha, que vende camisetas", ainda sem
  confirmação do Samuel) e Black Dragon Esporte.
- **Marketplaces do Brasil** — Mercado Livre, Shopee, Amazon Brasil, Magalu, Americanas,
  Casas Bahia, AliExpress e eletrônicos KaBuM!, Pichau e Terabyte. KaBuM!, Pichau e
  Terabyte também anunciam no Instagram; ficam numa entrada única nesta seção (com o
  @ do perfil) para a loja não aparecer duplicada no catálogo.
- **Anunciantes do Instagram** — eletrônicos e roupas com perfil público verificado:
  Samsung Brasil, SHEIN Brasil, Insider Store, Lojas Renner, Reserva e Nike Brasil
  (@ brasileiro não confirmado em fonte oficial, por isso `instagram: null`).
- Busca, filtros por categoria e por status do cupom, favoritos, copiar cupom,
  condição de uso já no card do cupom (não só no modal), fonte nomeada, data
  da conferência e validade quando houver.
- **Adicionar site/cupom** e entrada rápida **"Vi um anúncio no Instagram"**
  (colar link/loja/cupom), salvos no aparelho (`localStorage`).
- **Barra "cole o link do produto"** na tela inicial: cola o link de um produto,
  o site extrai nome/preço/imagem/categoria da página da loja, limpa os
  parâmetros de rastreamento do link e mostra os cupons daquela loja já
  cadastrados no Radar. Produto salvo fica no aparelho (`localStorage`).
  Detalhe, limites e teste na seção própria abaixo.

### Selos de cupom (regra da casa)

- **Confirmado** — publicado na própria loja/página oficial (página oficial de
  cupons, página oficial da loja/ofertas ou perfil oficial), com data da
  conferência. Só fonte oficial sustenta este selo.
- **Candidato não testado** — divulgado fora da loja (criador, agregador, notícia)
  ou personalizado por conta/app; nunca é apresentado como garantido e não foi
  testado em checkout. Se a condição de uso não for verificável na fonte, o
  card diz isso explicitamente ("Condição de uso não informada/verificada na
  fonte.") — nunca condição inventada ou vaga disfarçada de verificada.
- **Expirado** — validade vencida, vira expirado antes do push e fica só como
  histórico.
- **Sem cupom confiável** — nenhum código verificável na conferência.

Na conferência de 2026-12-20: **19 lojas, 48 cupons (9 confirmados, 38 candidatos,
1 expirado) e 21 ofertas**, todos com fonte e data. As páginas oficiais de cupons de
vários marketplaces exigem conta ou bloquearam a leitura pública, por isso os cupons
deles entraram como candidatos — ver `docs/pesquisa-marketplaces.md`.

## Colar link de produto (extração)

Barra na tela inicial onde a pessoa cola o link público de um produto. O
fluxo é: o link vai para a função serverless do próprio site
(`/.netlify/functions/extrair`, código em `netlify/functions/`), que busca a
página da loja **no servidor** — buscar direto do navegador esbarraria no
CORS da maioria das lojas —, extrai os dados, remove os parâmetros de
rastreamento do link e devolve o produto para a tela. A loja é reconhecida
pelo domínio do link casando com `url`/`url_cupons` dos `data/*.json`
(regras e armadilhas por loja em
[`docs/extracao-link-produto.md`](docs/extracao-link-produto.md)); reconhecida
a loja, a tela mostra os cupons dela que **já estão cadastrados e conferidos
no Radar**. Produto salvo fica só no `localStorage` do aparelho, como
favoritos e adições. Sem login, sem banco novo, sem rastreamento do
visitante e sem chave de API paga: a função não coleta nem armazena dado
pessoal nem guarda os links colados (a hospedagem pode registrar logs
técnicos padrão de acesso — o texto público e honesto disso está em
`privacidade.html`, e é esse texto que vale, não promessa maior aqui).

### Fontes de extração (nessa ordem de confiança)

1. **Shopify** — lojas Shopify (parte dos "meus sites" e anunciantes) expõem
   os dados do produto de forma estruturada na própria página/rota do
   produto; é a fonte mais completa (nome, preço, imagem, variantes).
2. **JSON-LD** — bloco `schema.org/Product` que muitas lojas publicam para
   buscadores, com nome, imagem e preço quando a loja o preenche direito.
3. **Open Graph / meta tags** — `og:title`, `og:image` e tags de preço
   quando existem; costuma dar nome e imagem, preço nem sempre.
4. **Slug da URL** — último recurso: o nome aproximado sai do próprio
   endereço do produto, **sem preço e sem imagem garantidos**. Nesse caso a
   tela não pode apresentar o resultado como se tivesse lido a página.

Categoria, quando aparece, vem dessas mesmas fontes — nunca inventada a
partir de chute nem derivada da seção do catálogo.

### Limites honestos (não prometer além disso)

- **Loja que bloqueia ou exige login**: marketplace com parede de captcha/
  anti-bot, página que só abre logado ou app-only pode recusar a leitura no
  servidor. A extração falha ou vem parcial — e a tela tem que dizer isso,
  sem inventar nome/preço. Contornar bloqueio (captcha, login de terceiro)
  não entra: mesmo limite da conferência de cupons.
- **Preço é foto do momento**: o preço extraído é o que a página mostrava na
  hora da leitura; pode mudar, ser preço de outra variante/pagamento, não
  incluir frete ou já ter acabado a promoção. Vale o preço da loja ao abrir
  o link — é o que `termos.html` diz ao visitante.
- **Cupom exibido não é verificação em tempo real**: os cupons mostrados
  junto ao produto são os já cadastrados no Radar, com o selo, a fonte e a
  data de conferência de sempre. A extração **não testa** se o cupom se
  aplica àquele produto nem se continua válido naquele instante.
- **Loja fora do catálogo**: produto de loja não cadastrada pode até ser
  extraído, mas não há cupom do Radar para mostrar — e isso não vira selo
  de "sem cupom confiável", que só vale para loja conferida.
- **Link encurtado/redirecionado** (ex.: encurtadores de marketplace) pode
  não casar com o domínio da loja nem abrir a página do produto; quando não
  der para resolver com segurança, o certo é pedir o link completo do
  produto em vez de chutar a loja.
- **Afiliado**: produto do Mercado Livre aberto a partir do Radar sai com o
  código de afiliado do Samuel, com o disclosure de sempre (seção abaixo).
  Nas outras lojas, o link sai limpo dos parâmetros de rastreamento que
  vieram colados.

### Como testar localmente

A função só roda com o ambiente do Netlify; servidor estático simples
(`python3 -m http.server`) testa o resto do site, mas a barra de link vai
falhar nele — isso é esperado, não é bug do front.

1. Na raiz do projeto, com a Netlify CLI instalada:
   `npx netlify dev` (sem build command, publish `.`, nenhuma variável de
   ambiente — a função não usa chave nenhuma). Ele serve o site e a função
   em `/.netlify/functions/extrair` no mesmo endereço local.
2. Colar links de amostra cobrindo os caminhos: uma loja Shopify dos "meus
   sites"; um produto do Mercado Livre (conferir que o link de saída leva o
   afiliado e que os cupons dele aparecem); uma loja do catálogo com
   `www`/subdomínio diferente do cadastrado (ex.: AliExpress `www.` vs.
   `pt.` cadastrado); um link com parâmetros de rastreamento (conferir que
   saem limpos); uma loja fora do catálogo; um link inválido e um link de
   loja que bloqueia leitura (a falha tem que ser mensagem honesta, sem
   produto inventado).
3. Salvar um produto, recarregar a página e conferir que ele continua lá
   (localStorage), e que remover apaga.
4. `python3 scripts/validar.py` continua obrigatório para os dados — a
   extração não muda o contrato dos JSONs.
5. `node scripts/testar-extrair.mjs` testa a função (lógica pura, SSRF,
   limpeza de rastreamento e o link real da Alpha; sem rede/DNS público no
   ambiente, o caso real sai como INCONCLUSIVO com diagnóstico, nunca como
   sucesso fingido).

### Como conferir no ar após o deploy

1. Abrir o site publicado e repetir as amostras acima na barra da tela
   inicial (pelo menos: Shopify, Mercado Livre com afiliado no link de
   saída, link com rastreamento saindo limpo, loja que bloqueia falhando
   com mensagem honesta). Conferir também no celular, com os assets na
   versão nova (cache-busting — lição registrada no `AGENTS.md`).
2. No painel do Netlify, aba **Functions**, confirmar que `extrair` existe
   no deploy e olhar os logs só para erro técnico — link colado por
   visitante não é dado para ficar revisando.
3. Conferir que `privacidade.html` e `termos.html` publicados já descrevem
   a barra de link (a página de privacidade antiga dizia que nada era
   enviado a servidor; ela não pode continuar no ar depois que a função
   entrar).
4. Se a extração falhar no ar e funcionar local, suspeitar primeiro de
   deploy sem a pasta `netlify/functions/`, CSP/`connect-src` barrando a
   chamada à própria origem e cache de asset velho — nessa ordem — antes
   de mexer na lógica de extração.

## Link de afiliado do Mercado Livre

O Samuel enviou o link de afiliado dele em 2026-12-20. A etiqueta
(`samuelmmedeiros20`), o código da ferramenta e a vitrine ficam em
[`assets/js/config.js`](assets/js/config.js) — o único ponto de configuração.
Todo link do Mercado Livre no site (loja, página de cupons, destino de
cupom e fonte) sai com `matt_word` e `matt_tool` junto, preservando a
página de destino, com `rel="sponsored nofollow noopener noreferrer"` e
disclosure de comissão no rodapé e junto aos cupons, sem custo extra para
quem compra.

**Janela de atribuição: 24 horas após o clique.** A compra precisa ser
concluída em até 24 horas corridas depois que a pessoa entra pelo link de
afiliado para contar para o Samuel. Na prática: clicou pelo Radar, saiu do
app/site e voltou dentro dessas 24 horas, sem clicar em outro link de
afiliado no caminho — a atribuição se mantém, sem precisar copiar o link de
novo. Passadas as 24 horas, precisa clicar de novo pelo Radar. Exceção:
lives do Mercado Livre têm regra própria de 7 dias (produto no carrinho
durante a live, comprado em até 7 dias corridos).

Fonte (conferência de 2026-12-20): a busca web não retornou a página oficial
do Mercado Livre com a regra, então a confirmação direta em fonte oficial
não foi obtida nesta rodada; as melhores fontes públicas encontradas citam
os Termos e Condições do Programa de Afiliados e Criadores, cláusula 1.6
(24 horas) e 1.6.1 (lives, 7 dias) — aff.social, "Afiliado Mercado Livre:
como ser, regras e pagamento" (20/12/2026),
https://www.affsocial.com.br/blog/afiliado-mercado-livre , e ecomafill,
"Afiliado Mercado Livre: como funciona e 6 dicas",
https://www.ecomafill.com.br/blog/afiliado-mercado-livre-como-funciona .
Detalhe e limite da confirmação em `docs/verificacao-cupons.md`.

## Instagram: o que dá e o que não dá

O conector do Instagram **não lê a timeline ranqueada nem os anúncios patrocinados
exibidos pessoalmente** para o Samuel — captura automática em tempo real do anúncio
que aparece para ele não é possível, e o site diz isso sem rodeio. O que está desenhado
(detalhe em `docs/pesquisa-instagram.md`):

1. **Monitoramento de anunciantes públicos** — site oficial, perfil público verificado
   e Biblioteca de Anúncios da Meta (pública; no Brasil sem gasto/impressões/alcance).
2. **Entrada rápida** — Samuel cola o link do anúncio que viu (+ loja/cupom) e o item
   entra como candidato com procedência; print não vai para o site público.
3. **Checagem periódica** — semanal nos anunciantes, diária só nos favoritos, marcando
   vencido como `expirado` e avisando só novidade.

Nada dos salvos/dados privados das contas dele
entra no site público. Para a checagem periódica via conector, é preciso fixar qual
conta faz a leitura — decisão do Samuel.

## Arquitetura

**Estática + uma função, sem build, sem banco, sem login:** HTML/CSS/JS puro +
dados em `data/*.json` versionados no Git + `localStorage` para
favoritos/adições/produtos salvos/tema, hospedado no Netlify com deploy
automático do GitHub. O catálogo é público e igual para todo mundo, então JSON
no Git serve melhor que tabela (diff revisável, rollback fácil); favorito é
preferência de um aparelho e não justifica pedir conta antes de entregar
valor. A única parte de servidor é a função `netlify/functions/extrair`
(barra "cole o link do produto", seção acima): sem estado, sem banco e sem
guardar o que recebe — ela existe porque o navegador não consegue ler a
página da loja direto (CORS). Detalhe e justificativa da base estática em
`docs/arquitetura-publicacao.md`.

**Supabase é evolução, não v1:** `supabase/schema.sql` já traz o desenho com RLS
(`profiles`, `favoritos`, `alertas`, `adicoes_usuario`, `cupons_sugeridos`) para quando
aparecer necessidade real — sincronizar favoritos/alertas entre aparelhos, login Google
como no CineRadar, alerta por e-mail ou cupom sugerido por visitante. Não foi aplicado
em projeto nenhum.

```
radar-de-compras/
├── index.html · privacidade.html · termos.html
├── assets/css/styles.css
├── assets/js/app.js · config.js · tema.js  ← config.js = ponto único do afiliado
├── robots.txt
├── assets/img/placeholder.svg · favicon.svg
├── data/meus-sites.json · marketplaces.json · anunciantes-instagram.json
├── data/schema.json                    ← JSON Schema do contrato de dados
├── scripts/validar.py                  ← validador (só stdlib)
├── supabase/schema.sql                 ← desenho de evolução com RLS (não aplicado)
├── netlify/functions/extrair.js        ← função da barra de link (extração no servidor)
├── netlify.toml                        ← CSP/headers de segurança e cache
└── docs/                               ← pesquisas, arquitetura/publicação e extração
```

## Como atualizar os cupons

Processo reforçado em 2026-12-20 a pedido do Samuel (procurar direto dentro
dos marketplaces e verificar validade e condição de uso antes de publicar,
com a condição já visível no card do cupom). Detalhe completo
em [`docs/verificacao-cupons.md`](docs/verificacao-cupons.md); resumo:

1. **Ordem de fontes**, parando na melhor fonte pública acessível:
   (1) página oficial de cupons do marketplace/loja → (2) página oficial da
   loja/ofertas → (3) perfil oficial da loja → (4) agregador/notícia/criador,
   que só sustenta **candidato não testado**. Respeitar ToS e limites; se uma
   fonte bloquear (conta/captcha/bot), registrar e descer para a próxima —
   sem contornar bloqueio e sem testar cupom em checkout com conta de ninguém.
2. **Conferir antes de publicar**: código exato (ou título/mecânica), desconto
   e teto, **condição de uso (`condicoes`) — item obrigatório**: verificar na
   fonte e registrar o que ela informar (valor mínimo, categoria/produtos
   elegíveis, primeira compra, app/site, forma de pagamento, limite por
   conta/CPF, cumulativo ou não e teto de desconto), em texto curto e direto
   em pt-BR para aparecer já no card, sem completar com suposição; se a fonte
   não informar ou não der para verificar, `condicoes` diz explicitamente
   "Condição de uso não informada/verificada na fonte." — nenhum cupom publica
   com a condição vazia, inventada ou vaga disfarçada de verificada. Mais
   `validade` quando a fonte informar (sem chutar data) e fonte + data da
   conferência (`fonte_nome`, `fonte_url`, `conferido_em`, `url_destino`).
3. **Regra de publicação**: `confirmado` **só** com fonte oficial da loja +
   data da conferência; candidato sempre rotulado não testado; vencido vira
   `expirado` na mesma rodada, **antes** do push, mantido como histórico.
   Cupom personalizado por conta/app não é confirmável para todo mundo —
   se entrar, entra como candidato com a condição escrita.
4. Editar o JSON da seção mantendo **ids estáveis** (chave da loja) e a chave do cupom
   (código, ou título quando não há código): atualizar o existente em vez de duplicar.
5. Rodar `python3 scripts/validar.py` até ficar verde e sem avisos — validador
   verde é obrigatório para publicar (cupom vencido marcado `expirado`, como o
   `LIVE1212` da Samsung, não gera aviso).
6. Commit/push com aprovação do Samuel; o Netlify republica sozinho.

## Como publicar (com o Samuel)

1. Criar o repositório `radar-de-compras` no GitHub. **Limitação conhecida:** o
   conector do GitHub não cria repositório novo (403 no `pra-assistir`); a rota é o
   navegador com o login dele, confirmando o acesso do app do Muse ao repo.
2. Primeiro push com aprovação dele, conferindo que nada sensível subiu
   (`.gitignore` já barra `.env`, chaves e keystores).
3. Conectar no Netlify (login dele): importar do GitHub, sem build command,
   publish `.`, nenhuma variável de ambiente. A função em
   `netlify/functions/` é detectada pelo Netlify no mesmo deploy.
4. Conferir pós-deploy: CSP/headers, revalidação dos JSONs, favorito persistindo,
   disclosure e `rel="sponsored"` quando o afiliado entrar, privacidade/termos
   e a barra de link (checklist na seção "Colar link de produto").
5. Decidir: ficar no `*.netlify.app` ou registrar domínio próprio.

## Sincronização com o painel e o cron atual

A checagem diária das ~10h30 (America/Sao_Paulo, cron
`cupons-sites-para-compras`) alimenta **painel e site na mesma rodada** — confere as
fontes, regenera os JSONs com ids estáveis sem duplicar, roda `scripts/validar.py`,
atualiza os cards do painel "Sites para compras" e faz commit/push do site com
aprovação do Samuel, avisando só novidade ou mudança relevante. Cupom de
fora da loja continua "Candidato" não testado nos dois lugares. O **texto
reforçado** desse cron (procurar direto nas páginas oficiais de cupons primeiro,
verificar validade/condições antes de publicar, regra
confirmado/candidato/expirado, validador verde, limites) já está no corpo do job;
em 2026-12-20 a frente de processo/documentação reforçou nele a condição de uso
obrigatória no card — texto pronto para colar em `docs/verificacao-cupons.md`,
aguardando aplicação pelo agente principal; o cron em si não foi alterado por
esta frente.

## Como este site foi construído (estrutura de agentes)

Regra permanente do Samuel (2026-12-20): sites sempre com estrutura de agentes, skills
e hierarquia. Um coordenador distribuiu frentes especializadas, integrou e fez a
supervisão de qualidade:

| Frente | Entrega |
| --- | --- |
| A — Dados/fontes (marketplaces) | `data/marketplaces.json`, `docs/pesquisa-marketplaces.md` |
| B — Meus sites + Instagram | `data/meus-sites.json`, `data/anunciantes-instagram.json`, `docs/pesquisa-instagram.md` |
| C — Front-end | páginas, CSS, JS, placeholder/favicon, config do afiliado |
| D — Arquitetura/segurança/publicação | `data/schema.json`, `scripts/validar.py`, `netlify.toml`, `supabase/schema.sql`, `docs/arquitetura-publicacao.md`, `.gitignore` |
| Coordenação + QA independente | integração (deduplicação KaBuM!/Pichau/Terabyte, correção de contrato), este README, testes |

## Testes

- `python3 scripts/validar.py` — verde e sem avisos: 19 lojas, 21 ofertas,
  48 cupons (9 confirmados, 38 candidatos, 1 expirado).
- Servidor local + `curl`: páginas, assets e JSONs respondendo 200.
- `node --check` nos JS; sem script/style inline, sem emoji, sem recurso externo
  (compatível com a CSP estrita do `netlify.toml`).
- QA independente (Frente E, 2026-12-20): sem navegador headless/jsdom no
  ambiente, o `app.js` real foi executado num DOM mínimo em Node — 62/62
  verificações (19 cards, abas, busca/filtros, modal/Esc, copiar, favorito e
  tema persistindo, formulários locais, escape de HTML, falha de fetch e
  caminho do afiliado com stub). HEAD leve nas 19 lojas: 12×200 (Mercado Livre
  em parede de captcha), 6×403 de bloqueio de bot e 1×405 (Amazon não aceita
  HEAD) — nenhum 404/DNS. Contraste dos selos ≥4,5:1 nos dois temas.
  Correções aplicadas na QA estão no relatório de coordenação. Falta só a
  conferência visual num navegador de verdade (celular) após o deploy.
