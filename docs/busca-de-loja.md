# Busca de loja — desenho, contrato da função e limites

Documento da virada de conceito do Radar de Compras (2026-12-20): o site
deixou de ser vitrine de lojas prontas e passou a ser **busca de loja →
confirmação → favorita**. Este documento desenha a busca em camadas, o
contrato da função `buscar-loja`, os critérios de filtro/ranking de
candidatos, a honestidade da apresentação, a privacidade e o que
conferir após publicar. Ele **não** descreve código já no ar: front e
função são integrados pelo coordenador a partir deste desenho; se a
implementação divergir, este documento e `privacidade.html`/`termos.html`
mudam **antes** do deploy — nunca publicar texto que descreve o que o
site não faz.

Regra que atravessa tudo: **nenhum nome pessoal em lugar nenhum do
site/repo** (nem em candidato, aviso, disclosure ou documento). A única
exceção é a etiqueta de afiliado dentro do link do Mercado Livre,
configurada em `assets/js/config.js`.

## 1. Busca em camadas

A pessoa digita o nome da loja. A procura acontece nesta ordem, parando
na camada que resolver — e a tela sempre deixa claro **de onde** veio
cada candidato:

### Camada 1 — Diretório interno (`data/*.json`), primeiro

- Os JSONs de dados são a base de conhecimento do site: 19 lojas na
  conferência de 2026-12-20, com domínio e cupons conferidos (selo,
  condição de uso, fonte, data). Não são vitrine: ninguém navega por uma
  grade deles; eles respondem à busca.
- Casamento por **nome** (normalizado: sem acento/caixa, tolerando
  apelido óbvio do próprio cadastro, ex.: "magalu" ↔ Magazine Luiza) e
  por **domínio** (se a pessoa digitar ou colar um domínio/URL, casar
  pelo domínio registrável normalizado — tirar `www.`, respeitar
  `.com.br` — a partir de `url`/`url_cupons`, nunca de `fonte_url`/
  `url_destino` de cupom; regras e armadilhas por loja em
  [`extracao-link-produto.md`](extracao-link-produto.md)).
- Candidato do diretório é o único que pode vir acompanhado de cupons e
  da informação "loja conhecida do Radar, cupons conferidos em <data>".
  Mesmo assim, **a pessoa confirma** antes de favoritar — nome parecido
  pode ser outra loja.
- Se o termo casar com o Mercado Livre, o resultado é a loja fixa, com
  link de afiliado e disclosure (não duplicar como favorita comum sem
  afiliado).

### Camada 2 — Função `buscar-loja` (fora do diretório)

- Se a camada 1 não resolver (ou a pessoa pedir "não é nenhuma dessas"),
  o front chama `POST /.netlify/functions/buscar-loja` com o termo
  digitado. A função consulta **fontes públicas de busca** no servidor (Brave Search, depois Bing, depois DuckDuckGo Lite — DuckDuckGo respondeu anti-robô no ambiente de teste; ver limites)
  (o navegador não faz isso direto: CORS e, se a fonte exigir chave, a
  chave nunca vai para o front) e devolve candidatos normalizados.
- Candidato externo é **sugestão para confirmar**: nome, domínio, URL,
  título e descrição do resultado. Não vem com cupom, não vem com selo
  de oficial e não entra no diretório por ter sido buscado/favoritado.
- Favoritar um candidato externo guarda nome + domínio + URL **só no
  aparelho**. Se um dia essa loja entrar no diretório interno pela
  checagem diária, o casamento por domínio faz os cupons aparecerem na
  favorita já salva, sem ação da pessoa.

### Camada 3 — Reserva manual (colar link)

- Se a busca externa não trouxer nada útil (ou falhar), a pessoa cola o
  link da loja — ou de um produto dela, que cai no fluxo de extração
  existente — e adiciona na mão, confirmando nome/domínio extraídos do
  link. É a reserva que garante que nenhuma loja fica de fora por falha
  de busca.
- Link colado passa pelas mesmas regras de sempre: limpar parâmetros de
  rastreamento, só `http`/`https`, nunca tratar link de agregador/
  encurtador como se fosse a loja sem resolver o destino.

## 2. Contrato da função `buscar-loja`

```http
POST /.netlify/functions/buscar-loja
Content-Type: application/json

{ "termo": "nome da loja digitado" }
```

Resposta de sucesso (HTTP 200):

```json
{
  "ok": true,
  "candidatos": [
    {
      "nome": "Nome sugerido da loja",
      "dominio": "loja.com.br",
      "url": "https://www.loja.com.br/",
      "titulo": "Título do resultado na fonte de busca",
      "descricao": "Descrição curta do resultado, como veio da fonte",
      "fonte": "busca"
    }
  ],
  "avisos": ["texto curto para a tela, quando houver algo a dizer"]
}
```

Resposta de erro (HTTP 4xx/5xx, corpo sempre JSON):

```json
{
  "ok": false,
  "erro": "codigo_curto",
  "mensagem": "Mensagem honesta e curta para a pessoa",
  "avisos": []
}
```

