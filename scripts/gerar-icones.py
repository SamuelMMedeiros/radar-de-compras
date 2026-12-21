#!/usr/bin/env python3
"""Gera os PNGs da marca do Radar de Compras com PIL.

A fonte da marca é assets/img/logo.svg (viewBox 64x64): etiqueta de preço
(cupom) azul #2563eb apontando para o canto superior direito, anéis do
radar brancos recortados dentro dela a partir do furo da etiqueta
(46, 18), varredura âmbar #fbbf24 e ponto da oferta detectada. Este
script redesenha a mesma geometria (sem rsvg/inkscape/convert) para os
formatos que pedem PNG:

  assets/img/icon-192.png          PWA purpose any (tile azul-marinho)
  assets/img/icon-512.png          PWA purpose any
  assets/img/icon-maskable-512.png PWA maskable: fundo sangrando e marca
      reduzida para caber na zona segura central de 80%
  assets/img/icon-180.png          apple-touch-icon (quadrado cheio)
  assets/img/favicon-32.png        favicon PNG de reserva (transparente,
      traços grossos como o favicon.svg, legível em 16px)
  assets/img/og.png                og:image 1200x630 (marca + nome)

Desenha em supersampling e reduz com LANCZOS para antialias. Sem emoji,
sem imagem de terceiros; a tipografia do og.png é a DejaVu Sans Bold do
sistema (só para gerar o PNG — o site não carrega fonte externa).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parent.parent
PASTA_IMG = RAIZ / "assets" / "img"

AZUL = (0x25, 0x63, 0xEB, 255)       # #2563eb — etiqueta
MARINHO = (0x16, 0x23, 0x3A, 255)    # #16233a — tile / fundo do og
MARINHO_CLARO = (0x1E, 0x2D, 0x4A, 255)  # #1e2d4a — gradiente do og
BRANCO = (255, 255, 255, 255)
AMBAR = (0xFB, 0xBF, 0x24, 255)      # #fbbf24 — varredura e detecção
SS = 4                               # fator de supersampling

# Vértices da etiqueta no viewBox 64x64 (mesmos do logo.svg, sem o
# arredondamento de canto, que aqui vem do traço com junta curva).
ETIQUETA = [(36, 8), (56, 8), (56, 28), (28, 56), (8, 36)]
CENTRO = (46, 18)                    # furo da etiqueta = centro do radar


def desenhar_marca(tamanho, grosso=False):
    """Marca transparente de `tamanho` px (a etiqueta ocupa o quadro).

    grosso=True reproduz o favicon.svg: traços mais largos e sem a
    perfuração pontilhada, para ler em 16px.
    """
    s = tamanho * SS
    u = s / 64.0
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))

    def P(x, y):
        return (x * u, y * u)

    pontos = [P(x, y) for x, y in ETIQUETA]

    # Etiqueta: polígono + contorno da mesma cor com junta curva, o que
    # arredonda os cantos como o path do SVG.
    d = ImageDraw.Draw(img)
    d.polygon(pontos, fill=AZUL)
    d.line(pontos + [pontos[0]], fill=AZUL, width=round(5 * u), joint="curve")

    # Camada interna (faceta, anéis, perfuração, varredura) recortada
    # pela etiqueta, como o clipPath do SVG.
    camada = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    dc = ImageDraw.Draw(camada)
    if not grosso:
        dc.polygon([P(36, 8), P(56, 8), P(56, 28), P(46, 18)],
                   fill=(255, 255, 255, 20))
    cx, cy = P(*CENTRO)
    aneis = [(14, 255), (23, 128)] if grosso else [(13, 230), (22, 115)]
    largura_anel = round((5.5 if grosso else 4) * u)
    for raio, alfa in aneis:
        r = raio * u
        # Quadrante sudoeste: de 90° (sul) a 180° (oeste) no PIL.
        dc.arc([cx - r, cy - r, cx + r, cy + r], start=90, end=180,
               fill=(255, 255, 255, alfa), width=largura_anel)
    if not grosso:
        # Perfuração do cupom: pontos ao longo da diagonal perto da
        # ponta sudoeste da etiqueta.
        for i in range(4):
            t = i / 3
            px, py = P(19.5 + 13 * t, 28.5 + 13 * t)
            pr = 1.5 * u
            dc.ellipse([px - pr, py - pr, px + pr, py + pr],
                       fill=(255, 255, 255, 166))
    fim = P(33, 31) if grosso else P(33.5, 30.5)
    largura_varredura = round((5.5 if grosso else 4.5) * u)
    dc.line([(cx, cy), fim], fill=AMBAR, width=largura_varredura)
    pr = largura_varredura / 2
    dc.ellipse([fim[0] - pr, fim[1] - pr, fim[0] + pr, fim[1] + pr],
               fill=AMBAR)

    mascara = Image.new("L", (s, s), 0)
    dm = ImageDraw.Draw(mascara)
    dm.polygon(pontos, fill=255)
    dm.line(pontos + [pontos[0]], fill=255, width=round(5 * u), joint="curve")
    img.paste(Image.alpha_composite(img, camada), (0, 0), mascara)

    # Ponto da oferta detectada e centro do radar (furo da etiqueta),
    # por cima do recorte, com anel branco como no SVG.
    d = ImageDraw.Draw(img)
    for (px, py), raio, anel in (
        (fim, 4.4 if grosso else 3.8, 1.8 if grosso else 1.6),
        ((cx, cy), 5.2 if grosso else 4.6, 2.2 if grosso else 2),
    ):
        r = raio * u
        d.ellipse([px - r, py - r, px + r, py + r], fill=AMBAR,
                  outline=BRANCO, width=max(1, round(anel * u)))

    return img.resize((tamanho, tamanho), Image.LANCZOS)


def icone_tile(tamanho, escala_marca, arredondado=True):
    """Ícone PWA: marca sobre tile azul-marinho (a etiqueta azul precisa
    de fundo escuro para se destacar; sobre azul ela sumiria)."""
    s = tamanho * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if arredondado:
        d.rounded_rectangle([0, 0, s - 1, s - 1],
                            radius=round(s * 0.22), fill=MARINHO)
    else:
        d.rectangle([0, 0, s - 1, s - 1], fill=MARINHO)
    lado = round(s * escala_marca)
    marca = desenhar_marca(lado // SS)
    marca = marca.resize((lado, lado), Image.LANCZOS)
    img.alpha_composite(marca, ((s - lado) // 2, (s - lado) // 2))
    return img.resize((tamanho, tamanho), Image.LANCZOS)


def fonte(tamanho, negrito=True):
    nome = "DejaVuSans-Bold.ttf" if negrito else "DejaVuSans.ttf"
    for pasta in ("/usr/share/fonts/truetype/dejavu", "/usr/share/fonts"):
        caminho = Path(pasta) / nome
        if caminho.is_file():
            return ImageFont.truetype(str(caminho), tamanho)
    return ImageFont.load_default()


def og_image():
    """og:image 1200x630: marca grande, nome e promessa em uma linha."""
    largura, altura = 1200, 630
    img = Image.new("RGBA", (largura, altura), MARINHO)
    d = ImageDraw.Draw(img)
    # Gradiente vertical discreto + anéis de radar no canto superior.
    for y in range(altura):
        t = y / altura
        cor = tuple(round(MARINHO[i] + (MARINHO_CLARO[i] - MARINHO[i]) * t)
                    for i in range(3)) + (255,)
        d.line([(0, y), (largura, y)], fill=cor)
    camada = Image.new("RGBA", (largura, altura), (0, 0, 0, 0))
    dc = ImageDraw.Draw(camada)
    for raio in (90, 160, 230, 300):
        dc.ellipse([1050 - raio, -40 - raio, 1050 + raio, -40 + raio],
                   outline=(255, 255, 255, 26), width=3)
    img.alpha_composite(camada)
    d = ImageDraw.Draw(img)

    marca = desenhar_marca(340)
    img.alpha_composite(marca, (90, (altura - 340) // 2))

    x = 490
    d.text((x, 150), "Radar de", font=fonte(96), fill=BRANCO)
    d.text((x, 258), "Compras", font=fonte(96), fill=BRANCO)
    d.text((x, 392), "Cupons e ofertas das suas lojas",
           font=fonte(37, negrito=False), fill=(0xA9, 0xB8, 0xD0, 255))
    # Selo âmbar com a ação principal do site.
    texto_selo = "Copie o cupom com um toque"
    f_selo = fonte(32)
    caixa = d.textbbox((0, 0), texto_selo, font=f_selo)
    selo_largura = caixa[2] - caixa[0] + 56
    d.rounded_rectangle([x, 462, x + selo_largura, 462 + 62],
                        radius=31, fill=AMBAR)
    d.text((x + 28, 462 + 13), texto_selo, font=f_selo, fill=MARINHO)
    return img.convert("RGB")


def main():
    saidas = [
        ("icon-192.png", icone_tile(192, 0.80)),
        ("icon-512.png", icone_tile(512, 0.80)),
        # Maskable: fundo sangrando, marca a 56% para os cantos da
        # etiqueta ficarem dentro da zona segura central de 80%.
        ("icon-maskable-512.png", icone_tile(512, 0.56, arredondado=False)),
        ("icon-180.png", icone_tile(180, 0.78, arredondado=False)),
        ("favicon-32.png", desenhar_marca(32, grosso=True)),
        ("og.png", og_image()),
    ]
    for nome, img in saidas:
        caminho = PASTA_IMG / nome
        img.save(caminho, "PNG", optimize=True)
        print(f"{caminho.relative_to(RAIZ)}: {img.size[0]}x{img.size[1]} "
              f"{img.mode}, {caminho.stat().st_size} bytes")


if __name__ == "__main__":
    main()
