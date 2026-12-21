# Marca e logo — Radar de Compras

## Conceito

Etiqueta de preço (o cupom) apontando para o canto superior direito, com
os anéis do radar recortados dentro dela. O furo da etiqueta é o centro
do radar; a varredura âmbar sai dele e termina no ponto da **oferta
detectada**. A perfuração pontilhada perto da ponta reforça a leitura de
cupom. Desenho vetorial próprio, sem emoji e sem imagem de terceiros.

- **Azul `#2563eb`** (etiqueta): o mesmo `--accent` do tema claro. Lê
  sobre fundo claro (5,2:1) e sobre a superfície escura do tema
  (3,0:1, o mínimo para elemento gráfico) — uma versão só serve aos
  dois temas.
- **Âmbar `#fbbf24`** (varredura e detecção): o sinal de "achou".
- **Azul-marinho `#16233a`**: fundo do tile dos ícones PWA/apple-touch
  e do `og:image` (a etiqueta azul sumiria sobre tile azul).

## Arquivos

| Arquivo | Uso |
|---|---|
| `assets/img/logo.svg` | Marca principal (topo das 4 páginas, rodapé da home, ícone SVG do manifest) |
| `assets/img/favicon.svg` | Mesma marca com traços mais grossos e sem perfuração — legível em 16px |
| `assets/img/favicon-32.png` | Favicon PNG de reserva |
| `assets/img/icon-192.png` / `icon-512.png` | PWA `purpose: any` (tile azul-marinho) |
| `assets/img/icon-maskable-512.png` | PWA `maskable` (fundo sangrando, marca na zona segura) |
| `assets/img/icon-180.png` | `apple-touch-icon` |
| `assets/img/og.png` | `og:image`/`twitter:card` 1200×630 (marca + nome) |
| `assets/img/placeholder.svg` | Arte de reserva com a marca, para referências antigas; os cards usam a inicial+cor da loja |

Os PNGs são gerados por `python3 scripts/gerar-icones.py` (PIL, mesma
geometria do `logo.svg`). Mexeu na marca? Regenere os PNGs, suba o
`?v=` dos assets no HTML e a versão do `sw.js`, como manda a regra de
cache do projeto.

## Uso

- Ao lado do nome "Radar de Compras" no topo, 38px; respiro mínimo de
  meia marca ao redor; não esticar, não girar (o giro de -6° é só o
  hover do topo), não trocar as cores.
- Tamanho mínimo: 16px (favicon). Abaixo disso, nada.
- Cards sem foto não usam a logo nem foto inventada: mostram a inicial
  da loja sobre uma cor da paleta própria do site (determinística pelo
  id da loja; Mercado Livre em amarelo). Não é a cor oficial da loja.
