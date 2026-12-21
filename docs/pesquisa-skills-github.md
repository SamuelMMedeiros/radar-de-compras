# Pesquisa de skills e referências no GitHub — Radar de Compras

Data da conferência: 2026-12-20/21 (horário de Brasília). Escopo: site estático
mobile-first, PWA, bookmarklet testador de cupom, histórico de preço e funções
Netlify. Regras do projeto respeitadas nesta pesquisa: nunca exibir o nome de
quem mantém o site e não adotar dependência pesada sem necessidade comprovada.

**Método e limites.** Busca web + abertura dos repositórios mais relevantes.
Estrelas e datas abaixo são as exibidas na página do repositório ou na fonte
citada na data da conferência; estrelas medem atenção, não qualidade. Nenhum
código de terceiros foi instalado ou copiado: "adotado" significa padrão,
critério ou prática concreta a seguir na construção e no QA. Licença importa
mesmo para inspiração quando há cópia de texto/código — por isso ela está na
tabela, e projetos copyleft (GPL/AGPL) ou sem licença clara foram tratados só
como referência de comportamento, nunca como fonte de código.

## Resumo executivo — top achados

1. **Vercel `web-design-guidelines`** (skill oficial, MIT) é o achado mais
   diretamente aplicável: auditoria de UI com 100+ regras de acessibilidade,
   foco, formulários, animação, tipografia, imagens, performance, navegação,
   tema escuro, toque e i18n. Vira a espinha dorsal do checklist de QA.
2. **Anthropic `frontend-design` + `webapp-testing`** (skills oficiais,
   Apache-2.0 por pasta): direção visual intencional (anti-template) e teste
   de webapp com Playwright no padrão reconhecimento-antes-de-agir.
3. **Open Props** (MIT): vocabulário de design tokens em CSS puro
   (espaçamento, raio, sombra, easing, tamanhos fluidos, media queries
   nomeadas como movimento ok). Adotar o *padrão de nomenclatura/escala* nos
   tokens próprios, sem importar a folha inteira.
4. **axe-core + Lighthouse** (MPL-2.0 / Apache-2.0): auditoria automática de
   acessibilidade (WCAG 2.0–2.2) e performance/SEO/PWA. O próprio axe avisa
   que encontra em média ~57% dos problemas WCAG — automático não substitui
   teste manual de teclado, foco e leitor de tela.
5. **Caramel** (AGPL-3.0, referência de comportamento): o laço de teste de
   cupom certo — testar um por um no checkout, mostrar a economia de cada um
   em tempo real, ficar com o melhor, pedir só as permissões necessárias e
   **nunca sobrescrever link de afiliado de terceiros**. Código não reutilizável
   aqui (AGPL + stack Next/Postgres desproporcional).
6. **changedetection.io / PriceBuddy / price-tracker**: histórico de preço
   útil é gráfico + limiar (abaixo de X, % de queda) + mínimo de 30/90 dias/
   histórico, com extração em cascata (JSON-LD → microdata → Open Graph →
   seletores → regex) e candidato de preço rotulado pela fonte quando há
   ambiguidade. Nenhum entra como dependência (Python/PHP/Node self-hosted).
7. **Bookmarklet**: as referências convergem — IIFE, URL-encodado,
   autocontido, curto; CSP da loja pode bloquear script externo e até
   `javascript:`; no celular a instalação é o ponto fraco. Logo: bookmarklet
   como caminho complementar, nunca único, com alternativa manual (copiar
   código) sempre visível.

## Tabela pesquisado / adotado / descartado

