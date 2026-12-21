# Verificação de cupons — processo reforçado

Documento criado em 2026-12-20 a partir do pedido de quem mantém o site: procurar cupons
diretamente dentro dos marketplaces e verificar a validade antes de publicar
no Radar de Compras. Sim, fica melhor — com os limites honestos abaixo.
Reforço do mesmo dia, também a pedido dele: verificar a condição de uso de
cada cupom e já adicioná-la ao site, visível no card do cupom (não só no
modal), para deixar o uso o mais fácil e intuitivo possível.
Este processo vale para a checagem diária (~10h30 America/Sao_Paulo, cron
`cupons-sites-para-compras`), que atualiza o painel "Sites para compras" e os
JSONs do Radar na mesma rodada.

**Papel no conceito atual (2026-12-20):** os JSONs são o **diretório
interno/base de cupons conhecidos** do site, não uma vitrine de lojas. A
pessoa busca a loja, confirma e favorita (ver `docs/busca-de-loja.md`); os
cupons conferidos por este processo aparecem quando a favorita casa com uma
loja do diretório pelo domínio — inclusive favorita adicionada por fora do
diretório, que passa a mostrar cupons quando a loja entrar na base. O
Mercado Livre é a única loja fixa (afiliado). Este processo de verificação
não muda com a virada de conceito: ele é justamente o que mantém a base
confiável.

## Ordem de fontes (sempre nesta ordem)

Para cada loja/marketplace, procurar nesta ordem e parar na melhor fonte
pública acessível:

1. **Página oficial de cupons do marketplace/loja** (ex.: central/página de
   cupons da própria loja). É a fonte mais forte: cupom achado aqui, com
   condições e validade legíveis, pode entrar como **confirmado**.
2. **Página oficial da loja / ofertas** (home, página de promoções, banner
   oficial da campanha). Também pode sustentar **confirmado**, se código,
   desconto, condições e prazo estiverem legíveis na própria página.
3. **Perfil oficial da loja** (Instagram/Facebook verificado da marca).
   Publicação do perfil oficial pode sustentar **confirmado** nas mesmas
   condições; story efêmero sem prazo legível não sustenta validade —
   registrar sem inventar data.
4. **Agregador, notícia ou criador** (site de cupons, matéria, post de
   criador/influenciador). Serve para descobrir o cupom, mas entra **só como
   candidato não testado**, mesmo que o agregador diga "verificado".

Se uma fonte de cima bloquear (conta, captcha, bloqueio de bot), registrar o
bloqueio e descer para a próxima — sem contornar bloqueio, sem insistir em
rajada e respeitando os Termos de Uso da loja.

## O que conferir antes de publicar

Nenhum cupom entra no painel nem no diretório do site sem conferir, na fonte:

