# Home rica estilo Pelando, Méliuz e Zoom — padrões pesquisados e proposta para o Radar de Compras

> Pesquisa da frente de padrões do redesign da home. Só documento: nenhum código do site foi alterado e nada foi publicado.
> Data da consulta: **20/12/2026** (noite, horário de Brasília). Fontes públicas, sem login — lista completa no fim.
> Regra permanente: **nunca mostrar o nome de quem mantém o site** em nenhuma seção, texto ou selo da home.

## Correção de rumo registrada (decisão de quem mantém o site)

Esta correção vale para toda a proposta abaixo e prevalece sobre qualquer padrão copiado dos sites pesquisados:

- **Nada de fluxo de adicionar/colar link como ação principal.** A home não abre pedindo link, não tem barra "cole o link" em destaque e não exige cadastrar loja para começar a usar.
- Colar um link, se existir, fica **discreto, dentro de uma seção "Monitorar preço"** — recurso opcional, no fim da página, para quem já sabe o que quer acompanhar.
- **Nada de código, bookmarklet ou botão-favorito técnico na experiência.** Nem todo mundo entende isso; qualquer padrão que exija esforço técnico da pessoa (instalar extensão, arrastar botão para a barra do navegador, colar código, ativar algo antes de comprar) está **descartado**.
- **Linguagem simples para leigo em tudo**: "Copiar cupom", "Ver na loja", "Guardar nos favoritos". Sem jargão técnico e sem termos internos sem explicação.
- O coração da home é: **feed navegável de ofertas e cupons + busca pelo nome da loja + favoritar com um toque + copiar cupom**.

## Base real disponível hoje (conferida nos dados em 20/12/2026)

A proposta usa **só** o que já existe. Nada de seção que dependa de dado que o Radar não tem:

| Dado | Quantidade real |
|---|---|
| Lojas cadastradas | 19 (3 lojas próprias/acompanhadas, 10 marketplaces, 6 anunciantes de redes sociais) |
| Ofertas/promções conferidas | 21 (título, detalhe, fonte e data de conferência; **sem foto e sem preço estruturado** — o preço, quando existe, está no texto do título/detalhe) |
| Cupons | 48 no total |
| Cupons com selo **confirmado** | 9 |
| Cupons com selo **candidato** (achado fora da loja, não testado) | 38 |
| Cupons **expirados** | 1 |
| Cupons com código para copiar | 46 de 48 (2 são desconto sem código) |
| Cupons com condição de uso registrada | 48 de 48 |
| Cupons com validade registrada | 13 de 48 (o resto: validade não informada pela fonte) |
| Lojas com página oficial de cupons (`url_cupons`, botão "Ver cupons") | 14 de 19 (sem página confirmável: Shopee, Amazon Brasil, AliExpress, Pichau, SHEIN Brasil) |
| Categorias das lojas | roupas (14 lojas), eletrônicos (11), marketplace (7), esporte (2) — uma loja pode estar em mais de uma |
| Mercado Livre | loja fixa com link de afiliado: a compra pelo link pode gerar comissão para quem mantém o site, sem custo extra para quem compra (disclosure visível, sem nome) |

Consequências diretas para o desenho:

- **Não há foto de produto na base.** Card de oferta usa identidade visual da loja (iniciais/logo desenhado) e o desconto em destaque — nunca foto de produto inventada ou puxada de fonte não conferida.
- **Não há preço estruturado nem histórico de preço.** Nada de preço riscado, "menor preço" ou gráfico de histórico na home (ver "o que não copiar").
- **A maioria dos cupons é candidato (38 de 48).** A home rica não pode fingir que tudo é garantido: o selo precisa ser visível no card, com explicação em linguagem simples.
- **Validade só existe em 13 cupons.** Contagem regressiva e "acaba hoje" só onde a validade real estiver registrada — e mesmo assim como data ("válido até 28/12"), não como pressão.

---

## O que cada site faz hoje (observado em 20/12/2026)

### Pelando — feed de comunidade ordenado por "temperatura"