| Achado (repo/URL) | Estrelas / manutenção | Licença | O que faz | Veredito e motivo |
|---|---|---|---|---|
| vercel-labs/agent-skills — `web-design-guidelines` — https://github.com/Vercel-Labs/agent-skills | 36.171★ na abertura; repo criado em 2025-12-08, releases ativas | MIT | Skill que audita UI em 100+ regras: a11y, foco visível/`focus-visible`, formulários, `prefers-reduced-motion`, `tabular-nums`, dimensões/lazy de imagem, URL reflete estado, `color-scheme`/`theme-color`, toque, `Intl.*` | **Adotado (padrões)** — checklist de QA abaixo deriva daqui; sem instalar a skill |
| anthropics/skills — `frontend-design`, `webapp-testing` — https://github.com/anthropics/skills | ~210 mil★ (fontes de 18–20/12/2026); push recente em dez/2026 | Apache-2.0 por pasta de skill (sem licença única do repo; skills de documento são source-available) | Direção visual intencional anti-template; teste Playwright com reconhecimento antes da ação, screenshot e logs | **Adotado (padrões)** — plano visual curto antes de codar; QA com screenshot mobile/desktop e console limpo |
| Sagargupta16/awesome-skills — https://github.com/Sagargupta16/awesome-skills | 54★, 60 forks na abertura; criado em 2026-11-01 | CC0-1.0 (a lista) | Lista curada de Agent Skills com CI: exige `SKILL.md` com nome/descrição, licença aberta, push nos últimos 180 dias, não arquivado, README de uso | **Adotado (critério)** — régua para avaliar qualquer skill futura; lista em si é nova/pequena, não é fonte de verdade |
| argyleink/open-props — https://github.com/argyleink/open-props/ | 5.633★ na abertura; último push citado em 11/10/2026; release marcada antiga (v1.6.0, 2023) | MIT | 500+ tokens CSS: cores, tamanhos, sombras, raios, easing, animações, media queries nomeadas; baixa especificidade via `:where()` | **Adotado (vocabulário)** — escala e nomes nos tokens próprios; **descartado importar** a folha/CDN (peso e cache externo sem necessidade) |
| GovBR-DS / DSGov (Padrão Digital de Governo) — https://gov.br/ds e https://webcomponent-ds.estaleiro.serpro.gov.br/docs/guias-tecnicos/anatomia-de-componente/ | Design system oficial, 36–41 componentes; docs atualizadas em dez/2026 | CC0 e MIT (citado nas fontes) | Componentes acessíveis e-MAG/WCAG, skip-link de primeira classe, escala 8px, foco dedicado | **Adotado (padrões)** — skip-link, semântico antes de ARIA, `:focus-visible`, movimento só com `prefers-reduced-motion: no-preference`; **descartado** usar a biblioteca/identidade gov.br num site de compras |
| dequelabs/axe-core — https://github.com/dequelabs/axe-core | ~7,8–8,0 mil★; v4.14.1 em 16/11/2026 | MPL-2.0 | Motor de regras WCAG 2.0/2.1/2.2 A/AA/AAA; zero falso positivo como meta; ~57% dos problemas detectáveis automaticamente | **Adotado (QA)** — rodar tags `wcag2a/wcag2aa/wcag21aa/wcag22aa` nas telas principais; tratar "incomplete" como fila manual |
| GoogleChrome/lighthouse — https://github.com/GoogleChrome/lighthouse | 31.401★ na busca | Apache-2.0 | Auditoria de performance, acessibilidade, boas práticas e SEO | **Adotado (QA)** — orçamento mínimo antes de publicar; medir na URL publicada, não só local |
| GoogleChrome/lighthouse-ci — https://github.com/GoogleChrome/lighthouse-ci | 7.185★; push em dez/2026 | Apache-2.0 | Lighthouse em CI com assertions e mediana de várias execuções | **Adotado como ideia, adiado** — só vale se houver CI no repo; sem CI, rodar Lighthouse manual e registrar o resultado. Limites frouxos no começo para não virar alarme falso |
| GoogleChrome/workbox — https://github.com/GoogleChrome/workbox | ~13.073★; push em 03/12/2026 citado | MIT | Bibliotecas de service worker: precache revisionado, estratégias de runtime cache, offline fallback | **Descartado como dependência; adotado o vocabulário** — SW próprio curto com estratégias nomeadas (network-first p/ dados, cache-first p/ assets versionados, stale-while-revalidate p/ imagens). Workbox sem build é peso morto aqui |
| DevinoSolutions/caramel — https://github.com/DevinoSolutions/caramel | 149★, 1.422 commits na abertura; criado em 2025-01-08 | AGPL-3.0 | Extensão alternativa ao Honey: testa códigos um a um no checkout, medidor de economia em tempo real, fica com o melhor, 4.000+ lojas, não sobrescreve afiliado alheio, permissões mínimas | **Adotado (comportamento); descartado código/stack** — AGPL contamina o projeto e Next+Postgres é desproporcional para site estático |
| Abdallah-Alwarawreh/Syrup — http://github.com:443/Abdallah-Alwarawreh/Syrup | Criado em 2024-12-27; estrelas não confirmadas na abertura | GPL-3.0 | Extensão de cupons com backend trocável (padrão de API próprio) | **Descartado** — GPL e extensão completa fora do escopo; só confirma o padrão "backend de cupons separado da UI" |
| dgtlmoon/changedetection.io — https://github.com/dgtlmoon/changedetection.io | 36.537★ em 20/12/2026; release 0.71.x em dez/2026 | Apache-2.0 | Monitora páginas; modo preço/estoque com gráfico de histórico e limiares (teto/piso/%) | **Adotado (modelo de dados/UX); descartado rodar** — Python self-hosted não cabe em Netlify estático; limiar + gráfico entram no desenho |
| jez500/pricebuddy — https://github.com/jez500/pricebuddy | 1.835–1.839★; push e v1.1.6 em 18/12/2026 | GPL-3.0 (desde out/2026; versões antigas tinham termos extras) | Tracker self-hosted PHP/Laravel: histórico, meta de preço, veredito "bom preço/esperar", tags de afiliado ligadas por padrão com desligamento | **Adotado (UX); descartado código** — veredito com base declarada e disclosure de afiliado com opt-out claro; GPL/PHP fora |
| andrewschultzw/price-tracker — https://github.com/andrewschultzw/price-tracker | Atualizado 4 dias antes da busca; estrelas não exibidas no trecho | MIT (badge do README) | Extração em 6 estratégias em cascata, multi-loja por produto, mínimos 30/90 dias/histórico, sugestão de meta pelo percentil, share target Android | **Adotado (padrões)** — cascata de extração, mínimo histórico com cobertura mínima, share target; stack Node/SQLite/Playwright descartada |
| jairaj26/blinkit-deals — https://github.com/jairaj26/blinkit-deals/blob/HEAD/README.md | Não confirmado | MIT | Bookmarklet que abre uma gaveta (drawer) dentro da página da loja, sem extensão | **Adotado (formato de UI)** — painel injetado fechável, sem navegar para fora; escopo de uma loja só não serve como base |
| CSS-Tricks, guia de bookmarklets — https://css-tricks.com/a-complete-guide-to-bookmarklets/ | Guia mantido (atualizado há ~299 dias na busca) | Conteúdo editorial | IIFE, `encodeURIComponent`, CSP bloqueia cross-origin, limites práticos de tamanho (65.536 bytes Firefox/Safari no teste citado) | **Adotado (regras técnicas)** — bookmarklet curto, autocontido, encodado; falha de CSP é esperada e precisa de plano B |
| tonyfast/anno — https://github.com/tonyfast/anno | Não confirmado | Não confirmado na abertura | Bookmarklet loader de ~400 caracteres que injeta script externo; documenta onde não funciona (CSP, Trusted Types, mobile) | **Adotado (honestidade de limites)** — documentar onde não funciona; loader externo é justamente o que CSP mais bloqueia, então aqui preferir autocontido |
| codeatlasdev/ui — https://github.com/codeatlasdev/ui | 7★; atualizado 1 dia antes da busca | MIT | Design system Svelte 5/Astro, 380+ componentes, tokens OKLCH com contraste checado no build, skills/MCP para agentes | **Descartado** — framework novo e repo embrionário; só reforça "contraste checado no build/validador" |
| connerkward/ckw-design-skill — https://github.com/connerkward/ckw-design-skill | Criado em 2026-06-11; estrelas não confirmadas | Não confirmada | Skills de direção/sistema/composição anti-genérico | **Descartado por ora** — sobrepõe Anthropic/Vercel sem ganho claro; reavaliar só com licença e manutenção confirmadas |
| taste-skill (via reason-machines/trending-skills) — https://github.com/reason-machines/trending-skills/blob/HEAD/skills/taste-skill-frontend-design/SKILL.md | Não confirmado | Não confirmada no trecho | "Gosto" de frontend para agentes, com dials de variância/movimento/densidade | **Descartado** — estética de landing premium não é o problema de um utilitário de cupons; dial de movimento alto conflita com reduced-motion e performance mobile |
| joneshong-skills/frontend-design — https://github.com/joneshong-skills/frontend-design/blob/HEAD/SKILL.md | Não confirmado | Não confirmada no trecho | Base pesquisável de estilos/paletas/fontes + geração de design system | **Descartado** — processo pesado (scripts, banco de estilos) para um site que já tem identidade; risco de visual genérico de catálogo |
| lyndonkl/claude — https://github.com/lyndonkl/claude | 220★, atualizado 1 dia antes da busca | MIT | Coleção gigante: 275 skills e 85 agentes | **Descartado** — volume sem curadoria aplicável; custo de triagem maior que o ganho |
| fralapo/awesome-agent-skills / YangsonHung/awesome-agent-skills | Não confirmados | Não confirmadas | Coleções de skills (design, marketing, escrita etc.) | **Descartado por ora** — fora do foco (cupom/preço/PWA); a régua da lista curada acima cobre a triagem futura |

