# Extração pelo link do produto — casamento loja → domínio

Conferência de 2026-12-20 (frente dados/privacidade/documentação) sobre os
`data/*.json` atuais: dá para reconhecer a loja de um link de produto colado
na barra da tela inicial casando o domínio do link com o domínio de `url` /
`url_cupons` de cada loja?

**Resposta curta: sim, para as 19 lojas** — todas têm `url` com domínio
claro da própria loja. Mas o casamento tem que ser pelo **domínio
registrável normalizado** (tirar `www.` e comparar a base, respeitando
`.com.br`), nunca pelo host exato, e **só** a partir de `url`/`url_cupons`.
Os JSONs não foram alterados nesta conferência; os pontos abaixo são para o
coordenador decidir na implementação.

## Regras que o casamento precisa seguir

1. **Normalizar host**: remover `www.` e comparar o domínio registrável
   (ex.: `produto.mercadolivre.com.br`, `www.mercadolivre.com.br` e
   `mercadolivre.com.br` são a mesma loja; `pt.aliexpress.com` e
   `www.aliexpress.com` também). Cuidado com `.com.br`: a base é
   `loja.com.br`, não `com.br`.
2. **Nunca casar por `fonte_url`/`url_destino` de cupom/oferta**: esses
   campos apontam também para agregadores e notícias (ex.: tecnoblog.net,
   thiagorodrigo.com.br, cupons360.com.br aparecem em várias lojas). Casar
   por eles faria link de agregador "virar" loja, e o mesmo domínio casaria
   com várias lojas ao mesmo tempo.
3. **`url_cupons` é reforço, não requisito**: 5 lojas não têm `url_cupons`
   (Shopee, Amazon Brasil, AliExpress, Pichau, SHEIN Brasil) e mesmo assim
   casam pela `url`. Onde `url_cupons` existe, o domínio é o mesmo da loja
   ou subdomínio dela (ex.: `especiais.magazineluiza.com.br`) — com a regra
   1, não gera conflito.
4. **Domínio global com caminho de país** (Samsung): casar só pelo domínio
   aceitaria produto de outro país como se fosse a loja brasileira. Se a
   implementação quiser precisão, exigir o caminho `/br` para a Samsung —
   decisão do coordenador; sem isso, o erro é mostrar cupom brasileiro para
   produto estrangeiro.
5. **Encurtador não casa**: link encurtado de marketplace não contém o
   domínio da loja. Ou a função resolve o redirecionamento e casa pelo
   destino final, ou pede o link completo — nunca chutar a loja pelo
   encurtador.

## As 19 lojas

| Loja | Domínio cadastrado (`url`) | Observação para o casamento |
| --- | --- | --- |
| Berzerk Oversized | `berzerk.com.br` | `url` aponta para `/collections/oversized`, mas o domínio é o da loja. Limpo. |
| Alpha Co | `usealphaco.com.br` | Limpo. |
| Black Dragon Esporte | `blackdragonesporte.com.br` | `url_cupons` usa `www.` — normalizar (regra 1). |
| Mercado Livre | `mercadolivre.com.br` | Produto costuma vir em subdomínio (`produto.…`) — regra 1 resolve. Link de vitrine/afiliado (`/social/…`) casa com a loja, mas não é página de produto: extração não deve tratá-lo como produto. |
| Shopee | `shopee.com.br` | Sem `url_cupons`; casa pela `url`. Link encurtado/compartilhado do app pode não trazer esse domínio (regra 5). |
| Amazon Brasil | `amazon.com.br` | Sem `url_cupons`; casa pela `url`. Produto em `amazon.com` (EUA) **não** casa — correto não mostrar cupom brasileiro, mas a tela não deve dizer que a loja é desconhecida sem explicar. Link encurtado idem regra 5. |
| Magalu | `magazineluiza.com.br` | `url_cupons` em subdomínio `especiais.…` (regra 1). **Ponto de atenção:** link de produto compartilhado por parceiro/influenciador do Magalu costuma sair em domínio de vitrine diferente do cadastrado; esse link não casaria e os cupons do Magalu não apareceriam. Adicionar esse domínio como alias é decisão do coordenador (mexe em dado/contrato, não foi feito aqui). |
| Americanas | `americanas.com.br` | `url_cupons` usa `www.` — normalizar. |
| Casas Bahia | `casasbahia.com.br` | `url_cupons` usa `www.` — normalizar. |
| AliExpress | `pt.aliexpress.com` | **Host exato quebraria**: produto colado costuma vir em `www.aliexpress.com`. Só casa com a regra 1 (base `aliexpress.com`). Sem `url_cupons`. |
| KaBuM! | `kabum.com.br` | `url_cupons` usa `www.` — normalizar. |
| Pichau | `pichau.com.br` | `url` já vem com `www.`; sem `url_cupons`. Normalizar dos dois lados. |
| Terabyte | `terabyteshop.com.br` | Domínio difere do nome da loja, mas é o domínio real e único — casamento funciona; só não dá para derivar domínio a partir do nome. |
| Samsung Brasil | `samsung.com` (caminho `/br/…`) | **Único domínio global da lista** — ver regra 4. `news.samsung.com` aparece como fonte de cupom e não é loja (regra 2). |
| SHEIN Brasil | `br.shein.com` | Sem `url_cupons`. Com a regra 1, base `shein.com` também casa link de outro país/`m.shein.com` — mesmo tipo de imprecisão da Samsung, menor. Exigir subdomínio `br.` seria o espelho da regra 4. |
| Insider Store | `insiderstore.com.br` | Limpo (`suporte.…` só aparece como fonte — regra 2). |
| Lojas Renner | `lojasrenner.com.br` | Limpo. |
| Reserva | `usereserva.com` | Domínio difere do nome, mas é o real e único — idem Terabyte. |
| Nike Brasil | `nike.com.br` | Produto em `nike.com` (global) não casa — idem Amazon. |

## Resumo para o coordenador

- Casamento viável nas 19 com domínio registrável normalizado a partir de
  `url` (+ `url_cupons` como reforço). Nenhuma loja tem domínio de ofertas
  diferente do domínio da loja a ponto de confundir — o único subdomínio
  distinto é o `especiais.` do Magalu, resolvido pela normalização.
- Decisões que ficaram abertas (não alterei JSON nem código): alias para o
  domínio de vitrine de parceiro do Magalu; exigir `/br` na Samsung e/ou
  `br.` na SHEIN; resolver ou recusar link encurtado; tratar `amazon.com`/
  `nike.com` como "loja conhecida de outro país" em vez de desconhecida.
- O que o site **não** deve prometer sobre a extração está no README
  (seção "Colar link de produto — limites honestos") e, para o visitante,
  em `privacidade.html` e `termos.html`.