- É uma **rede social de promoções**: as próprias pessoas publicam ofertas e cupons, e os votos decidem o destaque.
- Cada oferta tem uma **temperatura em graus** que sobe/desce com os votos; quanto maior, mais visível. Na página de uma oferta dá para ver preço, loja ("Vendido por Shopee"), tempo desde a publicação ("4 hs"), temperatura (ex.: 344°), quantas pessoas viram ("+1362 viram agora") e comentários — é nos comentários que a comunidade avisa se o cupom ainda funciona.
- Card de cupom mostra o desconto grande (ex.: "15% OFF", "R$30 OFF"), o código e o botão "Ir para loja" (copiar e redirecionar).
- Seção **"As mais quentes pela comunidade"** funciona como ranking/destaques.
- Alertas por palavra-chave ("escolha o preço, avisamos quando atingir"), listas por categoria e botão "Publicar" para a comunidade enviar promoção.
- Disclosure de comissão visível: ao comprar por uma promoção, o site pode receber comissão da loja parceira.
- Limite conhecido: temperatura alta mostra popularidade, **não prova que é o menor preço**.

### Méliuz — cupons + cashback, loja em destaque

- A página de cupons abre com **cupons "TOP"** em destaque (logo da loja, desconto, "+ X% de cashback", condição curta no card).
- Seção **"Lojas online em destaque"**: grade de lojas com "Cupons de desconto + até X% de cashback (era Y%)" — o "(era...)" cria sensação de cashback aumentado.
- Seção **"+ Cupons imperdíveis"**: cards com selo "imperdível", desconto, cashback e link "+ cupons da loja".
- **Categorias** navegáveis (celulares, eletrônicos, moda/roupas, beleza, esporte, casa etc.), cada uma com página própria de cupons "mais vantajosos".
- Fluxo explicado em passos simples: buscar a loja → escolher o cupom → copiar o código → colar no carrinho da loja. Cupom e cashback podem ser combinados, conforme a regra de cada loja.
- O cashback é o produto central: exige cadastro/login, ativar antes de comprar (site, app ou extensão), saldo mínimo para usar (R$ 20 confirmado), conta digital, cartão, nota fiscal etc. A home também empurra **extensão do navegador** ("ativa automaticamente cupons e cashback") e o app.

### Zoom — comparador de preços com histórico e selos

- Nasceu comparador: mesmo produto em várias lojas, **menor preço** em destaque ("Menor preço via Amazon"), preço, parcelamento e avaliação no card.
- **Histórico de preços** (últimos 40 dias ou 6 meses) para a pessoa julgar se a promoção é real; **alerta de preço** (a pessoa diz quanto quer pagar e é avisada).
- Selos próprios com critério declarado: **"Pechincha"** = menor preço histórico nos últimos 60 dias; **"Indica"** = indicado por especialistas.
- Filtros fortes (categoria, preço, faixa de desconto, loja, marca, avaliação) e páginas de categoria com milhares de produtos.
- Hoje também tem cupons, cashback próprio, cartão, "Zoom Garante" (proteção de compra) e conteúdo de especialistas — ou seja, virou um ecossistema, não só comparador.
- Escala declarada: mais de 150 milhões de ofertas e mais de 600 lojas. O Radar tem 19 lojas e 21 ofertas — a riqueza aqui precisa vir de **organização e clareza**, não de fingir escala.

---

## Padrões adotáveis para o Radar (adotados)