## Checklist acionável de QA (o que a construção deve seguir)

Cada item é verificável. Fonte entre colchetes.

### Design system e tokens
- [ ] Tokens próprios em CSS custom properties com escala consistente
      (espaçamento em múltiplos de 4/8px, raios, sombras, easing, tamanhos
      fluidos com `clamp()`), nomes semânticos (`--cor-fundo`, `--cor-texto`)
      e não valores soltos espalhados. [Open Props; GovBR-DS]
- [ ] Tema claro/escuro via `color-scheme` + `theme-color` coerente com o
      fundo real, sem flash de tema errado. [Vercel web-design-guidelines]
- [ ] Números de preço/desconto com `tabular-nums` para não "dançar" ao
      atualizar. [Vercel]
- [ ] Plano visual curto registrado antes de redesenhar tela (cores nomeadas,
      tipografia, conceito de layout) — nada de template genérico. [Anthropic
      frontend-design]

### Acessibilidade (meta WCAG 2.2 AA)
- [ ] Contraste: texto normal ≥ 4,5:1; texto grande ≥ 3:1; bordas de campo,
      ícones essenciais e indicador de foco ≥ 3:1 contra o adjacente. Sem
      arredondar (4,499:1 reprova). [WCAG 1.4.3/1.4.11 via checklist pesquisado]