Regras do contrato:

- **`termo`**: texto livre, aparado, com tamanho máximo razoável (ex.:
  80 caracteres); vazio/curto demais → `ok:false` sem chamar a fonte.
  A função trata o termo como texto de busca, nunca como URL para
  buscar diretamente (isso é o fluxo de extração, com proteção SSRF
  própria) nem como comando.
- **`candidatos`**: lista (pode ser vazia — busca sem resultado é
  sucesso com lista vazia + aviso, não erro). No máximo um punhado
  (ex.: 8), já filtrados e ordenados pelos critérios da seção 3,
  deduplicados por domínio registrável.
- **`nome`**: sugestão derivada do resultado (título limpo ou domínio);
  é o nome que a pessoa pode corrigir na confirmação, não um fato.
- **`dominio`**: domínio registrável normalizado (sem `www.`, sem
  caminho) — é a chave de casamento com o diretório e com a favorita
  salva. **`url`**: URL do resultado, só `http`/`https`, sem parâmetros
  de rastreamento quando der para limpar com segurança.
- **`titulo`/`descricao`**: como vieram da fonte, truncados; são texto
  de terceiro — o front insere com `textContent`/escape, nunca
  `innerHTML` cru (mesma regra dos dados do diretório).
- **`fonte`**: nomeia a fonte pública consultada, para a tela poder
  dizer "sugestões de <fonte>" e para diagnóstico. Sem fonte nomeada,
  candidato não se apresenta.
