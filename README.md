# Radar de Compras

Site para **rastrear cupons das lojas online que a pessoa usa**. Não é uma
vitrine de lojas prontas: a pessoa digita o nome da loja, o site pesquisa,
ela **confirma se é a loja correta** e salva como favorita. As favoritas
vão sendo adicionadas aos poucos, loja a loja, e ficam **só no aparelho**
(`localStorage`). A única loja fixa é o **Mercado Livre** (link de
afiliado, ver abaixo).

Mobile-first, tema claro/escuro, marca própria (etiqueta + radar,
ver [`docs/marca-logo.md`](docs/marca-logo.md)) sem emoji, SEO,
privacidade/termos e disclosure de afiliado sem nome pessoal — seguindo o
padrão dos outros sites de quem mantém o site (CineRadar / Football Radar).

**Estado:** site publicado no Netlify, com deploy automático da branch
`main` do repositório `radar-de-compras` no GitHub. Melhorias entram pelo
mesmo fluxo: validar local, commit/push **com aprovação** de quem mantém
o site. Esta virada de conceito (buscar → confirmar → favoritar) está
documentada aqui e em [`docs/busca-de-loja.md`](docs/busca-de-loja.md);
a integração de front/funções é do coordenador.

## O fluxo principal: buscar → confirmar → favoritar

1. **Buscar** — a pessoa digita o nome da loja (ex.: "kabum", "renner",
   "loja do bairro que vende online").
2. **Pesquisar** — o site procura em camadas (detalhe em
   [`docs/busca-de-loja.md`](docs/busca-de-loja.md)):
   - **Diretório interno primeiro**: os `data/*.json` (hoje 19 lojas com
     cupons conferidos) são a base de conhecimento do site. Se o nome ou
     o domínio digitado casar com uma loja conhecida, ela aparece como
     candidata **com os cupons já conferidos** dela.
   - **Fora do diretório**: a função `buscar-loja` (Netlify) procura em
     duas camadas em paralelo — uma fonte pública de busca (Brave → Bing →
     DuckDuckGo Lite) e **domínios prováveis derivados do nome** (ex.:
     "growth suplementos" → `gsuplementos.com.br`), verificados na página
     inicial com proteção SSRF e casamento título/og × termo — e devolve
     **candidatos** (nome, domínio, URL, título, descrição, fonte) para a
     pessoa escolher. A camada de domínios não depende de buscador: é a
     garantia de fluxo quando as fontes bloqueiam o IP da hospedagem
     (aconteceu em produção em 2026-12-20). Candidato externo é
     **sugestão, não garantia de loja oficial** — o site não afirma
     oficialidade sem prova.
   - **Reserva manual**: se nada servir, a pessoa cola o link da loja
     (ou de um produto dela) e adiciona na mão.
3. **Confirmar** — a pessoa vê os candidatos e confirma qual é a loja
   certa (nome + domínio visíveis, para não confundir com homônima ou
   site falso parecido). Nada é salvo sem essa confirmação.
4. **Favoritar** — a loja confirmada entra nas favoritas, salvas só no
   `localStorage` do aparelho. Sem conta, sem sincronizar entre
   aparelhos na v1.
5. **Cupons** — se a loja favoritada está no diretório interno (casamento
   por domínio), os cupons conferidos dela aparecem com selo, condição de
   uso no card, fonte e data da conferência. Se ela ainda não está no
   diretório, a favorita fica guardada sem cupons até entrar na base pela
   checagem diária — aí os cupons passam a aparecer sozinhos, sem a
   pessoa precisar adicionar de novo.

### Mercado Livre: a única loja fixa

O Mercado Livre aparece sempre, mesmo para quem nunca buscou nada, porque
é o link de afiliado do site: todo link do Mercado Livre (loja, página de
cupons, destino de cupom, produto colado) sai com os parâmetros de
afiliado configurados em [`assets/js/config.js`](assets/js/config.js) —
o único ponto de configuração —, com
`rel="sponsored nofollow noopener noreferrer"` e disclosure de comissão
visível, sem custo extra para quem compra e sem nome pessoal no texto
("comissão para quem mantém o site").