- [ ] Foco sempre visível com `:focus-visible` (contorno ≥ 2px, offset),
      nunca `outline: none` sem substituto; elemento focado nunca totalmente
      escondido atrás de barra fixa inferior/superior (`scroll-margin` /
      `scroll-padding`). [Vercel; GovBR-DS; WCAG 2.4.7/2.4.11/2.4.13]
- [ ] Alvos de toque: mínimo absoluto 24×24px (AA), alvo de projeto
      **44×44px** em botões, chips, itens da barra inferior e "copiar cupom".
      [WCAG 2.5.8/2.5.5; referências mobile pesquisadas]
- [ ] HTML semântico antes de ARIA; todo controle com nome acessível;
      `aria-label` só onde o texto visível não basta; ordem de tabulação
      previsível, sem `tabindex` positivo. [GovBR-DS; Vercel]
- [ ] Skip-link como primeiro elemento focável ("Pular para o conteúdo").
      [GovBR-DS]
- [ ] Movimento: animações só sob `prefers-reduced-motion: no-preference`;
      com redução, sem deslocamento/escala — no máximo opacidade curta.
      [Vercel; GovBR-DS; Open Props]
- [ ] Modal/gaveta: foco entra ao abrir, fica preso enquanto aberto, Esc
      fecha, foco volta ao botão que abriu. [checklist WCAG pesquisado]
- [ ] Formulários: `label` visível associado, `autocomplete`/`inputmode`
      certos (busca, URL, código), erro descrito em texto e ligado com
      `aria-describedby`, nunca só cor. [Vercel]
- [ ] Imagens de produto com `alt` útil ou vazio se decorativa, `width`/
      `height` (ou `aspect-ratio`) para não deslocar layout, `loading="lazy"`
      fora da primeira dobra. [Vercel]
