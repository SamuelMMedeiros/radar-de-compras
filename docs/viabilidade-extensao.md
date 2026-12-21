# Recursos de extensão sem extensão instalada — viabilidade (site + agente)

Pesquisa de 2026-12-20. **Decisão de rumo:** não haverá extensão pública
para instalar. O Radar de Compras (site/PWA) deve oferecer, na medida do
possível, os mesmos recursos que extensões de cupom/preço oferecem —
histórico de preço, alerta, cupons conferidos e teste de cupom — e a parte
que só um navegador de verdade consegue fazer roda no **navegador do agente
(Muse), com login e aprovação de quem mantém o site**, como serviço
assistido pessoal, não como recurso público.

Resposta curta à pergunta "é possível?": **quase tudo, sim — com uma
fronteira dura.** Um site sozinho não consegue entrar na aba da loja, ler o
carrinho logado de outra pessoa nem aplicar cupom no checkout dela (é a
política de mesma origem do navegador, e é uma proteção, não um bug).
Quem cruza essa fronteira é: (a) o agente no navegador assistido, para o
próprio dono; ou (b) um bookmarklet que a própria pessoa aciona na página
da loja. Todo o resto — histórico, alerta, base de cupons, extração de
preço por link — o site + funções serverless + cron fazem sem extensão.

Regras do projeto que valem em todas as rotas abaixo:

- **Afiliado só por ação explícita, com disclosure visível, nunca
  silencioso.** Nada de sobrescrever cookie/etiqueta de afiliado de outra
  pessoa, nada de injetar parâmetro em navegação que a pessoa não pediu.
  Hoje o único afiliado é o Mercado Livre fixo, com janela de atribuição
  de 24h após o clique (ver README e `docs/verificacao-cupons.md`).
- **Teste de cupom só no carrinho do próprio usuário, iniciado por ele**,
  parando antes de qualquer pagamento.
- **Nunca mostrar o nome de quem mantém o site** — no site, no repositório
  nem em qualquer peça derivada. Disclosure é "comissão para quem mantém
  o site".

## 1. Como os grandes fazem (inspiração, não modelo copiável)

### Honey (PayPal) — teste automático de cupom

A extensão mantém uma base enorme de códigos (enviados por usuários,
parceiros e coleta própria) e, no checkout, testa os códigos um a um no
carrinho da própria pessoa e aplica o que mais baixa o total. A receita
vem de comissão das lojas parceiras via redes de afiliados (Rakuten,
ShareASale, Impact, CJ etc.), repartida em parte como pontos. O ponto
fraco histórico: a atribuição é "último clique", e em dez/2024 uma
investigação acusou o Honey de substituir o cookie de afiliado de
criadores pelo seu ao clicar no popup, mesmo sem desconto — o que gerou
processos ainda em curso e fez o Google endurecer a política da Chrome
Web Store em 2025 (ver §5). Moral para o Radar: o teste de cupom em si é
legítimo e útil; o que queima é afiliado silencioso. Fontes:
<https://y10.ai/blog/promo-code-ai/>,
<https://comparecost.com/guides/coupon-extensions/>,
<https://www.mobilegamer.com.br/2024/12/extensao-de-navegador-roubou-dinheiro-de-influenciadores-por-anos-e-eles-mesmo-a-divulgaram.html>

### Méliuz — cashback + cupom na extensão

Modelo: a pessoa ativa o cashback (site, app ou extensão) antes de
comprar; a loja paga comissão ao Méliuz pela venda atribuída; parte volta
para a pessoa como saldo resgatável a partir de R$ 20, após a loja
confirmar a compra (dias a semanas). A extensão avisa em loja parceira,
ativa o cashback com um clique e testa/aplica cupons automaticamente. A
própria listagem na Chrome Web Store declara o desenho correto:
monetização por links/códigos de afiliado, com inserção de parâmetros e
cookies **só após ação prévia e consentimento explícito** — exatamente a
regra do Radar. Limites honestos do modelo: cupom de fora pode anular o
cashback, outras extensões de desconto podem cancelar a atribuição, e
tudo depende de acordo comercial loja a loja. Fontes:
<https://chromewebstore.google.com/detail/m%C3%A9liuz-cashback-e-cupons/jdcfmebflppkljibgpdlboifpcaalolg>,
<https://www.meliuz.com.br/extensao>,
<https://ajuda.meliuz.com.br/hc/pt-br/articles/12289790176276-Dicas-para-n%C3%A3o-perder-o-cashback>