| Padrão (origem) | Como entra no Radar, com a base real |
|---|---|
| Busca grande no topo (os três) | Busca **pelo nome da loja** (e por palavra do cupom/oferta). É a ação principal junto do feed — não colar link. |
| Chips/abas de categoria (os três) | Chips só das categorias reais: **Todas, Roupas, Eletrônicos, Marketplaces, Esporte** + filtro **Só confirmados**. Filtrar o feed sem sair da home. |
| Feed de cards navegável (Pelando) | Feed único misturando cupons e ofertas das 19 lojas, rolável, pensado para celular. Cada card: loja, desconto grande, título, condição resumida, validade (se houver), selo, data da conferência e botões **Copiar cupom** / **Ver na loja**. |
| Tempo no card (Pelando: "4 hs") | Adaptado com honestidade: **"conferido em 20/12"** (data real da conferência), não "postado há X" nem "visto por N pessoas". |
| Destaques no topo (Pelando "mais quentes", Méliuz "TOP") | **"Cupons confirmados"**: os 9 confirmados primeiro, com critério escrito na seção ("conferidos na loja ou em fonte oficial"). Destaque por qualidade do dado, não por voto que não existe. |
| Lojas em destaque / populares (Méliuz) | Grade **"Lojas"** com as 19: nome/iniciais, quantos cupons e ofertas tem, botão **Ver cupons** nas 14 com página oficial e **favoritar com um toque** (coração/estrela) em todas. Sem inventar "popularidade": a ordem pode ser alfabética ou por quantidade de cupons, dizendo qual é. |
| "+ cupons da loja" no card (Méliuz) | No card, link simples **"Ver todos os cupons da [loja]"** filtrando o feed — reaproveita a base sem página nova. |
| Condição curta no card (Méliuz) | Já existe: condição resumida + etiquetas de restrição visíveis direto no card (ex.: "acima de R$ 199", "só no app", "primeira compra"). Manter e dar destaque. |
| Selo com critério declarado (Zoom "Pechincha"/"Indica") | Selos do Radar com significado escrito em linguagem simples: **Confirmado** = "conferido; teste no carrinho antes de pagar" / **Para testar** (candidato) = "achado fora da loja, pode não funcionar" / **Expirado** = "não vale mais". Explicação curta na home, não escondida. |
| Ordenação/filtros claros (Zoom) | Ordenar por critério transparente e escolhível: **Confirmados primeiro** (padrão), **Vence logo** (só quem tem validade real), **Conferidos por último**. Nada de ranking opaco. |
| Favoritos/salvos (os três) | **"Suas lojas favoritas"** com um toque, salvas no aparelho. Mercado Livre fixo por causa do afiliado, dito com disclosure simples. |
| "Como funciona" em 3 passos (Méliuz) | Bloco curto e leigo: 1) ache a loja ou o cupom → 2) toque em **Copiar cupom** → 3) cole no carrinho da loja e confira se o desconto entrou antes de pagar. |
| Disclosure de comissão (Pelando) | Linha visível e simples perto do Mercado Livre e no rodapé: comprar pelo link pode gerar comissão para quem mantém o site, sem custo extra. Sem nome de pessoa. |
| Alerta/monitorar (Pelando/Zoom), versão simples | Seção discreta **"Monitorar preço"** no fim da home: é o único lugar onde colar link aparece, como opção secundária, explicado em uma frase. Sem promessa de aviso que o site não cumpre. |

## O que NÃO copiar — e por quê (descartados)