- **Código** exato (ou, sem código, o título/mecânica da oferta);
- **Desconto** (percentual ou valor, e teto se houver);
- **Condições de uso (`condicoes`) — item OBRIGATÓRIO antes de publicar
  qualquer cupom**: verificar na fonte e registrar o que ela informar —
  valor mínimo, categoria/produtos elegíveis, primeira compra, app/site,
  forma de pagamento, limite por conta/CPF, cumulativo ou não e teto de
  desconto. Texto curto e direto em pt-BR, porque aparece já no card do
  cupom (não só no modal): só entra o que a fonte informar, sem completar
  com suposição. Se a fonte não informar a condição, ou ela não for
  verificável, `condicoes` diz isso explicitamente — ex.: "Condição de uso
  não informada/verificada na fonte." — em vez de ficar vazio. Em especial
  no candidato: nunca condição inventada, nem frase vaga ("consulte as
  condições", "válido em produtos selecionados") sem base na fonte
  disfarçada de condição verificada;
- **Validade/prazo** (`validade`), quando a fonte informar; se não informar,
  deixar sem validade em vez de chutar data;
- **Fonte e data da conferência**: `fonte_nome` e `conferido_em`
  preenchidos em todo cupom/oferta, junto de `url_destino` quando houver.
  `fonte_url` é o link público da fonte; ela só fica `null` quando a fonte
  é **interna** (ex.: painel interno de sites para compras) e `fonte_nome`
  declara isso ("Painel interno …; sem link público da fonte") — nunca
  apontar `fonte_url` para a home da loja fingindo fonte oficial, e cupom
  **confirmado nunca** tem `fonte_url` null. O `scripts/validar.py` erra
  nesses casos.

## Regra de publicação

- **Confirmado SÓ com fonte oficial da loja + data da conferência**
  (página oficial de cupons, página oficial da loja/ofertas ou perfil
  oficial, com `conferido_em` do dia). Sem fonte oficial legível, não é
  confirmado — por mais confiável que o agregador pareça.
- **Candidato sempre rotulado "não testado"**: cupom de agregador, notícia ou
  criador aparece como candidato, nunca como garantido.
- **Mercado Livre é exceção combinada (2026-12-21)**: nada de cupom
  individual do ML como candidato no Radar. O card/botão aponta para a
  **central oficial de cupons** (`mercadolivre.com.br/ofertas/cupons`) já
  com o código de afiliado de quem mantém o site (matt_word/matt_tool/
  ref/forceInApp do link dele, montados em `comCodigoAfiliado`); os
  cupons disponíveis aparecem lá dentro, conforme a conta da pessoa.
  Não reintroduzir código/desconto/validade do ML sem verificar na
  própria loja — o `scripts/validar.py` reprova cupom/oferta do Mercado
  Livre nos JSONs.
- **Sem `condicoes` preenchido, não publica**: nenhum cupom (confirmado ou
  candidato) entra no painel nem no diretório do site com a condição de uso vazia ou
  omitida. Ou a condição verificada na fonte, em texto curto e direto em
  pt-BR para o card, ou a declaração explícita de que ela não foi
  informada/verificada na fonte — nunca condição inventada ou vaga
  disfarçada de verificada.
- **Vencido vira `expirado` ANTES do push**: na mesma rodada, todo cupom com
  `validade` anterior à data da conferência muda para `expirado` (histórico,
  não some sem registro) antes de qualquer commit/push.
- **`scripts/validar.py` verde é obrigatório**: rodar
  `python3 scripts/validar.py` e só publicar com ele verde e sem avisos.
  Ele erra se: `validade` já venceu (comparada com **hoje**) sem status
  `expirado`; cupom `confirmado` com fonte fora do domínio da loja
  (subdomínio/alias contam; perfil oficial em rede social vira aviso
  forte para conferir à mão, pois o script não prova que o perfil é o
  oficial); ou fonte interna declarada com `fonte_url` preenchida /
  `fonte_url` null sem declaração de fonte interna.
- **Ids estáveis, sem duplicar**: manter a chave da loja e a chave do cupom
  (código, ou título quando não há código); atualizar o existente em vez de
  criar outro igual. O mesmo vale para o painel "Sites para compras".
- **Push só com aprovação de quem mantém o site**; avisar só novidade ou mudança
  relevante, sem repetir a mesma oferta.

## Limites honestos (o que não dá para confirmar)

- **Página oficial que exige conta ou captcha não dá para confirmar
  publicamente.** Vários marketplaces mostram a página de cupons só logado
  ou bloqueiam a leitura pública; nesse caso o cupom deles entra como
  candidato (com a fonte de onde veio) ou fica fora — nunca como confirmado
  por presunção. Ver `docs/pesquisa-marketplaces.md`.
- **Cupom personalizado por conta/app não é confirmável para todo mundo.**
  Cupom que aparece só na conta de uma pessoa, só no app ou só para um
  segmento pode não existir para outro visitante; se entrar, entra como
  candidato com essa condição escrita, nunca como confirmado geral.
- **Nunca testar em checkout/carrinho com conta de ninguém** — nem a do
  de quem mantém o site, nem de terceiro. "Confirmado" aqui significa "publicado pela loja
  oficial na data da conferência", não "testado numa compra".
- **Respeitar bloqueios e ToS**: se a loja bloquear a leitura pública,
  registrar (loja, data, tipo de bloqueio) e seguir para a próxima fonte/loja.
  Sem contornar captcha, sem robô de clique, sem raspar em volume.

## Janela de atribuição do afiliado Mercado Livre

**Regra prática: 24 horas corridas após o clique.** A compra precisa ser
concluída em até 24 horas depois que a pessoa entra pelo link de afiliado
para contar para quem mantém o site. Em linguagem simples: se a pessoa clicar pelo
Radar, sair do app/site e voltar depois **dentro dessas 24 horas**, sem
clicar em outro link de afiliado no caminho, a atribuição se mantém e ela
não precisa copiar o link de novo. **Passadas as 24 horas, precisa clicar de
novo pelo Radar** para a compra voltar a contar. Exceção conhecida: lives do
Mercado Livre têm regra própria de 7 dias (produto colocado no carrinho
durante a live e comprado em até 7 dias corridos).

**Fonte e limite da confirmação (2026-12-20):** a busca web desta frente
**não retornou a página oficial** do Mercado Livre/Central de Ajuda com a
regra (a busca restrita ao domínio oficial voltou sem resultados), então a
confirmação direta em fonte oficial **não foi obtida nesta rodada**. As
melhores fontes públicas encontradas citam expressamente os Termos e
Condições do Programa de Afiliados e Criadores, cláusula 1.6 (Transação
Válida: compra concluída em até 24 horas corridas após o acesso pelo link;
lives na cláusula 1.6.1, 7 dias):

- aff.social — "Afiliado Mercado Livre: como ser, regras e pagamento"
  (publicado em 20/12/2026): https://www.affsocial.com.br/blog/afiliado-mercado-livre
- ecomafill — "Afiliado Mercado Livre: como funciona e 6 dicas" (cita as
  cláusulas 1.6 e 1.6.1 dos Termos):
  https://www.ecomafill.com.br/blog/afiliado-mercado-livre-como-funciona

Várias fontes independentes concordam no prazo de 24 horas e na exceção das
lives. O detalhe "último clique de afiliado leva" não foi confirmado
expressamente nessas fontes (uma delas nota que os Termos não descrevem
divisão entre afiliados); por isso a orientação segura é a de cima: dentro
de 24h sem clicar em outro link de afiliado mantém; depois disso, clicar de
novo pelo Radar. Quando der, conferir a cláusula 1.6 direto nos Termos
oficiais (Central de Ajuda / Portal do Afiliado) e atualizar esta seção com
a URL oficial.

## Proposta de texto para o cron diário (aguardando aplicação)

> **Status:** proposta escrita em 2026-12-20 pela frente de
> processo/documentação. O bloco-base já está no corpo do job
> `cupons-sites-para-compras` (conferido em 2026-12-20); o reforço da
> condição de uso obrigatória no texto abaixo **ainda não foi aplicado** —
> quem aplica no cron é o agente principal, com quem mantém o site ciente.
> Bloco pronto para colar:

```text
VERIFICAÇÃO DE CUPONS — PROCESSO REFORÇADO (Radar de Compras + painel "Sites para compras")

Na checagem diária, para cada loja/marketplace, procure cupons DIRETAMENTE nas fontes oficiais primeiro, nesta ordem, e pare na melhor fonte pública acessível:
1) página oficial de cupons do marketplace/loja;
2) página oficial da loja/ofertas (home, promoções, banner oficial da campanha);
3) perfil oficial da loja (Instagram/Facebook verificado);
4) só então agregador, notícia ou criador — e cupom vindo daí entra SOMENTE como candidato não testado, mesmo que o agregador diga "verificado".

Antes de publicar qualquer cupom (painel ou JSONs do Radar), confira na fonte: código exato (ou título/mecânica quando não houver código), desconto e teto, condições de uso, validade/prazo quando a fonte informar (sem chutar data quando não informar), e registre fonte_nome, fonte_url, conferido_em (data da conferência) e url_destino quando houver. A condição de uso (campo "condicoes" no Radar, "conditions" no painel) é item OBRIGATÓRIO: verifique na fonte e registre o que ela informar — valor mínimo, categoria/produtos elegíveis, primeira compra, app/site, forma de pagamento, limite por conta/CPF, cumulativo ou não e teto de desconto — em texto curto e direto em pt-BR, porque ela aparece já no card do cupom (não só no modal). Só entra o que a fonte informar, sem completar com suposição.

Regra de publicação:
- "confirmado" SÓ com fonte oficial da loja (itens 1 a 3 acima) + data da conferência. Sem fonte oficial legível, não é confirmado.
- "candidato" sempre rotulado como não testado, nunca como garantido.
- Sem condição de uso preenchida, não publica: nenhum cupom entra com "condicoes"/"conditions" vazio ou omitido. Se a fonte não informar a condição, ou ela não for verificável (em especial no candidato), escreva explicitamente "Condição de uso não informada/verificada na fonte." — nunca condição inventada, nem frase vaga ("consulte as condições", "válido em produtos selecionados") sem base na fonte disfarçada de condição verificada.
- Cupom com validade vencida vira "expirado" na mesma rodada, ANTES de qualquer push (mantido como histórico, não some sem registro).
- Rode python3 scripts/validar.py e só publique com o validador verde e sem avisos.
- Mantenha ids estáveis (chave da loja e chave do cupom = código ou título): atualize o existente, nunca duplique. Painel e site atualizados na mesma rodada, com o mesmo status nos dois lugares.
- Push no GitHub só com aprovação de quem mantém o site. Avise só novidade ou mudança relevante, sem repetir a mesma oferta.

Limites (não prometer o que não dá):
- Página oficial que exige conta ou captcha não dá para confirmar publicamente: registre o bloqueio e o cupom entra como candidato (com a fonte de onde veio) ou fica fora — nunca confirmado por presunção.
- Cupom personalizado por conta/app/segmento não é confirmável para todo mundo: se entrar, entra como candidato com essa condição escrita.
- Nunca teste cupom em checkout/carrinho com conta de ninguém (nem a de quem mantém o site). "Confirmado" = publicado pela loja oficial na data da conferência, não testado numa compra.
- Respeite bloqueios e os Termos de Uso das lojas: sem contornar captcha, sem robô de clique, sem raspar em volume. Bloqueou, registra (loja, data, tipo de bloqueio) e segue para a próxima fonte/loja.
```

## Proposta de ajuste da checagem diária para o novo conceito (não aplicada)

> **Status:** proposta de texto, escrita na virada de conceito de
> 2026-12-20. **Não foi aplicada ao cron** — quem aplica é o agente
> principal, com quem mantém o site ciente. Ela complementa o bloco acima:
> o processo de verificação (fontes, selos, condição obrigatória,
> validador, ids estáveis, aprovação para push) continua igual; o que muda
> é o **destino** do que a checagem atualiza. Bloco pronto para colar no
> corpo do job `cupons-sites-para-compras`, substituindo as menções a
> vitrine/grade de lojas do site:

```text
AJUSTE DE CONCEITO — RADAR DE COMPRAS É BUSCA DE LOJA, NÃO VITRINE

O Radar de Compras não tem mais vitrine/grade de lojas para atualizar. O fluxo do site é: a pessoa digita o nome da loja, confirma se é a loja correta e salva como favorita (só no aparelho dela). A única loja fixa é o Mercado Livre (afiliado). Não há aba/seção de lojas prontas para manter, reordenar ou destacar.

Nesta checagem diária, continue atualizando os data/*.json do Radar como DIRETÓRIO INTERNO/base de cupons conhecidos: é essa base que casa por nome/domínio com a loja que a pessoa buscar/favoritar e que fornece os cupons exibidos (selo, condição de uso no card, fonte e data da conferência). O processo de verificação continua o mesmo: fontes oficiais primeiro, "confirmado" só com fonte oficial + data, candidato sempre rotulado não testado, condição de uso obrigatória, vencido vira "expirado" antes do push, ids estáveis sem duplicar, python3 scripts/validar.py verde e push só com aprovação.

Loja nova conferida entra no diretório como qualquer outra: a partir da publicação, quem já tinha essa loja favoritada por fora do diretório passa a ver os cupons dela automaticamente (casamento por domínio) — não é preciso avisar pessoa por pessoa nem mexer em favorita de ninguém (favoritas ficam só no aparelho de cada um e a checagem não tem acesso a elas). Pelo mesmo motivo, não tente descobrir quais lojas os visitantes favoritaram: a base cresce pela conferência das fontes e pelos pedidos de quem mantém o site, não por dado de visitante.

O painel "Sites para compras" continua sendo atualizado na mesma rodada, como visão pessoal/operacional, com o mesmo status de cupom nos dois lugares. Avise só novidade ou mudança relevante (cupom novo, desconto melhorado, loja nova no diretório, status que mudou), sem repetir a mesma oferta e sem anunciar "vitrine atualizada" — o aviso certo é sobre a base de cupons conhecidos.
```