### Zoom / Buscapé — comparador com histórico de preço

Não testam cupom no carrinho: comparam ofertas de lojas parceiras
(feeds/acordos, não raspagem solta), mostram gráfico de histórico
(40 dias a 1 ano), veredito "preço bom/baixo/caro" e alerta de queda;
receita de comissão por venda originada + publicidade, com cashback
próprio em cima. É o recurso que mais interessa ao Radar — e o mais caro
de replicar fielmente, porque o histórico deles nasce de coleta contínua
em escala e de relação comercial com as lojas (ofertas da Amazon, por
exemplo, ficam fora do gráfico). Sem feed de loja, o histórico do Radar
só pode ser o dos produtos que alguém salvou e que o site rechecou —
menor, mas honesto. Fontes:
<https://www.zigg.com.br/tutorial/como-saber-se-desconto-e-real/>,
<https://aitecnologia.net/historico-de-preco-promocao-real/>,
<https://365on.com.br/2026/02/23/usar-comparadores-preco-online-tutorial/>

### Pelando — comunidade de ofertas

Usuários postam promoções, a comunidade vota (esquenta/congela), há lista
de desejos com alerta por palavra-chave. Não tem cashback próprio nem
gráfico de histórico; receita de afiliação nos links e destaque pago. A
lição aproveitável é curadoria + alerta, não a escala: sem comunidade, o
equivalente no Radar é a checagem diária curada que alimenta os
`data/*.json`. Fontes:
<https://canaltech.com.br/apps/melhores-aplicativos-cupons-desconto-ofertas/>,
<https://alloyal.com.br/blog/plataforma-de-descontos>

### Cuponomia — cupons testados + cashback

Catálogo de cupons de milhares de lojas (testados pela equipe antes de
publicar, segundo a empresa), extensão que avisa na loja e testa os
cupons no carrinho, e cashback com saque a partir de R$ 20. Receita:
comissão das lojas, parte repassada como cashback. É o meio-termo entre
Honey e Méliuz — e confirma que "cupom conferido com fonte e data", que o
Radar já faz, é o ativo central; a extensão é só a entrega. Fontes:
<https://acervodigital.net/como-economizar-dinheiro-nas-suas-compras-online-com-a-cuponomia/>,
<https://gilbertosales.com.br/blog/melhor-site-de-cupom-de-desconto/>

### Keepa / CamelCamelCamel — histórico dentro da página (Amazon)

Extensão injeta o gráfico de histórico na página do produto e oferece
alerta por preço-alvo; Keepa é freemium (dados avançados pagos),
CamelCamelCamel é gratuito financiado por afiliação Amazon. Funcionam
porque monitoram **uma** loja em profundidade, com base própria coletada
ao longo de anos. Para o Radar, a versão viável é o gráfico do produto
salvo, montado das rechecagens — sem prometer cobertura de catálogo.
Fontes: <https://baratex.app/camelcamelcamel-vs-keepa/>,
<https://extensionto.com/blog/best-price-tracker-extensions-chrome-2026>

**Síntese:** todos vivem de comissão de afiliado/cashback com acordo
comercial por loja. O Radar tem um único acordo (Mercado Livre) e nenhuma
estrutura de pagamento de cashback (conta, antifraude, repasse, suporte).
Portanto: copiar os **recursos** (histórico, alerta, cupom conferido,
teste assistido), não o **modelo de receita**. Cashback próprio fica fora
(ver §6).

## 2. Recurso a recurso, sem extensão instalada

### 2.1 Histórico de preço + alerta — viável no site

O Radar já tem a peça difícil: `netlify/functions/extrair.js` lê a página
pública do produto no servidor (Shopify `/products/<handle>.js`, JSON-LD,
Open Graph), com proteção SSRF, sem cookies e com timeout curto. A partir
daí há três degraus, do mais simples ao mais completo:

