# Pesquisa — Marketplaces do Brasil (Frente A)

Data da conferência: **2026-12-20** (America/Sao_Paulo). Arquivo de dados: `data/marketplaces.json`.
Regras seguidas: cupom só com fonte nomeada, URL e data; nada testado em checkout; sem conta/login;
sem raspagem em massa nem contorno de bloqueio; link de afiliado do Mercado Livre **não** usado
(ainda não informado por quem mantém o site).

## Critério: confirmado × candidato × expirado

- **confirmado**: publicado na própria loja/página oficial (ou canal oficial da marca) e lido nessa fonte.
- **candidato**: divulgado fora da loja (site de cupons, portal de ofertas, blog), **não testado** em
  checkout — pode não funcionar, ter esgotado ou valer só para itens/contas específicas. Nunca exibir
  como garantido.
- **expirado**: validade conhecida já vencida na data da conferência; em geral, excluir da lista ativa
  (foi o caso dos códigos TDP do AliExpress, válidos até 13/12/2026, e do 12DO12 da Americanas,
  divulgado no Instagram oficial em 10/12/2026 para a campanha 12.12, sem validade atual confirmada).

Nesta rodada, **nenhum cupom ficou como confirmado**: as páginas oficiais de cupons ou exigem conta,
ou bloquearam a leitura, ou não foram localizadas em fonte pública aberta. Todos os códigos listados
são **candidatos**, e a Pichau ficou sem cupom (ver abaixo).

## Mercado Livre — fallback sem afiliado

- Página oficial de cupons: **https://www.mercadolivre.com.br/cupons**
  (caminho `mercadolivre.com.br/cupons` citado por guias de 12/12/2026; exige conta conectada).
- Página oficial de ofertas citada nas mesmas fontes: `mercadolivre.com.br/ofertas`.
- Enquantquem mantém o site não enviar o link de afiliado, **todos os botões do Mercado Livre apontam para a
  página oficial pública de cupons**, sem parâmetro de afiliado. Quando o link chegar, trocar só o
  destino dos botões — não alterar códigos nem status por causa disso.
- Bloqueio: a leitura direta de `mercadolivre.com.br` foi bloqueada pela ferramenta de fetch
  (policy), sem nova tentativa por outra rota.

## Fontes consultadas por loja

| Loja | Fontes (data da fonte) | Resultado |
|---|---|---|
| Mercado Livre | Tecnoblog (atualizado 18/12/2026), Seletronic (03/12, validade até 28/12), Promos e Garimpos (12/12, URL oficial de cupons) | 3 candidatos; leitura oficial bloqueada |
| Shopee | Thiago Rodrigo (20/12/2026), Big Cupom (conferido 20/12), Promobit | 3 candidatos; leitura oficial bloqueada |
| Amazon Brasil | Tecnoblog (17/12/2026), About Amazon Brasil (17/12, oferta oficial de Natal), Melhores Cartões (12.12), Alta Renda Blog (campanha iPhone 18 até 30/12) | 3 candidatos (1 sem código, ativação no app) |
| Magalu | Tecnoblog (18/12/2026 — afirma que não há página dedicada de cupons), Thiago Rodrigo (20/12) | 3 candidatos; `url_cupons: null` |
| Americanas | Thiago Rodrigo (20/12/2026), Big Cupom (20/12), Instagram oficial @americanas (10/12, 12DO12 — excluído) | 3 candidatos |
| Casas Bahia | Thiago Rodrigo (20/12/2026), TomaCupom (03/12, PEDECUPOM) | 3 candidatos; sem URL oficial da seleção Pede Cupom |
| AliExpress | Tecnoblog (15/12/2026, códigos SNBR), Thiago Rodrigo (20/12) | 3 candidatos; TDP do 12.12 excluídos por vencimento |
| KaBuM! | Thiago Rodrigo (20/12/2026), CupomZeiros (20/12), Cupons360 (validade 21/12), home oficial lida (só banners) | 3 candidatos |
| Pichau | Promobit (10% acima de R$ 199 até 31/12, **sem código exibido**), Cupom.org (percentuais genéricos) | **0 cupons** — sem código confiável verificável |
| Terabyte | CupomDescontos (conferido 20/12/2026; declara códigos não testados) | 3 candidatos |

URLs completas de cada fonte estão no JSON, em `fonte_url` de cada cupom/oferta.

## Bloqueios e limites encontrados

- **Mercado Livre e Shopee**: domínio bloqueado para leitura direta pela ferramenta de fetch.
  Registrado e seguido em frente, sem contorno.
- **KaBuM!**: home oficial abriu, mas retornou só banners, sem códigos.
- **Magalu**: sem página dedicada de cupons (segundo o Tecnoblog, 18/12/2026).
- **Amazon, Americanas, Casas Bahia, AliExpress, Pichau, Terabyte**: nenhuma página oficial pública
  de cupons localizada em fonte aberta nesta rodada; `url_cupons` ficou `null` (não chutar URL).
- Sites de cupons frequentemente escondem o código atrás de clique/afiliado ou exibem percentuais
  genéricos sem regra — nesses casos o item vira, no máximo, `ofertas` sem código, nunca cupom copiável.
- Validades divergentes entre fontes (ex.: JBL25OFF do KaBuM!) foram omitidas (`validade: null`)
  em vez de escolher uma sem prova.

## Como a checagem diária atualiza sem duplicar

1. **Id estável por loja** (`mercado-livre`, `shopee`, `amazon-brasil`, `magalu`, `americanas`,
   `casas-bahia`, `aliexpress`, `kabum`, `pichau`, `terabyte`): nunca renomear nem recriar a loja;
   atualizar o objeto existente.
2. **Chave do cupom dentro da loja**: `codigo` normalizado (maiúsculas, sem espaços). Cupom sem código
   usa `titulo` normalizado como chave. Se a chave já existe, **atualizar** condições/validade/fonte/
   `conferido_em` no mesmo item — nunca acrescentar duplicado.
3. A cada rodada: atualizar `atualizado_em` do arquivo e `conferido_em` só dos itens reconferidos;
   item não reconferido mantém a data antiga (o front pode esmaecer itens velhos).
4. Cupom cuja `validade` passou: remover da lista ativa (ou marcar `expirado` por no máximo uma
   rodada, se o front quiser mostrar o que acabou de vencer).
5. Só promover `candidato` → `confirmado` quando o código for lido na própria loja/canal oficial,
   com a URL oficial em `fonte_url`. Relato de site de cupons, mesmo dizendo "verificado", continua
   candidato.
6. Se uma fonte bloquear ou sumir, registrar na `observacao` da loja e manter os itens anteriores
   com a data antiga — não apagar por falha de leitura, nem inventar substituto.
7. Validar o JSON (`python3 -m json.tool`) antes de publicar qualquer atualização.

## Nota de integração (coordenação + QA, 2026-12-20)

As contagens acima são as desta frente, antes da integração. No catálogo
final, KaBuM!, Pichau e Terabyte aparecem uma única vez, nesta seção
(marketplaces), com o @ do Instagram, e os cupons que a Frente B leu nas
páginas oficiais entraram junto: Pichau com 2 confirmados
(`PROJETOVERAO`, `DINGOBELLS`), Terabyte com 5 cupons (3 candidatos desta
frente + 2 confirmados da página oficial) e KaBuM! com 4 candidatos (o
quarto, `CONEC10`, via Seletronic). Ou seja: "nenhum confirmado" e "Pichau
sem cupom" valem para a rodada desta frente, não para o JSON final —
totais finais no README (19 lojas, 48 cupons).