- [ ] Rodar axe-core (tags AA até 2.2) nas telas principais e tratar
      "incomplete" manualmente; lembrar que automático cobre ~57%.
      [axe-core]

### Mobile-first
- [ ] Sem rolagem horizontal em 320/360/390px; testar também 768 e 1280.
      [referências mobile pesquisadas]
- [ ] Barra de navegação inferior fixa respeita `env(safe-area-inset-bottom)`
      e não cobre conteúdo nem foco. [padrão BottomNav pesquisado]
- [ ] `viewport-fit=cover`, texto legível sem zoom (corpo ≥ 16px em campos
      para evitar zoom automático no iOS), uma coluna de leitura no celular.
- [ ] Estado refletido na URL quando fizer sentido (busca, loja selecionada)
      para voltar/compartilhar funcionar. [Vercel: navigation & state]
- [ ] Datas e preços formatados com `Intl.DateTimeFormat`/`Intl.NumberFormat`
      em pt-BR/BRL, nunca concatenação manual. [Vercel: locale & i18n]

### PWA e service worker
- [ ] Manifest completo (nome curto, ícones 192/512 + maskable, `display`,
      `theme_color`/`background_color` iguais ao CSS) e instalável de verdade
      no Android; iOS com `apple-touch-icon` e meta próprias.
- [ ] SW próprio e curto, estratégias nomeadas: assets versionados
      cache-first, HTML/dados network-first com fallback offline, imagens
      stale-while-revalidate. [Workbox como vocabulário]
- [ ] SW nunca intercepta requisição cross-origin nem devolve HTML no lugar
      de imagem/script que falhou; atualização de versão limpa cache antigo e
      assets CSS/JS são versionados no endereço (cache-busting). [lições do
      projeto + Workbox]
- [ ] Offline honesto: sem rede, mostrar último dado com data/hora da
      conferência, nunca preço/cupom como se fosse atual.
- [ ] Share target (se mantido) testado com link real compartilhado do
      navegador Android. [price-tracker]

### Bookmarklet testador de cupom
- [ ] IIFE, URL-encodado com `encodeURIComponent`, autocontido (sem script
      externo), o menor possível — bem abaixo dos limites práticos citados
      (65.536 bytes). [CSS-Tricks]
- [ ] UI em gaveta/painel injetado, fechável, sem apagar nem reorganizar a
      página da loja; estilos isolados (prefixo próprio ou Shadow DOM) para
      não herdar nem vazar CSS. [blinkit-deals; anno]
- [ ] Laço de teste um por um, mostrando resultado de cada código
      (aplicou/recusou/economia) e parando no melhor; nunca finalizar compra,
      nunca preencher dado pessoal/pagamento. [Caramel]
- [ ] Nunca sobrescrever parâmetro/link de afiliado já presente na página ou
      na URL. [Caramel]