| Padrão | Por que fica fora |
|---|---|
| **Cashback próprio** (Méliuz, Zoom) | O Radar não tem parceria, saldo, conta nem como pagar cashback. Anunciar "% de volta" seria promessa falsa. Cashback só aparece se for **da própria loja** e estiver registrado na oferta (ex.: loja que anuncia cashback no site dela), sempre atribuído à loja. |
| **Temperatura/votos/comentários de comunidade** (Pelando) | Não há comunidade. Número de graus, "viram agora" ou comentário inventado é prova social falsa. O substituto honesto é o selo confirmado/candidato + data de conferência. |
| **Preço, preço riscado e % de desconto inventados** | A base não tem preço estruturado. Só mostrar número que estiver no título/detalhe conferido, com fonte e data. Nada de "de R$ X por R$ Y" montado. |
| **Comparador "menor preço" e histórico de preço** (Zoom) | Sem coleta de preços por produto, não há comparação nem histórico reais. Fica fora da home; só entra um dia se houver dado real coletado (ex.: produto monitorado com preços registrados ao longo do tempo) — e aí com as datas à mostra. |
| **Urgência falsa** ("imperdível", "só hoje", contagem regressiva, "(era 1%)") | Só 13 cupons têm validade registrada. Urgência sem data real pressiona e engana. Validade aparece como data simples; cupom sem validade diz "validade não informada — teste no carrinho". |
| **Selo "TOP/imperdível" sem critério** (Méliuz) | Destaque no Radar tem critério escrito (confirmado, vence logo). Selo que só enfeita vira ruído e quebra a confiança nos selos de verdade. |
| **Extensão, bookmarklet, botão-favorito, código para colar** (Méliuz/Pelando empurram extensão/app) | Descartado por decisão expressa: exige esforço técnico e nem todo mundo entende. A experiência é só tocar: buscar, favoritar, copiar cupom, ir para a loja. |
| **Adicionar loja/colar link como porta de entrada** | Descartado por decisão expressa. A home já abre cheia de conteúdo navegável; colar link é opção discreta dentro de "Monitorar preço". |
| **Login obrigatório, conta, cartão, nota fiscal, app** (Méliuz/Zoom) | Fricção sem benefício aqui. Favoritos ficam no aparelho, sem cadastro. |
| **"Zoom Garante", especialistas, reviews** (Zoom) | Serviços que o Radar não presta. Prometer proteção ou avaliação que não existe é propaganda enganosa. |
| **Escala fingida** ("milhares de ofertas", contadores) | São 19 lojas, 21 ofertas e 48 cupons. Mostrar os números reais ("48 cupons em 19 lojas, conferidos em 20/12") passa mais confiança que número inflado. |
| **Foto de produto genérica/de banco de imagem** | Sem foto conferida na base, foto ilustrativa faz a pessoa achar que é o produto da oferta. Card usa identidade da loja + desconto. |

---

## Proposta de seções da nova home (ordem de cima para baixo, celular primeiro)

1. **Topo simples**
   - Nome do site + frase curta do que é ("Cupons e ofertas conferidos, sem enrolação").
   - **Busca pelo nome da loja** (campo grande: "Qual loja você procura?"). Buscar filtra o feed e a grade de lojas na hora.
   - Linha de confiança com números reais: "19 lojas · 48 cupons · 21 ofertas — conferidos em 20/12/2026" (data atualiza a cada conferência).

2. **Categorias (chips roláveis)**
   - Todas · Roupas · Eletrônicos · Marketplaces · Esporte · **Só confirmados**.
   - Chip ativo filtra o feed abaixo; sem recarregar página.

3. **Cupons confirmados (destaque)**
   - Os **9 cupons confirmados** em cards maiores/carrossel horizontal.
   - Título da seção com o critério em linguagem simples: "Confirmados — conferidos na loja ou em fonte oficial. Mesmo assim, teste no carrinho antes de pagar."
   - Card: desconto grande, loja, condição resumida, validade se houver ("válido até 28/12"), botão **Copiar cupom** (ou **Ver na loja** nos sem código) e favoritar a loja com um toque.

4. **Feed de cupons e ofertas (o coração da home)**
   - Lista navegável com os demais cupons (candidatos com selo **"Para testar"** bem visível) e as **21 ofertas** intercaladas, respeitando busca/categoria.
   - Ordenação padrão: confirmados primeiro, depois validade mais próxima, depois conferência mais recente — com seletor simples ("Ordenar: Confirmados primeiro / Vence logo / Mais recentes").
   - Card de cupom: desconto, título, loja, condição + etiquetas de restrição, validade ou "validade não informada", "conferido em DD/MM", fonte, **Copiar cupom**, **Ver na loja**, "Ver todos os cupons da [loja]".
   - Card de oferta: título, detalhe curto, loja, fonte e data, botão **Ver na loja**. Preço só se estiver no texto conferido — nunca montado.
   - Cupom **expirado** (hoje: 1) fora do feed principal; se aparecer, é em bloco recolhido "Já encerrados", riscado e sem botão de copiar — serve para a pessoa não cair em código morto achado por aí.

