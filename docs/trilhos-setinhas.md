# Trilhos da home: setinhas e peek (sem barra de rolagem)

Pedido do dono (2026-12-21): no slider inicial, trocar a barra de rolagem
por setinhas nas extremidades indicando que ainda tem item para rolar,
seguindo o padrão de carrossel que mostra parte do item seguinte cortado
na borda (peek).

## Onde vale

Os três trilhos horizontais da home, para consistência:

- chips de categorias (`#filtros-linha`);
- **Destaques do dia** (`#trilho-destaques`) — o slider inicial;
- Lojas em destaque (`#trilho-lojas`) — no desktop ela vira grade, então
  lá nenhuma setinha aparece (tudo cabe).

## Como funciona

- Implementação em `assets/js/trilhos.js` + bloco "Setinhas dos trilhos"
  no `assets/css/styles.css`. As setinhas são criadas pelo JS; a barra de
  rolagem só some quando ele roda (classe `.com-setas`). Sem JS, a barra
  continua visível e o trilho funciona como antes.
- Setinha da esquerda some no início; a da direita avança uma "página"
  (quantos itens cabem inteiros: 1 card no celular, 3 no desktop).
- **Loop sem duplicar conteúdo**: duplicar card focável quebraria teclado
  e leitor de tela. Ao chegar no fim, a setinha da direita muda o rótulo
  para "Voltar ao início…" e fica preenchida; tocar nela rola de volta
  ao começo. Nada de cópia escondida no DOM.
- Peek: largura do card é fração do trilho (1,22 no celular; 2,35 no
  tablet; 3,35 no desktop), então o próximo card sempre aparece cortado
  na borda — o corte nunca fecha exato em nenhuma largura.
- Snap suave (`proximity`, não `mandatory`): encaixa sem prender quem
  desliza com o dedo. Rolagem por dedo, mouse e Tab pelos itens segue
  normal; `prefers-reduced-motion` desliga a rolagem animada das setinhas.
- Estados recalculados em scroll, resize/rotação e quando o conteúdo do
  trilho é renderizado de novo (MutationObserver), porque os cards são
  montados pelo `app.js`.
- Alvo de 44px, foco visível, rótulos em pt-BR simples, contraste AA nos
  temas claro e escuro. As setinhas são absolutas dentro da seção (não
  fixas): não cobrem a barra inferior nem o botão flutuante, e o último
  item para antes da setinha graças a um espaçador no fim do trilho —
  que não conta como conteúdo: se tudo cabe, nenhuma setinha aparece.

Testes: `node scripts/testar-trilhos.mjs` (lógica de estado/destino/loop,
matemática do peek e conferência de versão HTML/CSS/SW).