- [ ] Falha esperada tratada: CSP/Trusted Types da loja podem bloquear —
      mensagem clara no site ("nesta loja o testador pode não abrir; copie o
      código") e botão de copiar sempre como caminho principal no celular,
      onde instalar bookmarklet é difícil. [CSS-Tricks; anno]
- [ ] Código do bookmarklet legível e auditável na página que o oferece
      (o usuário está executando JS na página da loja — transparência é o
      recurso de segurança). [guia de bookmarklets]
- [ ] Sem coleta: o bookmarklet não envia carrinho, URL completa com
      parâmetros pessoais nem qualquer dado para servidor próprio.

### Cupons, preço e histórico
- [ ] Todo cupom exibe condição de uso, validade e selo de verificação com
      significado visível; candidato não testado nunca aparece como garantido.
      [regra do projeto, reforçada por Caramel: economia medida, não prometida]
- [ ] Extração de produto/preço em cascata com fonte rotulada
      (JSON-LD → microdata → Open Graph → seletor → slug honesto); havendo
      vários preços candidatos, mostrar qual foi escolhido e por quê, em vez
      de chutar. [price-tracker; PriceGhost citado na busca]
- [ ] Histórico com gráfico simples + mínimo de 30/90 dias e de sempre, só
      com cobertura mínima de observações para não gritar "menor preço" com
      2 pontos. [price-tracker; changedetection.io]
- [ ] Veredito de preço ("bom momento/esperar") sempre com a base ao lado
      (média, mínimo, data), nunca selo seco. [PriceBuddy]
- [ ] Limiar do usuário (abaixo de R$ X ou −Y%) como modelo de alerta, sem
      prometer notificação que o site estático não entrega. [changedetection.io]
- [ ] Disclosure de afiliado visível e genérica (sem nome de quem mantém),
      e link de afiliado só onde a regra do projeto manda. [PriceBuddy:
      afiliado declarado e desligável; regra do projeto]

### Performance e publicação
- [ ] Lighthouse na URL publicada (mobile) antes de anunciar: acessibilidade
      e boas práticas sem regressão; performance/SEO com orçamento registrado
      e limites realistas (mediana, não uma execução só). [Lighthouse/LHCI]
- [ ] QA visual com screenshot em largura de celular e desktop + console sem
      erro, no padrão reconhecimento-antes-de-agir. [Anthropic webapp-testing]
- [ ] Sem dependência nova sem justificativa escrita: se um padrão resolve em
      CSS/JS próprio curto, ele vence biblioteca/framework. [critério desta
      pesquisa; régua da lista curada de skills]

## Skill reutilizável proposta (não instalada)

**Nome proposto:** `site-estatico-mobile-pwa-qa`
**Formato:** pasta com `SKILL.md` (frontmatter `name` + `description`, padrão
Agent Skills) e, opcionalmente, `references/checklist.md`.
**Licença proposta:** MIT (conteúdo próprio, escrito a partir de padrões
públicos citados acima — sem copiar texto das skills de terceiros).
**Conteúdo resumido:**
1. Quando usar: site estático mobile-first/PWA publicado em hospedagem
   estática com funções serverless, construído por frentes de agentes.
2. Tokens e tema (escala, semântica, claro/escuro, `tabular-nums`).
3. Checklist WCAG 2.2 AA operacional (contraste, foco, alvo 44px,
   reduced-motion, skip-link, modal, formulários).
4. PWA/SW sem biblioteca: estratégias nomeadas, cache-busting de assets,
   nunca interceptar cross-origin, offline com data da última conferência.
5. Bookmarklet seguro: IIFE autocontido, limites de CSP/mobile, plano B
   manual, nunca tocar em afiliado alheio nem em dado pessoal.
6. Dados de comércio honestos: cascata de extração rotulada, selo de
   verificação, histórico com cobertura mínima, disclosure de afiliado.
7. Portão de qualidade: axe + Lighthouse na URL publicada, screenshot
   mobile/desktop, console limpo, régua de adoção de dependência/skill
   (licença aberta, manutenção < 180 dias, README de uso).
8. Regras de privacidade do projeto que a skill deve carregar como padrão
   configurável (ex.: nunca exibir nome de quem mantém o site).

Ela serve aos próximos sites do mesmo padrão (catálogo, radar, painel)
sem acoplar nenhum deles a framework ou biblioteca nova.

## Fontes principais

- https://github.com/Vercel-Labs/agent-skills (aberto; 36.171★, MIT)
- https://github.com/anthropics/skills (via busca e lista curada; Apache-2.0 por skill)
- https://github.com/Sagargupta16/awesome-skills (aberto; 54★, CC0-1.0)
- https://github.com/argyleink/open-props/ (aberto; 5.633★, MIT)
- https://github.com/DevinoSolutions/caramel (aberto; 149★, AGPL-3.0)
- https://gov.br/ds e https://webcomponent-ds.estaleiro.serpro.gov.br/docs/guias-tecnicos/anatomia-de-componente/
- https://github.com/dequelabs/axe-core · https://github.com/GoogleChrome/lighthouse · https://github.com/GoogleChrome/lighthouse-ci · https://github.com/GoogleChrome/workbox
- https://github.com/dgtlmoon/changedetection.io · https://github.com/jez500/pricebuddy · https://github.com/andrewschultzw/price-tracker
- https://css-tricks.com/a-complete-guide-to-bookmarklets/ · https://github.com/tonyfast/anno · https://github.com/jairaj26/blinkit-deals/blob/HEAD/README.md