5. **Lojas**
   - Grade com as **19 lojas**: iniciais/nome, "X cupons · Y ofertas", coração para **favoritar com um toque**.
   - Nas **14 com página oficial**, botão **Ver cupons** leva direto à página de cupons da loja; nas outras 5, o toque filtra o feed do Radar (sem botão que promete página que não existe).
   - Mercado Livre em posição fixa com a frase de disclosure simples e o aviso da janela de 24h do afiliado, em linguagem de leigo ("se comprar em até 24h pelo link, o site pode ganhar uma comissão, sem custo para você").

6. **Suas lojas favoritas**
   - Aparece quando a pessoa favorita alguma loja (salvo no aparelho, sem conta): atalho rápido para os cupons daquelas lojas. Vazia, mostra uma frase curta ensinando o toque no coração — sem formulário e sem cadastro.

7. **Como usar um cupom (3 passos, linguagem de leigo)**
   - 1) Ache a loja ou o cupom aqui. 2) Toque em **Copiar cupom**. 3) Na loja, cole o código no carrinho e confira se o desconto entrou antes de pagar.
   - Explicação dos selos logo abaixo: **Confirmado** / **Para testar** / **Expirado**, uma frase cada.

8. **Monitorar preço (discreto, no fim)**
   - Único lugar com colar link, apresentado como opção: "Quer acompanhar o preço de um produto? Cole o link dele aqui."
   - Sem código, sem botão técnico, sem promessa de alerta que não exista. Quem não entende ou não quer, simplesmente ignora — a home funciona inteira sem isso.

9. **Rodapé de confiança**
   - Data da última conferência, como os cupons são conferidos (resumo simples), disclosure de comissão e links de privacidade/termos.
   - Nenhum nome de pessoa em lugar nenhum.

### O que essa home ganha em relação à atual

- Abre **cheia de conteúdo navegável** (destaques + feed + lojas), em vez de pedir uma ação antes de mostrar valor.
- A pessoa chega pelo caminho que já conhece dos sites grandes: **buscar a loja, rolar o feed, copiar o cupom**.
- A riqueza vem de organizar bem os 48 cupons + 21 ofertas + 19 lojas reais — com selo, condição, validade e data à mostra — e não de imitar cashback, temperatura ou comparador que o Radar não tem.

---

## Fontes consultadas (20/12/2026, web pública, sem login)

Pelando:
- Página de oferta (preço, loja, tempo, temperatura, comentários, disclosure de comissão): https://www.pelando.com.br/d/apple-iphone-16-6-1-48mp-ios-5g-661d
- Página de cupom (desconto, código, "Ir para loja", "mais quentes pela comunidade"): https://www.pelando.com.br/d/cupom-centauro-15porcento-off-em-selecionados-16-dez-2026-f14c
- Como a temperatura funciona e alertas/listas: https://www.zigg.com.br/downloads/pelando/android/

Méliuz:
- Home (cupons, cashback, extensão, app): https://www.meliuz.com.br/
- Página de cupons (TOP, lojas em destaque, "imperdíveis", categorias, FAQ): https://www.meliuz.com.br/cupom
- Como funciona (ativar cashback, extensão, saldo mínimo): https://www.meliuz.com.br/como-funciona

Zoom:
- Ficha oficial do app (comparador, histórico 40 dias/6 meses, alerta, cupons, cashback, escala): https://play.google.com/store/apps/details?id=com.zoom.zoomandroid&hl=pt_BR
- Ficha na App Store (histórico, alerta, especialistas, Zoom Garante): https://apps.apple.com/br/app/zoom-economia-e-cashback/id938003628
- Página de categoria (menor preço via loja, selo Pechincha = menor preço histórico em 60 dias, filtros): https://www.zoom.com.br/tenis/infantil-unissex?page=13

Base do Radar conferida localmente em 20/12/2026: `data/meus-sites.json`, `data/marketplaces.json`, `data/anunciantes-instagram.json` (19 lojas, 21 ofertas, 48 cupons: 9 confirmados, 38 candidatos, 1 expirado; `url_cupons` em 14 lojas).