1. **Histórico local no aparelho (sem servidor, sem login).** Cada vez
   que a pessoa cola/compartilha o link ou abre o produto salvo, o site
   recheca o preço via `extrair` e acrescenta um ponto (data, preço,
   fonte da leitura) ao histórico guardado no `localStorage`/IndexedDB.
   Gráfico simples, menor/maior preço, "caiu X% desde que você salvou".
   Privacidade máxima: nada sai do aparelho além da URL pública enviada à
   função de extração (que já é o comportamento atual). Limite: só há
   ponto novo quando a pessoa abre o Radar; queda relâmpago entre visitas
   passa despercebida.
2. **Rechecagem agendada com opt-in (servidor, sem login).** A pessoa
   toca "vigiar preço" num produto salvo; o site guarda no servidor só o
   necessário — URL pública do produto, preço-alvo e um identificador
   anônimo do aparelho (token gerado no cliente, sem nome/e-mail) — em
   Netlify Blobs (chave-valor, zero configuração) ou Supabase. Uma
   Scheduled Function do Netlify (cron, disponível em todos os planos,
   limite de 30s por execução, só roda no deploy publicado) recheca os
   produtos vigiados em lotes pequenos, reaproveitando a lógica do
   `extrair`, e grava os pontos. Alerta por Web Push: no Android/Chrome
   funciona com service worker + permissão, sem precisar instalar o PWA
   (instalar ajuda a permissão não ser revogada); no iPhone exige PWA na
   tela inicial (iOS 16.4+). Custo: dentro dos créditos do plano gratuito
   enquanto forem poucos produtos/pessoas; cada rechecagem é um fetch
   curto. Fontes:
   <https://docs.netlify.com/build/functions/scheduled-functions/>,
   <https://www.mobiloud.com/blog/pwa-push-notifications/>,
   <https://larapush.com/blog/pwa-push-notifications/>
3. **Supabase com login (depois, se houver conta).** O desenho já existe
   em `supabase/schema.sql` (favoritos/alertas com RLS, catálogo continua
   nos JSONs). Só vale quando sincronizar entre aparelhos for pedido
   real. Atenção ao plano gratuito: 500 MB de banco, 2 projetos ativos e
   **pausa após ~1 semana de pouca atividade** (restaurável por até
   1 ano), sem backup automático — aceitável para alerta pessoal, ruim
   como promessa pública. Fontes:
   <https://stacksmesh.com/resources/supabase-pricing>,
   <https://wowsql.com/blog/supabase-free-tier-limits>

Riscos honestos do histórico por rechecagem:

- **Preço lido ≠ preço pago.** Página pública mostra preço à vista/Pix ou
  parcelado conforme a loja; frete, cupom aplicado, preço de assinante e
  variação escolhida podem não estar na leitura. O gráfico precisa rotular
  "preço público lido na página, sem frete/cupom" e guardar a fonte de
  cada ponto, como já se faz com cupom (fonte + data).
- **Bloqueio de robô.** Lojas grandes podem responder captcha/403 ao IP da
  hospedagem (já aconteceu com buscadores na função `buscar-loja`).
  Rechecagem que falha vira "não consegui conferir", nunca preço inventado
  nem ponto repetido fingindo leitura nova.
- **Termos das lojas.** Ler página pública de produto que a própria pessoa
  colou, em ritmo baixo e identificado, é muito diferente de raspar
  catálogo. Manter: só URLs que alguém salvou/vigia, frequência modesta
  (ex.: 1–2×/dia), User-Agent identificado, sem contornar captcha nem
  login. Se uma loja bloquear, ela sai da rechecagem automática e fica só
  no histórico local manual.
- **Privacidade.** Guardar URL vigiada no servidor é guardar intenção de
  compra. Por isso: opt-in explícito por produto, token anônimo, botão de
  parar de vigiar que apaga o registro, nada de URL com parâmetro de
  conta/pedido (limpar rastreamento antes de salvar, como o `extrair` já
  faz), e texto claro em privacidade.html antes de ligar.

### 2.2 Testar cupons — três rotas, só duas cruzam a fronteira