**Janela de atribuição: 24 horas após o clique.** A compra precisa ser
concluída em até 24 horas corridas depois de entrar pelo link de afiliado
para contar. Na prática: clicou pelo Radar, saiu e voltou dentro dessas
24 horas, sem clicar em outro link de afiliado no caminho, a atribuição
se mantém; passadas as 24 horas, precisa clicar de novo pelo Radar.
Exceção conhecida: lives do Mercado Livre têm regra própria de 7 dias
(produto no carrinho durante a live, comprado em até 7 dias corridos).
Fonte e limite da confirmação em
[`docs/verificacao-cupons.md`](docs/verificacao-cupons.md).

### Ação secundária: colar link do produto

Continua existindo, como ação secundária: a pessoa cola o link público de
um produto, a função `extrair` lê a página da loja no servidor, limpa os
parâmetros de rastreamento e mostra nome/preço/imagem/categoria quando a
página expõe esses dados — e os cupons daquela loja **se ela estiver no
diretório interno** (casamento por domínio). Produto salvo fica só no
aparelho. No Android, com o PWA instalado, compartilhar um link para o
Radar cai no mesmo fluxo. Detalhe, limites e testes em
[`docs/extracao-link-produto.md`](docs/extracao-link-produto.md) e
[`docs/pwa-share-target.md`](docs/pwa-share-target.md).

## O diretório interno (`data/*.json`) — base, não vitrine

Os três JSONs de dados **não são mais uma grade de lojas para navegar**.
São o diretório interno/base de conhecimento que sustenta o casamento
por nome/domínio e os cupons exibidos nas favoritas:

- `data/meus-sites.json`, `data/marketplaces.json` e
  `data/anunciantes-instagram.json` — 19 lojas na conferência de
  2026-12-20, com **45 cupons (9 confirmados, 35 candidatos não testados,
  1 expirado) e 20 ofertas**, todos com fonte nomeada e data da
  conferência. Os nomes dos arquivos são herança da organização anterior
  (painel "Sites para compras" / marketplaces / anunciantes); o que vale
  é o conteúdo: loja conhecida + domínio + cupons conferidos.
- `data/schema.json` — contrato dos dados; `scripts/validar.py` —
  validador (só stdlib). Validador verde é obrigatório para publicar.
- **Ids estáveis**: a chave da loja (slug) e a do cupom (código, ou título
  quando não há código) não mudam; atualizar o existente em vez de
  duplicar. É o que permite a favorita salva no aparelho continuar
  casando com a loja do diretório rodada após rodada.

Quem mantém o diretório é a **checagem diária** (~10h30
America/Sao_Paulo): ela confere as fontes oficiais primeiro, atualiza os
JSONs seguindo o processo de
[`docs/verificacao-cupons.md`](docs/verificacao-cupons.md) (confirmado só
com fonte oficial + data; candidato sempre rotulado não testado; vencido
vira expirado antes do push; condição de uso obrigatória no card) e
publica com aprovação. Loja nova que entrar no diretório passa a mostrar
cupons para quem já a tinha favoritado por fora dele. A proposta de
ajuste do texto dessa checagem para o novo conceito está em
`docs/verificacao-cupons.md` (proposta, não aplicada por esta frente).

## Selos de cupom (regra da casa)

- **Confirmado** — publicado na própria loja/página oficial (página
  oficial de cupons, página oficial da loja/ofertas ou perfil oficial),
  com data da conferência. Só fonte oficial sustenta este selo.
