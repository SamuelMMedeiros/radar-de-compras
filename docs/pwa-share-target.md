# PWA + share target — trechos para privacidade/termos e notas de QA

Documento de integração da frente docs/privacidade/termos (2026-12-20).
`privacidade.html` e `termos.html` também são tocados pela frente de
manifest/versionamento de assets no `<head>`; para não conflitar, esta
frente **não editou as páginas** — os trechos abaixo são o texto exato a
inserir, e o coordenador integra junto do versionamento. Tom e vocabulário
seguem as páginas atuais (pt-BR direto, sem juridiquês, sem promessa
maior que o comportamento real).

**Papel no conceito atual:** compartilhar/colar link é a **ação
secundária** do Radar; o fluxo principal é buscar a loja pelo nome,
confirmar e favoritar (ver [`busca-de-loja.md`](busca-de-loja.md)). Os
`data/*.json` são o diretório interno/base de cupons conhecidos, não uma
vitrine: cupom junto ao produto compartilhado só aparece se a loja estiver
na base (casamento por domínio). Favoritas e produtos salvos ficam só no
aparelho. Este documento continua sendo o registro dos trechos de
privacidade/termos do share target e das notas de QA dele; a integração da
busca de loja exige, além destes trechos, a descrição do termo de busca
indo à função `buscar-loja` e à fonte pública de busca (seção 5 de
`busca-de-loja.md`) — o coordenador junta os dois na mesma publicação.

Contexto assumido (se a implementação divergir, ajustar o texto antes de
publicar — nunca publicar texto que descreve o que o site não faz):

- Share target GET com `title`/`text`/`url`; o link compartilhado **só
  pré-preenche** o campo e pede o toque em "Acompanhar preço" (mudança de
  2026-12-21: nada é extraído automaticamente). Só após o toque vale o
  mesmo fluxo do link colado (`POST /.netlify/functions/extrair`).
- Produto salvo continua só no aparelho (`localStorage`).
- Service worker guarda cópia local da casca (páginas/CSS/JS/ícones) e pode
  guardar a última cópia do diretório interno (lojas conhecidas/cupons) no
  aparelho; offline abre a casca e as favoritas salvas, mas a base pode
  estar desatualizada e busca externa/extração exigem rede.
- Share target só após instalar no Android/Chrome; iOS sem share target e
  sem prompt de instalação.

## (a) `privacidade.html` — trecho exato

### Inserir seção nova

Onde: logo **depois** do fechamento da seção "Colar o link de um produto"
(depois do `</ul>` dela) e **antes** de `<h2>O que o site não faz</h2>`.

```html
    <h2>Compartilhar um link para o Radar (app instalado)</h2>
    <p>Se você instalou o Radar de Compras no Android, dá para <strong>compartilhar um link direto para ele</strong> — por exemplo, a partir de um anúncio no Instagram, usando o botão “Compartilhar” e escolhendo o Radar na lista. Nesse caso acontece <strong>exatamente a mesma coisa que colar o link na barra da tela inicial</strong>: o link compartilhado vai para a mesma função do próprio site, só para buscar a página da loja e extrair nome, preço, imagem e categoria, e o produto encontrado fica <strong>salvo só neste aparelho</strong>. Não é um caminho novo de coleta: vale tudo o que está explicado na seção acima, incluindo o aviso de não compartilhar link de pedido, de conta ou de recuperação de senha.</p>
    <ul>
      <li>O que o Radar recebe do compartilhamento é o que o aplicativo de origem manda: <strong>título, texto e/ou o link</strong>. Ele usa só o link para a extração e <strong>não guarda o título nem o texto</strong> compartilhados.</li>
      <li>Sendo bem direto, como no link colado: o compartilhamento chega pelo endereço da página (aqueles parâmetros depois do “?”), então os <strong>logs técnicos padrão da hospedagem</strong> (Netlify) podem registrar esse endereço, conforme as regras dela. Depois de processar, o Radar limpa esses parâmetros da barra de endereço.</li>
      <li>Instalar o app <strong>não cria conta nem envia seus favoritos, produtos salvos ou adições para servidor nenhum</strong> — eles continuam só no aparelho, como explicado no topo desta página.</li>
    </ul>

    <h2>Cópia local para abrir sem internet</h2>
    <p>Para o Radar abrir mesmo sem rede, o navegador guarda <strong>no seu próprio aparelho</strong> uma cópia da estrutura do site (páginas, estilos, scripts e ícones) e pode guardar a última cópia da base de lojas conhecidas e cupons. Essa cópia <strong>não é enviada para ninguém</strong> e não serve para rastrear você: ela só faz o site abrir offline — e, sem internet, os cupons mostrados podem ser dessa cópia antiga, ou seja, <strong>podem estar desatualizados</strong>. Se você limpar os dados do navegador ou desinstalar o app, a cópia some junto.</p>
```