**(a) Agente no navegador do Muse, assistido (a rota escolhida para uso
pessoal).** Quem mantém o site pede na conversa; o agente abre a loja no
navegador dele, com o login do próprio dono (feito pelo dono, sessão
persistente), monta/abre o carrinho dele, testa os cupons da base do Radar
um a um no campo de cupom, compara o total e **para antes de pagamento**,
devolvendo qual cupom funcionou e o total com/sem. É, na prática, "a
extensão rodando no navegador do Muse": mesma mecânica do Honey
(digitar código, aplicar, ler total), sem instalar nada no aparelho.
Vantagens: funciona hoje, em qualquer loja que o navegador abra, inclusive
checkout logado; resultado real, não promessa; e cada teste alimenta a
curadoria (cupom candidato vira confirmado/expirado na base, com data).
Limites e riscos, sem maquiagem:

- **Não escala e não é recurso público.** É um serviço assistido para uma
  pessoa. Oferecer "testamos no seu carrinho" para visitantes exigiria
  login/senha de terceiros — **nunca** coletar credencial de visitante;
  essa porta fica fechada por desenho.
- **Conta e termos.** Automação na própria conta, a pedido do dono,
  parando antes de pagar, é uso assistido; mesmo assim lojas podem
  disparar captcha, verificação ou travar a sessão, e os termos de cada
  loja podem restringir automação. Regra prática: ritmo humano, poucos
  cupons por vez (só os da base, nada de força bruta de códigos), parar
  no primeiro captcha/verificação e devolver a tela para o dono.
- **Efeitos colaterais no carrinho.** Aplicar cupom pode consumir cupom de
  uso único, trocar um desconto já aplicado ou mudar frete/prazo. O
  procedimento precisa registrar o estado inicial, testar do menor para o
  maior impacto quando possível, e ao final deixar aplicado só o melhor —
  avisando o que ficou aplicado. Cupom de uso único só testa com
  autorização explícita naquele momento.
- **Afiliado.** O teste não pode virar desculpa para trocar atribuição:
  entrar na loja pelo link de afiliado só quando o dono pedir/clicar, com
  disclosure; nunca reescrever cookie no meio do checkout.

**(b) Bookmarklet na página da loja (opcional, experimental).** Um favorito
`javascript:` que a pessoa aciona já dentro do carrinho da loja: ele roda
no contexto da página, então consegue preencher o campo de cupom e clicar
em aplicar, testando uma lista curta de códigos (embutida no favorito ou
buscada dos `data/*.json` públicos do Radar, se a CSP da loja deixar).
É a única rota "para qualquer pessoa" sem extensão — e mesmo assim é
frágil:

- **Android é o gargalo.** Chrome Android não tem barra de favoritos:
  instalar exige salvar um favorito qualquer e editar o endereço na mão;
  para rodar, é preciso tocar na barra de endereço, digitar o nome do
  bookmarklet e tocar na sugestão com estrela (abrir pela tela de
  favoritos não executa na aba). Funciona, mas é atrito alto para o
  público mobile-first do Radar. Fontes:
  <https://snippetkit.com/guides/run-javascript-bookmarklets-ios-safari-android-chrome/>,
  <https://www.marqly.com/pt/ferramentas/gerador-de-bookmarklets>,
  <https://www.sitelint.com/blog/bookmarklets-for-enhancing-productivity-in-the-browser>
- **CSP da loja pode bloquear.** Bookmarklet roda com os privilégios da
  página: política de segurança estrita pode impedir o script ou a busca
  da lista de cupons, e a falha é silenciosa (nada acontece). Lojas
  grandes tendem a ter CSP mais fechada justamente no checkout. Fontes:
  <https://www.ctrlshiftcopy.com/blog/chrome-extension-vs-bookmarklet>,
  <https://github.com/tonyfast/anno>
- **Confiança.** Pedir para alguém colar código `javascript:` no navegador
  é pedir confiança cega — o mesmo gesto que golpes ensinam. Se um dia
  existir, precisa ser código curto, legível, publicado no repositório,
  sem afiliado embutido e com explicação do que faz; e nunca como caminho
  principal.
- **Seletores quebram igual.** Campo de cupom e total mudam de nome a cada
  redesign da loja; bookmarklet desatualizado falha em silêncio e a pessoa
  não tem como atualizar sem reinstalar o favorito.

