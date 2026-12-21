# Pesquisa Instagram — Radar de Compras (Frente B)

> **Registro histórico de pesquisa (2026-12-20), não a vitrine atual.**
> Este documento registra o limite real de captura de anúncios e o desenho
> que alimentou parte do **diretório interno** (`data/*.json`). No conceito
> atual não há grade/seção de anunciantes para navegar: a pessoa busca a
> loja pelo nome, confirma e favorita (ver
> [`busca-de-loja.md`](busca-de-loja.md)); colar/compartilhar link é ação
> secundária. O limite abaixo continua valendo — **sem captura automática
> de anúncio do Instagram** — e o processo vigente de conferência é o de
> [`verificacao-cupons.md`](verificacao-cupons.md).

Data da conferência: 2026-12-20.

## O limite real, sem promessa falsa

Quem mantém o site pediu para o Radar pegar os anunciantes de eletrônicos e roupas que
aparecem para ele no Instagram ("ele já pega sempre que aparecer anúncio lá").
Isso **não é possível de forma automática e em tempo real** com o que existe
hoje:

- O conector do Instagram (`/opt/hatch/connectors/instagram/CONNECTOR.md`)
  **não lê a timeline ranqueada** ("It cannot read the ranked home timeline
  or another person's following list") e o comando `feed` só aceita
  `--variant following` (contas seguidas) ou `--variant favorites`
  (close friends) — "The ranked home timeline cannot be read, and any other
  value fails" (`references/read-results.md`).
- Anúncios patrocinados exibidos pessoalmente para quem mantém o site **não são
  expostos pelo conector**: não há comando de anúncios recebidos, nem leitura
  do que o algoritmo mostrou para a conta dele. O que o conector lê é
  conteúdo público/da própria conta: busca de contas (`account-search`),
  perfis públicos (`profile`/`user-profile`), posts públicos de uma conta
  (`posts --username`), feed de seguidos/favoritos, salvos, stories de
  seguidos, comentários etc.
- Há duas contas conectadas. Como a
  tarefa não escolheu qual conta seria a identidade de leitura, esta frente
  **não usou `account-search`/`posts` do conector** (o CONNECTOR.md manda
  resolver a conta antes do comando e nunca escolher arbitrariamente) e
  verificou os perfis por fontes públicas na web. Para a checagem periódica
  futura, quem mantém o site/coordenador precisa fixar uma conta de leitura.

Conclusão honesta: o Radar **não captura o anúncio que apareceu para ele**.
O que dá para construir é o desenho abaixo, em três frentes que se completam.

## (a) Monitoramento de anunciantes públicos

Lista curada de lojas/marcas de eletrônicos e roupas que anunciam no
Instagram, descoberta por fontes públicas e verificáveis — nunca por chute:

1. **Sites oficiais das marcas**: páginas oficiais de cupons/ofertas são a
   fonte mais forte. Cupom publicado na própria loja = `confirmado`
   (ex.: Pichau `/promocao/cupons/...`, TerabyteShop `/cupons`, Renner
   `/cupom-de-desconto`, Nike `/hotsite/cupom-nike`, Samsung
   `/br/offer/coupons/`).
2. **Perfis públicos no Instagram**: o @ só entra se verificado em fonte
   (canal oficial da marca, post público da conta, regulamento oficial).
   Sem fonte clara, `instagram: null` (foi o caso da Nike Brasil nesta
   rodada).
3. **Biblioteca de Anúncios da Meta** (facebook.com/ads/library): busca
   pública e gratuita, sem login, dos anúncios **ativos** no Facebook,
   Instagram e demais tecnologias da Meta; no Brasil, para anúncio
   comercial, mostra criativo, Página, plataformas e data de início — sem
   gasto, impressões ou alcance, e sem arquivo depois que sai do ar
   (guias conferidos em 09–10/12/2026: Nolyn e boraADS). Ela serve para
   confirmar que uma marca está anunciando e ler a oferta do criativo,
   **não** para saber o que foi exibido para quem mantém o site.
   - **Bloqueio nesta frente**: sem navegador ao vivo neste subagente, não
     foi possível abrir e filtrar a Biblioteca por anunciante nesta rodada.
     A confirmação de atividade veio de fontes públicas secundárias
     (ex.: análise CreHub de 04/12/2026 sobre os anúncios da Insider na
     Biblioteca) e das páginas oficiais. Na checagem periódica, quem tiver
     navegador pode abrir a Biblioteca (país Brasil, "Todos os anúncios",
     nome da marca) e registrar criativo + data de início como fonte.
4. **Fontes externas de cupom** (sites de cupons, criadores, vendedores):
   cupom fora da loja entra sempre como `candidato` não testado, com
   `fonte_nome`, `fonte_url` e `conferido_em`. Nunca testar em checkout sem
   quem mantém o site pedir; nunca inventar código, desconto ou validade — sem fonte,
   o campo fica `null` e a observação explica a ausência.

Resultado desta rodada em `data/anunciantes-instagram.json`: 9 anunciantes
(KaBuM!, Pichau, TerabyteShop, Samsung Brasil, SHEIN Brasil, Insider Store,
Lojas Renner, Reserva, Nike Brasil), com cupons confirmados nas lojas que
publicam cupom no próprio site e candidatos marcados nas demais.

## (b) Entrada rápida: colar link/print do anúncio que ele viu (desenho da época)

Como o anúncio personalizado só quem mantém o site vê, o fluxo desenhado na
época era ele mandar o que viu e o Radar extrair e guardar. **Estado
atual:** o que entrou no site foi colar/compartilhar o **link** (ação
secundária, fluxo de extração); print/OCR e botão "Vi um anúncio" não são
o fluxo vigente — loja nova entra pela busca com confirmação ou pela
reserva manual de colar link. O desenho original fica registrado abaixo:

- **Botão/campo "Vi um anúncio"** no Radar (e, no chat, ele pode mandar
  direto para o Muse): aceita **link do post/reel/anúncio**, **print**
  (imagem) ou **texto colado** (legenda/cupom).
- **Extração**: do link, ler o post público (o conector lê post/reel por
  URL sem precisar da conta dele para o conteúdo público) e puxar autor,
  legenda e links; do print, OCR/leitura da imagem para achar loja, @,
  cupom, desconto e validade; do texto, regex de código de cupom
  (maiúsculas/números) + valores em R$ e %.
- **Confirmação antes de salvar**: mostrar o que foi extraído (loja, cupom,
  desconto, condições, validade) para quem mantém o site confirmar/corrigir com um
  toque. Nada entra na base sem essa confirmação.
- **Registro com procedência**: item salvo com `status: candidato`,
  fonte "Anúncio visto por quem mantém o site no Instagram em <data>" e a data. Se a
  loja já existe no diretório, o cupom entra nela; se é nova, ela só entra
  na base após conferência pelas fontes oficiais (checagem diária).
- **Privacidade do print**: o print é dado pessoal dele (pode mostrar
  notificações, nome, foto). Guardar só os campos extraídos; não publicar
  a imagem no site público nem guardar o print além do necessário para a
  extração, salvo se ele pedir.

## (c) Checagem periódica programável

- **Cadência sugerida**: semanal (anúncio/cupom de Instagram gira rápido;
  diária só para as lojas favoritas dele, alinhado ao monitoramento já
  existente dos sites de compras). Cada rodada atualiza
  `atualizado_em`/`conferido_em`, marca cupom vencido como `expirado` em
  vez de apagar, e só avisa quem mantém o site se houver cupom/oferta **novo** ou
  mudança relevante — sem repetir a mesma oferta.
- **O que a rodada faz, por loja da lista**:
  1. Relê a página oficial de cupons/ofertas (fonte `confirmado`).
  2. Se houver conta de leitura fixada, lê os posts públicos recentes do
     perfil oficial via conector (`posts --username <perfil>`) procurando
     cupom/oferta na legenda — isso é conteúdo público da marca, não o
     anúncio personalizado dele.
  3. Opcional, com navegador: consulta a Biblioteca de Anúncios da Meta
     (Brasil, anúncios ativos da Página) para registrar criativos novos
     com cupom.
  4. Fontes externas só entram como `candidato`, com fonte e data.
- **Limites que a rodada precisa respeitar**: rate limit do conector
  (429 = parar tudo naquela rodada), no máximo dezenas de perfis/posts por
  rodada, e nenhuma ação de escrita no Instagram (não seguir, não curtir,
  não comentar) — só leitura pública.

## Privacidade

- **Nada dos salvos privados de quem mantém o site entra no site público**: nem posts
  salvos, coleções, curtidas, seguidos ou qualquer dado das contas
  pessoais. O diretório público só carrega lojas, perfis
  públicos de marcas, ofertas e cupons com fonte pública. Favorita e
  produto salvo de visitante ficam só no aparelho de cada um.
- Os sites dele (Berzerk, Alpha Co, Black Dragon Esporte) entram porque ele
  pediu para guardar/monitorar; a ressalva da Alpha Co (assumida sem
  confirmação) fica registrada na observação até ele confirmar.
- Links salvos sem parâmetros de rastreamento (nada de `fbclid` etc.).

## Nota de integração (coordenação + QA, 2026-12-20)

Os 9 anunciantes acima são o resultado desta frente. Na integração,
KaBuM!, Pichau e TerabyteShop foram deduplicados para o arquivo de
marketplaces do diretório interno (entrada única com o @ do perfil, cupons
das duas frentes mesclados), então `data/anunciantes-instagram.json` ficou
com 6 lojas: Samsung Brasil, SHEIN Brasil, Insider Store, Lojas Renner,
Reserva e Nike Brasil. Totais da conferência no README (19 lojas no
diretório, 48 cupons).