### Ajustes pontuais no texto existente (mesma integração)

1. Na lista de "O que fica salvo no seu navegador", trocar
   "os <strong>produtos que você salvou</strong> a partir de um link colado
   na barra da tela inicial" por
   "os <strong>produtos que você salvou</strong> a partir de um link colado
   na barra da tela inicial ou compartilhado para o app instalado".
2. No item "Não acessa a sua conta do Instagram nem captura anúncios
   automaticamente: anúncio guardado aqui foi colado manualmente por você."
   (seção "O que o site não faz"), trocar o final por
   "anúncio guardado aqui foi colado ou compartilhado manualmente por você."
3. Atualizar a data em `<p class="updated">` para a data da publicação da
   melhoria (a página promete: "Se esta página mudar, a data no topo muda
   junto.").
4. Opcional, se o coordenador quiser: a meta description pode ganhar
   "Link compartilhado para o app instalado é tratado igual ao colado." —
   não é obrigatório; a atual não afirma nada falso.

## (b) `termos.html` — trecho exato

Faz sentido: offline com dado desatualizado e compartilhamento que pode
trazer link de post (não de produto) são expectativas que os termos já
gerenciam para o link colado; o trecho estende o mesmo combinado sem criar
regra nova.

### Inserir seção nova

Onde: logo **depois** da seção "Produto pelo link colado" e **antes** de
`<h2>Links de afiliado</h2>`.

```html
    <h2>App instalado, compartilhamento e uso sem internet</h2>
    <p>No Android, o Radar de Compras pode ser <strong>instalado como aplicativo</strong> e passar a receber links pelo botão “Compartilhar” de outros aplicativos (por exemplo, de um anúncio no Instagram). Link compartilhado é tratado <strong>igual ao link colado</strong>: nome, preço e imagem são extraídos automaticamente da página da loja naquele momento, com os mesmos limites da seção acima — inclusive o de que, dependendo do que o aplicativo de origem compartilha, o link recebido pode ser o do <strong>post ou anúncio, e não o do produto na loja</strong>, caso em que a extração pode não encontrar produto nenhum. Isso não é defeito do cupom nem garantia de preço: confira sempre na loja.</p>
    <p>Sem internet, o app instalado abre a estrutura do site e o que está salvo no seu aparelho, mas <strong>cupons e ofertas podem vir da última cópia guardada e estar desatualizados</strong> — ou nem carregar, quando exigirem rede. Extrair um link novo e abrir a loja sempre exigem internet. Antes de pagar, confira preço final, validade e condições na loja, principalmente se você viu o cupom offline: vale a <strong>data de conferência</strong> mostrada no card.</p>
    <p>Receber link compartilhado depende do aparelho e do navegador: funciona no <strong>Android com o app instalado</strong>; no iPhone esse recurso não está disponível e o caminho é colar o link na barra da tela inicial. Instalar o app não muda os selos, as fontes nem as datas de conferência dos cupons.</p>
```

### Ajustes pontuais no texto existente (mesma integração)

1. Na seção "Itens que você adiciona", trocar "produtos salvos a partir do
   link colado" por "produtos salvos a partir do link colado ou
   compartilhado".
2. Atualizar a data em `<p class="updated">` para a data da publicação.

## (c) Notas de QA e limites (para o coordenador conferir antes de publicar)

Estado na escrita deste documento (2026-12-20, noite): `manifest.webmanifest`,
`sw.js`, ícones PNG e `assets/js/pwa.js` **ainda não existiam no disco** —
outras frentes em andamento. README e trechos acima descrevem o desenho
combinado; conferir nome de arquivo, estratégia de cache e comportamento
reais na integração e corrigir o texto se algo divergir.

### Instalação e share target (aparelho real, Android/Chrome)

- [ ] Site publicado em HTTPS atende aos critérios de instalação do Chrome
      (manifest válido, ícones nos tamanhos exigidos incluindo `maskable`,
      service worker registrado, `display` standalone) e o convite/menu
      "Instalar app" aparece.
- [ ] Instalado, o Radar aparece na folha de compartilhamento do Android;
      **não** aparece antes de instalar (promessa do README/termos).
- [ ] Compartilhar do Instagram nos caminhos reais: anúncio, post comum e,
      se houver, produto/loja. Registrar o que chega em cada um
      (`url` preenchido? link dentro do `text`? só texto?) — o Instagram
      pode compartilhar o link do post, não o da loja; a falha tem que ser
      mensagem honesta, sem produto inventado.
- [ ] Compartilhar de outro app que manda o link só no `text` (ex.:
      navegador/WhatsApp) e de um que manda `title` + `url` separados.
- [ ] Compartilhamento sem link nenhum (só texto) e com link inválido:
      barra preenchida ou mensagem clara, sem travar nem extrair lixo.
- [ ] App já aberto em segundo plano e app fechado (cold start): os dois
      processam o compartilhamento uma vez só, sem duplicar produto salvo.
- [ ] Depois de processar, a URL fica limpa dos parâmetros
      (`title`/`text`/`url`) e recarregar a página **não** reprocessa o
      compartilhamento.
- [ ] Produto do Mercado Livre via compartilhamento sai com o afiliado e o
      disclosure de sempre; rastreamento do link compartilhado sai limpo,
      igual ao colado.
- [ ] iPhone/iOS: confirmar que nada no site promete instalar/compartilhar
      lá (sem botão ou texto que sugira share target no iOS).

### Service worker, cache e offline

- [ ] Modo avião após uma visita completa: casca abre, favoritos/produtos/
      tema estão lá, cupons aparecem da última cópia ou com aviso honesto
      de falta de rede — nunca tela quebrada nem cupom velho fingindo ser
      atual (data de conferência visível no card).
- [ ] Offline, colar/compartilhar link novo e buscar loja fora do
      diretório falham com mensagem de rede, sem inventar produto nem
      candidato; as funções `/.netlify/functions/extrair` e
      `/.netlify/functions/buscar-loja` nunca são respondidas do cache.
      Favoritas salvas continuam visíveis offline.
- [ ] Atualização: publicar mudança de CSS/JS com `?v=` novo **e** versão de
      cache do `sw.js` nova na mesma rodada; no app instalado, fechar e
      reabrir entrega a versão nova (sem HTML novo com CSS velho — lição do
      `AGENTS.md`) e os caches antigos somem.
- [ ] `data/*.json` novo (diretório interno) aparece com rede
      (network-first) mesmo com o app instalado há dias; cupom vencido não
      volta como válido por cache e favorita de loja que entrou na base
      passa a mostrar os cupons dela.
- [ ] CSP do `netlify.toml` continua estrita e compatível: manifest e
      service worker são da própria origem (`default-src 'self'` cobre
      `manifest-src`/`worker-src`); nenhum script inline novo para registrar
      o SW ou ler os parâmetros.
- [ ] Headers de cache do `netlify.toml` não prendem `sw.js`/`manifest`:
      se `sw.js` ficar preso em cache HTTP longo, atualização futura não
      chega ao aparelho. Conferir `Cache-Control` efetivo dos dois no ar
      (revalidação, como HTML/assets hoje).

### Texto público e coerência

- [ ] Trechos (a) e (b) integrados, datas de "Atualizado em" trocadas nas
      duas páginas e ajustes pontuais aplicados (colado **ou**
      compartilhado) — nenhuma página pode continuar dizendo que anúncio só
      entra colado manualmente depois que o share target entrar no ar.
- [ ] Se a implementação guardar algo além do descrito (ex.: título/texto
      do compartilhamento, imagem de produto em cache), o trecho de
      privacidade muda **antes** do deploy, não depois.
- [ ] README e `docs/busca-de-loja.md` conferem com o comportamento
      final: nomes de arquivo, estratégia de cache, instalação/
      compartilhamento e busca de loja testados no aparelho de quem
      mantém o site antes de pedir o teste dele. Nenhum texto publicado
      descreve vitrine/grade de lojas nem promete captura de anúncio do
      Instagram.