**(c) O que o site sozinho não consegue (declarar, não disfarçar).**
Por mesma origem, o site não lê nem altera página de outra loja aberta na
aba da pessoa, não vê carrinho logado, não aplica cupom no checkout dela,
não detecta "você está numa loja parceira" enquanto ela navega, e não
ativa cashback/atribuição em segundo plano. Qualquer site que prometa
isso sem extensão/bookmarklet/agente está, no mínimo, exagerando. O que o
site faz em vez disso: mostra os cupons conferidos da loja com condição
de uso e botão de copiar, link direto para a página oficial de cupons, e
— no Mercado Livre — o link de afiliado explícito com disclosure e aviso
da janela de 24h.

### 2.3 Base de cupons como "API pública" — já existe

Os `data/*.json` publicados no Netlify já são JSON público, versionado no
Git, com id estável, status (confirmado/candidato/expirado), condição de
uso, fonte e data de conferência, atualizados pela checagem diária. É
essa base que alimenta site, bookmarklet (se existir) e o agente no teste
assistido — uma fonte só, sem backend novo. Cuidados: manter cache com
revalidação (já está no `netlify.toml`), nunca colocar segredo nesses
arquivos (a raiz do repo é publicada) e tratar cupom candidato como
"não testado" em qualquer superfície.

## 3. O material de extensão recebido — o que aproveitar e o que não

A pasta de material (README Manifest V3 + código-base) serviu de
inspiração de mecânica: content script que lê preço, motor que testa
códigos comparando o total, seletores por loja, e as boas práticas de
menor privilégio, sem código remoto executável e transparência de
afiliado. Como verdade técnica, não: os seletores de Amazon/Mercado Livre
são exemplos não verificados, os cupons do popup/backend são fictícios, o
`parsePrice` quebra em preço com milhar ("R$ 1.299,90" vira 1,299), o
teste não restaura o estado inicial do carrinho nem espera o total mudar
de verdade (timeout fixo), e o backend FastAPI em memória não persiste
nada. Nada disso vai para produção; o que fica é o desenho do teste
assistido (§2.2a) e a lista de seletores como ponto de partida a conferir
loja a loja no navegador do agente.

## 4. Arquitetura escolhida: site + agente

```
Pessoa (Android/desktop, sem instalar extensão)
  └─ Radar PWA (Netlify, estático)
       ├─ buscar loja → confirmar → favoritar (localStorage)
       ├─ cupons da base data/*.json (confirmado/candidato, fonte+data)
       ├─ colar/compartilhar link → função extrair (preço público)
       ├─ histórico local do produto salvo (pontos a cada rechecagem)
       ├─ [opt-in] vigiar preço → Blobs (URL pública + alvo + token anônimo)
       │     └─ Scheduled Function recheca 1–2×/dia → Web Push se cair
       └─ Mercado Livre fixo: link de afiliado explícito + disclosure + 24h

Quem mantém o site (uso pessoal assistido)
  └─ Agente no navegador do Muse (login do dono, aprovação por tarefa)
       ├─ teste real de cupom no carrinho do dono, para antes de pagar
       ├─ verificação de seletores/checkout das lojas da base
       └─ checagem diária de cupons → atualiza data/*.json (push aprovado)
```

Princípios: uma base só (`data/*.json` no Git); dado pessoal fica no
aparelho por padrão e só vai ao servidor com opt-in por produto; nenhuma
credencial de visitante é pedida, guardada ou usada; afiliado só por
clique explícito com disclosure; toda leitura de preço/cupom carrega
fonte e data, e falha de leitura é declarada.

Ordem sugerida de construção: (1) histórico local + gráfico no produto
salvo; (2) procedimento documentado do teste assistido (checklist do
agente: estado inicial, ordem dos cupons, parar antes de pagar, registrar
resultado na base); (3) vigiar preço com Blobs + cron + push, atrás de
opt-in e com texto de privacidade; (4) bookmarklet só se houver pedido
real, como experimental desktop-first.

## 5. Por que não extensão pública (registro da decisão)