- **Candidato não testado** — divulgado fora da loja (criador, agregador,
  notícia) ou personalizado por conta/app; nunca apresentado como
  garantido e não testado em checkout. Se a condição de uso não for
  verificável na fonte, o card diz isso explicitamente ("Condição de uso
  não informada/verificada na fonte.") — nunca condição inventada.
- **Expirado** — validade vencida; vira expirado antes do push e fica só
  como histórico.
- **Sem cupom confiável** — nenhum código verificável na conferência
  (só vale para loja conferida do diretório; favorita fora do diretório
  não recebe este selo, recebe "ainda sem cupons na base").

## Limites honestos (não prometer além disso)

- **Candidato externo não é garantia de loja oficial.** A busca fora do
  diretório devolve sugestões de uma fonte pública de busca e/ou de
  domínios prováveis derivados do nome cuja página inicial casou com ele;
  pode vir homônima, revendedor, página de cupons de terceiro ou até site
  falso parecido (domínio estacionado/à venda e parede anti-robô são
  descartados, mas isso não é prova de oficialidade). Por isso o domínio
  aparece na confirmação e quem decide é a pessoa. O site não carimba
  "oficial" nem "verificado" sem prova.
- **Cupom candidato não foi testado** em checkout (regra acima); cupom
  confirmado significa "publicado pela loja oficial na data da
  conferência", não "testado numa compra". Nunca testar com conta de
  ninguém.
- **Sem captura de anúncio do Instagram.** Não há como ler os anúncios
  patrocinados exibidos pessoalmente para alguém; o que existe é
  monitoramento de anunciantes públicos (site/perfil oficial, Biblioteca
  de Anúncios) alimentando o diretório, e o caminho manual de
  colar/compartilhar link. Detalhe em
  [`docs/pesquisa-instagram.md`](docs/pesquisa-instagram.md) — registro
  da pesquisa, não vitrine atual.
- **Favoritas e produtos salvos só no aparelho.** Limpar os dados do
  navegador apaga; trocar de aparelho não leva junto (sem conta na v1).
  O termo de busca de loja vai à função do próprio site, à fonte
  pública de busca e aos domínios prováveis derivados do nome (visita à
  página inicial de cada um) — o texto público e honesto disso é o de
  `privacidade.html`, que precisa acompanhar a função nova antes de ela
  ir ao ar (ver `docs/busca-de-loja.md`).
- **Preço extraído é foto do momento** e cupom exibido junto a produto
  não é verificação em tempo real de que ele se aplica àquele produto.
- **Loja que bloqueia ou exige login** pode recusar leitura pública
  (busca, extração, conferência de cupom). A falha é mensagem honesta,
  sem inventar dado e sem contornar bloqueio/captcha.

## Recursos sem extensão (`extensao.html`)

Um site não coloca botão flutuante dentro da aba de outra loja
(same-origin). O equivalente entregue, sem extensão instalada:

- **Botão flutuante do site** (`assets/js/botao-flutuante.js`): atalhos
  rápidos só nas páginas do Radar.
- **Botão na loja / bookmarklet** (`assets/js/bookmarklet.js`, gerado em
  `assets/js/recursos.js`): favorito `javascript:` que a pessoa toca já
  na aba da loja; reconhece a loja pelo domínio, lê a base pública
  `data/*.json` (CORS aberto só em `/data/*`, ver `netlify.toml`),
  mostra os cupons e — só após clique explícito — testa os códigos um a
  um no campo de cupom, mantendo o melhor, com botão de parar e sem
  nunca finalizar compra, mexer em pagamento ou sobrescrever etiqueta
  de afiliado de outra pessoa. CSP da loja pode bloquear; o plano B é
  copiar o código ou o teste assistido. Sem link para zip/extensão.
- **Histórico de preço local** (`assets/js/radar-recursos.js` + card do
  produto no `app.js`): pontos gravados só neste aparelho ao colar o
  link ou tocar em “Conferir preço agora”, com gráfico SVG, menor preço
  e alerta de queda/alta. Sem conta, sem monitoramento 24h.
- **Teste assistido** (“Testar cupons pra mim”): texto pronto para
  copiar e enviar na conversa; o teste roda no navegador de quem mantém
  o site, com login e aprovação da pessoa, parando antes de pagar.
- Viabilidade e limites: `docs/viabilidade-extensao.md`; pesquisa de
  skills/referências e checklist de QA: `docs/pesquisa-skills-github.md`.

## Arquitetura

**Estática + duas funções, sem build, sem banco, sem login:** HTML/CSS/JS
puro + diretório em `data/*.json` versionado no Git + `localStorage`
para favoritas/produtos salvos/tema, hospedado no Netlify com deploy
automático do GitHub. As funções serverless existem porque o navegador
não consegue fazer essas leituras direto (CORS) nem deve expor chave:

- `netlify/functions/buscar-loja` — busca externa de loja fora do
  diretório (contrato em `docs/busca-de-loja.md`).
- `netlify/functions/extrair` — extração do link de produto colado/
  compartilhado.

Nenhuma das duas guarda o que recebe nem coleta dado pessoal; logs
técnicos padrão da hospedagem são o que `privacidade.html` descreve.
Detalhe e justificativa em
[`docs/arquitetura-publicacao.md`](docs/arquitetura-publicacao.md).

**Supabase é evolução, não v1:** `supabase/schema.sql` traz o desenho com
RLS para quando houver necessidade real (sincronizar favoritas entre
aparelhos, login, alerta). Não foi aplicado em projeto nenhum.

```
radar-de-compras/
├── index.html · privacidade.html · termos.html
├── manifest.webmanifest · sw.js            ← PWA instalável + share target
├── assets/css/styles.css
├── assets/js/app.js · config.js · tema.js · pwa.js  ← config.js = ponto único do afiliado
├── assets/img/logo.svg · favicon.svg · og.png · ícones PNG do manifest
├── data/meus-sites.json · marketplaces.json · anunciantes-instagram.json
│                                           ← diretório interno (base de cupons), não vitrine
├── data/schema.json                        ← JSON Schema do contrato de dados
├── scripts/validar.py                      ← validador (só stdlib)
├── scripts/testar-extrair.mjs              ← testes da função de extração
├── supabase/schema.sql                     ← desenho de evolução com RLS (não aplicado)
├── netlify/functions/buscar-loja.js        ← busca externa de loja (docs/busca-de-loja.md)
├── netlify/functions/extrair.js            ← extração do link de produto
├── netlify.toml                            ← CSP/headers de segurança e cache
├── robots.txt
└── docs/                                   ← busca de loja, verificação, extração, PWA,
                                              arquitetura/publicação e pesquisas (registro)
```

## Como rodar, validar e publicar

### Rodar local

- Site estático simples: `python3 -m http.server` na raiz abre as
  páginas, mas as funções (`buscar-loja`, `extrair`) **não** rodam nele —
  busca externa e barra de link vão falhar; isso é esperado.
- Com funções: `npx netlify dev` na raiz (sem build command, publish
  `.`), que serve site e funções no mesmo endereço local. Amostras para
  testar: loja do diretório pelo nome; loja fora do diretório (candidatos
  para confirmar, sem selo de oficial); termo sem resultado (reserva
  manual); link de produto de loja conhecida e de loja fora do
  diretório; produto do Mercado Livre saindo com afiliado; link com
  rastreamento saindo limpo; link inválido/loja que bloqueia falhando com
  mensagem honesta. Salvar favorita/produto, recarregar e conferir que
  persiste; remover e conferir que some.

### Validar

1. `python3 scripts/validar.py` — verde e sem avisos é obrigatório antes
   de qualquer push que mexa em dados.
2. `node scripts/testar-extrair.mjs` — lógica da extração (SSRF, limpeza
   de rastreamento, caso real); sem rede no ambiente, o caso real sai
   como INCONCLUSIVO com diagnóstico, nunca sucesso fingido.
3. `node scripts/testar-buscar-loja.mjs` — busca de loja (termo, domínio
   provável, fontes e bloqueios).
4. `node scripts/testar-recursos.mjs` — histórico de preço, pedido
   assistido e bookmarklet (motor, DOM simulado de produto/carrinho,
   nunca clicar em finalizar/pagar).
5. `node --check` nos JS; sem script/style inline, sem emoji, sem
   recurso externo (CSP estrita do `netlify.toml`).

### Publicar (sempre com aprovação)

1. Validar local (acima) e conferir o diff: nada sensível, nenhum nome
   pessoal em arquivo do site/repo (só a etiqueta de afiliado dentro do
   link do Mercado Livre permanece, em `assets/js/config.js`).
2. Commit/push na `main` **com aprovação de quem mantém o site**; o
   Netlify republica sozinho (deploy automático, publish na raiz, sem
   build). Funções em `netlify/functions/` são detectadas no mesmo
   deploy.
3. Conferir no ar: busca de loja conhecida e desconhecida, confirmação e
   favorita persistindo, Mercado Livre fixo com afiliado e disclosure,
   barra de link, `privacidade.html`/`termos.html` descrevendo o
   comportamento novo (busca externa incluída), CSP/headers, e o visual
   no celular com assets versionados (cache-busting — lição do
   `AGENTS.md`: HTML novo com CSS/JS velho em cache quebra a tela;
   subir `?v=` dos assets e a versão do cache do `sw.js` na mesma
   rodada). Checklist pós-deploy da busca em `docs/busca-de-loja.md`.
4. Rollback: reverter o commit no GitHub (deploy automático republica)
   ou rollback pelo painel do Netlify.

## Como este site foi construído (estrutura de agentes)

Regra permanente de quem mantém o site (2026-12-20): sites sempre com
estrutura de agentes, skills e hierarquia — coordenador distribui
frentes especializadas, integra e faz a supervisão de qualidade antes de
entregar, publicando no GitHub/Netlify. Foi assim na v1 (dados/fontes,
front, arquitetura/segurança/publicação, QA independente) e continua
nesta virada de conceito (front, funções, dados/documentação).

## Testes e registros

- Conferência de 2026-12-20, ajustada em 2026-12-21: 19 lojas, 20 ofertas, 45 cupons
  (9 confirmados, 35 candidatos, 1 expirado) no diretório interno;
  os 3 cupons candidatos e a oferta do Mercado Livre saíram — o ML aponta
  para a central oficial de cupons com o afiliado, sem código não verificado;
  validador verde e sem avisos nessa rodada.
- As pesquisas que originaram o diretório estão em
  `docs/pesquisa-marketplaces.md` e `docs/pesquisa-instagram.md`:
  **registro histórico** de fontes, bloqueios e critérios daquela
  conferência — não descrevem uma vitrine atual nem substituem o
  processo vigente de `docs/verificacao-cupons.md`.

## Contagem anônima de uso (29/12/2026)

- Cliques em **Copiar cupom** e **Lembrar antes de vencer** (botão .ics e
  link do Google Agenda) são contados de forma **agregada**: total por
  ação, por origem do link (`?origem=`/`utm_source=`, ex.: `compartilhar`;
  sem código = `direto`) e por dia (60 dias). Sem IP, cookie,
  identificador, código do cupom ou loja — ver `privacidade.html`.
- Implementação: `netlify/functions/contagem.mjs` (Netlify Blobs, store
  `contagem-uso`; dependência em `package.json`) + listener único no
  `assets/js/app.js`. Consulta do agregado: GET
  `/.netlify/functions/contagem`.
- **Sem exibição na página**: número baixo no começo viraria prova social
  fraca; a leitura é pelo endpoint acima. Se um dia fizer sentido mostrar,
  só o total agregado, nunca por pessoa.
- Teste: `node scripts/testar-contagem.mjs`.