- **`avisos`**: lista de textos curtos para a tela (ex.: "resultados
  parciais", "fonte de busca indisponível, tente colar o link"). Aviso
  não substitui o rótulo permanente de sugestão (seção 4).
- **Erro nunca inventa candidato**: fonte fora do ar, limite de uso,
  timeout ou resposta ilegível → `ok:false` com mensagem honesta e a
  reserva manual como caminho. Nada de cache de candidato velho
  fingindo ser busca nova; se houver cache técnico de curta duração na
  função, ele não muda o rótulo de sugestão nem a data de nada (não há
  "conferido em" para candidato externo).
- **Sem estado e sem guardar**: a função não grava termo, candidato nem
  quem buscou; não cria conta, não escreve no diretório. Logs técnicos
  padrão da hospedagem são os descritos em `privacidade.html`.

## 3. Filtro e ranking de candidatos

Objetivo: mostrar poucas sugestões úteis, com o domínio em destaque,
sem empurrar lixo nem página de terceiro como se fosse a loja.

**Filtrar fora (não apresentar como loja):**

- Resultado que não é site de loja: agregador de cupons, notícia,
  comparador de preço, rede social, vídeo, app store, página de
  reclamação/avaliação, encurtador. Se a fonte só trouxer isso, lista
  vazia + aviso + reserva manual é melhor que candidato errado.
- URL não `http`/`https`, domínio inválido, resultado sem domínio
  identificável.
- Duplicado do mesmo domínio registrável (fica o melhor resultado dele)
  e candidato que já é loja do diretório (esse vem pela camada 1, com
  cupons — não duplicar como externo sem cupom).
- Domínio claramente de outro país quando houver equivalente brasileiro
  no resultado e o termo indicar loja do Brasil — rebaixar ou excluir
  com aviso, nunca apresentar o estrangeiro como se fosse o nacional
  (mesma armadilha de Samsung/Amazon/Nike em
  `extracao-link-produto.md`).

**Ordenar (ranking), do mais para o menos provável:**

1. Domínio contém o termo normalizado (nome da loja no domínio) —
   sinal mais forte de ser a própria loja.
2. Título do resultado começa com/é o nome buscado, sem sufixo de
   agregador ("cupom", "desconto", "avaliações" no título rebaixam).
3. Domínio `.com.br`/`.br` para termo em pt-BR, salvo marca conhecida
   global.
4. Página inicial da loja acima de página interna profunda; URL curta e
   limpa acima de URL cheia de parâmetro.
5. Descrição que fala da própria loja ("loja oficial", categorias,
   frete) acima de descrição genérica — como **sinal de ranking**, nunca
   como prova para rotular "oficial" na tela.

Empate ou dúvida não se resolve com selo: apresentam-se os candidatos
lado a lado, domínio visível, e a pessoa confirma. Se os dois primeiros
forem muito parecidos (homônimas, domínio com grafia trocada), o aviso
da tela reforça conferir o domínio letra a letra — é a defesa contra
site falso parecido, e ela é da pessoa, com a informação na frente.

## 4. Honestidade: sugestão ≠ oficial

- Candidato externo aparece rotulado como **sugestão de busca, não
  confirmada como loja oficial**, com a fonte nomeada. O site não usa
  "oficial", "verificada" ou selo equivalente para candidato externo —
  oficialidade só se afirma com prova (loja no diretório com fonte
  oficial conferida, no processo de `verificacao-cupons.md`).
- Favoritar não muda o status: favorita fora do diretório é "loja que
  você adicionou", sem cupons e sem selo, até entrar na base. A tela
  diz isso ("ainda sem cupons na base do Radar") em vez de "sem cupom
  confiável", que é selo de loja conferida.
- Cupom só aparece para loja do diretório, com o selo de sempre
  (confirmado/candidato não testado/expirado), condição de uso no card,
  fonte e data. Busca de loja nunca gera cupom.
- A confirmação é da pessoa e é explícita: nada entra nas favoritas por
  ter sido buscado, clicado ou extraído de link colado sem ela confirmar
  nome + domínio.

## 5. Privacidade

- **O termo de busca sai do aparelho**: vai à função `buscar-loja` do
  próprio site e dela à fonte pública de busca consultada. Isso precisa
  estar dito em `privacidade.html` **antes** de a função ir ao ar, no
  mesmo tom direto do resto da página: o que vai (só o termo digitado),
  para onde (função do site → fonte pública nomeada), e o que não vai
  (favoritas, produtos salvos, histórico). Se a fonte de busca mudar, a
  página muda junto.
- **Favoritas e produtos salvos só no aparelho** (`localStorage`): não
  sobem para servidor, não sincronizam, somem ao limpar os dados do
  navegador. A função não recebe a lista de favoritas — casamento com o
  diretório é feito no aparelho, com os JSONs públicos.
- A função não guarda termo nem resultado; a hospedagem pode registrar
  logs técnicos padrão de acesso, conforme `privacidade.html`. Termo de
  busca é texto que a pessoa digitou: orientar a não digitar dado
  pessoal (nome, documento, endereço) no campo de loja — o campo é para
  nome de loja.
- Sem analytics/pixel novo por causa da busca; se um dia entrar, CSP +
  privacidade mudam antes, como já é a regra do site.

## 6. Limites

- **Fonte pública de busca tem limite**: cota, bloqueio, resultado
  parcial, loja pequena/nova fora do índice, homônima mais famosa
  dominando o resultado. Busca vazia não significa que a loja não
  existe — significa "não achei; cole o link".
- **Sem contornar bloqueio**: se a fonte bloquear ou exigir chave/conta
  fora do desenho, a função falha com mensagem honesta; nada de raspar
  buscador em volume, rotacionar identidade ou contornar captcha/ToS.
  Trocar de fonte é decisão registrada aqui e em `privacidade.html`.
- **Candidato não é conferência**: ninguém verificou se o domínio é da
  loja, se vende de verdade ou se é seguro comprar lá. O Radar ajuda a
  achar e a guardar; a decisão de compra continua sendo conferir na
  loja (preço final, validade, condições), como dizem os termos.
- **Diretório cresce pela checagem, não pela busca**: loja favoritada
  por muita gente não entra sozinha na base; entra quando a checagem
  diária a conferir pelas fontes oficiais e ela passar no validador,
  com aprovação para publicar.

## 7. O que conferir após publicar

1. **Camadas**: buscar loja do diretório pelo nome e pelo domínio
   (candidato vem com cupons e data); buscar loja fora do diretório
   (candidatos rotulados como sugestão, com fonte, sem selo de oficial);
   termo sem resultado e fonte indisponível (mensagem honesta + reserva
   manual funcionando).
2. **Confirmação/favorita**: confirmar salva só no aparelho (recarregar
   mantém; limpar dados do navegador apaga); cancelar não salva nada;
   favorita fora do diretório mostra "ainda sem cupons na base", sem
   selo de loja conferida; Mercado Livre continua fixo, com afiliado e
   disclosure, e não duplica.
3. **Contrato**: no painel do Netlify, aba **Functions**, `buscar-loja`
   existe no deploy; respostas seguem o contrato da seção 2 (erro em
   JSON, lista vazia é sucesso com aviso); logs só para erro técnico —
   termo de visitante não é dado para ficar revisando.
4. **Segurança/CSP**: chamada só à própria origem
   (`/.netlify/functions/buscar-loja`); título/descrição de candidato
   renderizados como texto (testar resultado com HTML no título); URL de
   candidato só `http`/`https`; nenhum script/style inline novo.
5. **Texto público**: `privacidade.html` descreve o termo de busca indo
   à função e à fonte pública nomeada, e `termos.html` mantém
   sugestão ≠ oficial e conferir na loja; datas de "Atualizado em"
   trocadas nas duas. Nenhuma página pode continuar descrevendo a
   vitrine antiga nem dizer que nada é enviado a servidor.
6. **Cache/assets**: assets versionados (`?v=` novo) e versão do cache
   do `sw.js` subidos na mesma rodada; conferir no celular, inclusive no
   PWA instalado (fechar e reabrir entrega a versão nova; função nunca
   respondida do cache). Só pedir o teste de quem mantém o site depois
   dessa conferência.
7. **Nome pessoal**: varrer o que foi publicado (páginas, JS, JSONs,
   docs) e confirmar que não há nome pessoal em lugar nenhum — só a
   etiqueta de afiliado dentro do link do Mercado Livre.