Mesmo que um dia volte à pauta, os fatos que pesaram: Chrome Android —
onde está o público mobile-first — não instala extensões; o Kiwi Browser,
que fazia isso, foi descontinuado em jan/2025 e não recebe atualizações
de segurança (alternativas mantidas: Firefox Android com catálogo AMO
aberto desde dez/2023 e Edge Android com catálogo próprio limitado, o que
significaria manter/publicar em várias lojas). Na Chrome Web Store, a
conta de desenvolvedor custa US$ 5 uma única vez, a revisão leva de dias
a semanas, Manifest V3 proíbe código remoto executável (só dados JSON
podem vir do servidor) e, desde a política de afiliados de mar/2025
(aplicada a partir de jun/2025), link/código/cookie de afiliado só com
disclosure na listagem e na interface, ação do usuário antes de cada
inserção e benefício direto naquele momento — cupom não encontrado, nada
de afiliado. Ou seja: a extensão pública custaria taxa, revisão,
manutenção de seletores em várias lojas e ainda não chegaria ao celular
da maioria. Fontes:
<https://find-extensions.com/blog/kiwi-browser-extensions/>,
<https://www.web-highlights.com/pt-br/blog/how-to-install-chrome-extensions-on-android/>,
<https://extensionlaunch.com/blog/how-to-publish-a-chrome-extension>,
<https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements>,
<https://extensionlaunch.com/blog/chrome-extension-affiliate-links>,
<https://www.ghacks.net/2023/08/11/firefox-for-android-will-soon-support-all-extensions/>

## 6. Descartado e para depois

- **Extensão pública (Chrome/Firefox/Edge):** descartada pelo rumo atual e
  pelos fatos do §5. Se voltar, nasce MV3 lendo os `data/*.json` como
  dados, afiliado só por ação explícita com benefício — nunca silencioso.
- **Cashback próprio:** descartado. Exige acordo comercial por loja,
  rastreamento com postback, conta para repasse, antifraude e suporte;
  nada disso cabe numa pessoa só sem custo, e prometer cashback sem isso
  seria desonesto.
- **Comparador de catálogo estilo Zoom/Buscapé:** descartado. Sem feed das
  lojas, viraria raspagem em escala — cara, bloqueável e fora dos termos.
  O histórico do Radar é o dos produtos salvos/vigiados, rotulado como tal.
- **Crowdsourcing de preços/cupons de visitantes:** para depois, e só com
  moderação. Dado enviado por qualquer pessoa sem verificação polui a base
  que hoje é conferida; sugestão de cupom já tem desenho no schema do
  Supabase (entra pendente, só publica após curadoria virar JSON).
- **Backend próprio (FastAPI/servidor):** descartado. Funções do Netlify +
  Blobs cobrem extração, cron e vigilância sem servidor para manter nem
  custo fixo.
- **Login/conta no site:** para depois, quando sincronizar favoritos e
  alertas entre aparelhos for necessidade real; o desenho Supabase com RLS
  já existe e espera.

## Fontes principais

- Honey/modelo e controvérsia de cookie: https://y10.ai/blog/promo-code-ai/ ·
  https://comparecost.com/guides/coupon-extensions/
- Méliuz (extensão, disclosure, regras): https://www.meliuz.com.br/extensao ·
  https://ajuda.meliuz.com.br/hc/pt-br/articles/12289790176276-Dicas-para-n%C3%A3o-perder-o-cashback
- Zoom/Buscapé histórico: https://www.zigg.com.br/tutorial/como-saber-se-desconto-e-real/ ·
  https://aitecnologia.net/historico-de-preco-promocao-real/
- Pelando/Cuponomia: https://canaltech.com.br/apps/melhores-aplicativos-cupons-desconto-ofertas/ ·
  https://acervodigital.net/como-economizar-dinheiro-nas-suas-compras-online-com-a-cuponomia/
- Keepa/CamelCamelCamel: https://baratex.app/camelcamelcamel-vs-keepa/
- Bookmarklet Android/CSP: https://snippetkit.com/guides/run-javascript-bookmarklets-ios-safari-android-chrome/ ·
  https://www.ctrlshiftcopy.com/blog/chrome-extension-vs-bookmarklet
- Netlify Scheduled Functions: https://docs.netlify.com/build/functions/scheduled-functions/
- Web Push em PWA/Android: https://www.mobiloud.com/blog/pwa-push-notifications/
- Supabase gratuito/pausa: https://stacksmesh.com/resources/supabase-pricing
- Android sem extensões/Kiwi descontinuado: https://find-extensions.com/blog/kiwi-browser-extensions/
- Política de afiliados da Chrome Web Store (2025): https://extensionlaunch.com/blog/chrome-extension-affiliate-links
- MV3 sem código remoto: https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements
