#!/usr/bin/env python3
"""Valida os JSONs de dados do Radar de Compras. Só biblioteca padrão.

Contrato: data/schema.json (JSON Schema draft 2020-12). Este script aplica as
mesmas regras de formato e ainda as que o schema não alcança por validar um
documento por vez: ids únicos entre os três arquivos, tipo coerente com o
arquivo, fonte obrigatória em cupom confirmado/candidato e código de cupom
duplicado dentro da mesma loja.

Uso:
    python3 scripts/validar.py                 # valida ../data/*.json
    python3 scripts/validar.py --data-dir DIR  # valida os 3 arquivos em DIR
    python3 scripts/validar.py arquivo.json... # valida arquivos avulsos
                                               # (sem checar tipo x arquivo)

Saída: resumo de lojas/ofertas/cupons por status, avisos e erros.
Código de saída 0 = válido (avisos não reprovam); 1 = há erro.
"""

import argparse
import collections
import datetime
import json
import pathlib
import re
import sys
from urllib.parse import urlparse

RAIZ = pathlib.Path(__file__).resolve().parent.parent

# Arquivo -> tipo esperado de todas as lojas dele.
ARQUIVOS = {
    "meus-sites.json": "meu-site",
    "marketplaces.json": "marketplace",
    "anunciantes-instagram.json": "anunciante-instagram",
}
TIPOS = {"meu-site", "marketplace", "anunciante-instagram"}
STATUS_CUPOM = {"confirmado", "candidato", "expirado"}

CAMPOS_RAIZ = {"atualizado_em", "secao", "lojas"}
CAMPOS_LOJA = {
    "id", "nome", "tipo", "categorias", "url", "url_cupons", "instagram",
    "descricao", "favorito_padrao", "ofertas", "cupons", "observacao",
}
CAMPOS_OFERTA = {"titulo", "detalhe", "fonte_nome", "fonte_url", "conferido_em"}
CAMPOS_CUPOM = {
    "codigo", "titulo", "desconto", "condicoes", "status", "fonte_nome",
    "fonte_url", "conferido_em", "validade", "url_destino",
}

RE_SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
RE_INSTAGRAM = re.compile(r"^@?[A-Za-z0-9._]{1,30}$")
RE_DATA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class Relatorio:
    def __init__(self):
        self.erros = []
        self.avisos = []

    def erro(self, onde, msg):
        self.erros.append(f"{onde}: {msg}")

    def aviso(self, onde, msg):
        self.avisos.append(f"{onde}: {msg}")


def eh_texto(valor, vazio_ok=False):
    return isinstance(valor, str) and (vazio_ok or bool(valor.strip()))


def eh_url(valor):
    if not isinstance(valor, str) or any(c.isspace() for c in valor):
        return False
    partes = urlparse(valor)
    return partes.scheme in ("http", "https") and bool(partes.netloc)


def eh_data(valor):
    """Devolve datetime.date se for YYYY-MM-DD válido, senão None."""
    if not isinstance(valor, str) or not RE_DATA.match(valor):
        return None
    try:
        return datetime.date.fromisoformat(valor)
    except ValueError:
        return None


def checar_campos(rel, onde, obj, esperados):
    if not isinstance(obj, dict):
        rel.erro(onde, f"esperado objeto, veio {type(obj).__name__}")
        return False
    faltando = esperados - set(obj)
    sobrando = set(obj) - esperados
    if faltando:
        rel.erro(onde, f"campos obrigatórios faltando: {sorted(faltando)}")
    if sobrando:
        rel.erro(onde, f"campos fora do contrato: {sorted(sobrando)}")
    return True


def checar_url_ou_nulo(rel, onde, campo, valor):
    if valor is not None and not eh_url(valor):
        rel.erro(onde, f"{campo} deve ser URL http/https ou null: {valor!r}")


def checar_texto_ou_nulo(rel, onde, campo, valor):
    if valor is not None and not eh_texto(valor):
        rel.erro(onde, f"{campo} deve ser texto não vazio ou null: {valor!r}")


def validar_oferta(rel, onde, oferta, atualizado_em):
    if not checar_campos(rel, onde, oferta, CAMPOS_OFERTA):
        return
    if not eh_texto(oferta.get("titulo")):
        rel.erro(onde, "titulo deve ser texto não vazio")
    if not isinstance(oferta.get("detalhe"), str):
        rel.erro(onde, "detalhe deve ser texto")
    if not eh_texto(oferta.get("fonte_nome")):
        rel.erro(onde, "fonte_nome deve ser texto não vazio")
    if not eh_url(oferta.get("fonte_url")):
        rel.erro(onde, f"fonte_url deve ser URL http/https: {oferta.get('fonte_url')!r}")
    conferido = eh_data(oferta.get("conferido_em"))
    if conferido is None:
        rel.erro(onde, f"conferido_em deve ser data YYYY-MM-DD: {oferta.get('conferido_em')!r}")
    elif atualizado_em and conferido > atualizado_em:
        rel.aviso(onde, "conferido_em posterior ao atualizado_em do arquivo")


def validar_cupom(rel, onde, cupom, atualizado_em):
    if not checar_campos(rel, onde, cupom, CAMPOS_CUPOM):
        return
    checar_texto_ou_nulo(rel, onde, "codigo", cupom.get("codigo"))
    if not eh_texto(cupom.get("titulo")):
        rel.erro(onde, "titulo deve ser texto não vazio")
    checar_texto_ou_nulo(rel, onde, "desconto", cupom.get("desconto"))
    if not eh_texto(cupom.get("condicoes")):
        rel.erro(onde, "condicoes deve ser texto não vazio (condição desconhecida se escreve, não se omite)")

    status = cupom.get("status")
    if status not in STATUS_CUPOM:
        rel.erro(onde, f"status inválido: {status!r} (esperado um de {sorted(STATUS_CUPOM)})")

    # Fonte é o que separa cupom confiável de boato: confirmado/candidato sem
    # fonte nomeada, link e data de conferência não entram.
    if status in ("confirmado", "candidato"):
        if not eh_texto(cupom.get("fonte_nome")):
            rel.erro(onde, f"cupom {status} exige fonte_nome")
        if not eh_url(cupom.get("fonte_url")):
            rel.erro(onde, f"cupom {status} exige fonte_url http/https")
        if eh_data(cupom.get("conferido_em")) is None:
            rel.erro(onde, f"cupom {status} exige conferido_em em YYYY-MM-DD")
    else:
        if not eh_texto(cupom.get("fonte_nome")):
            rel.erro(onde, "fonte_nome deve ser texto não vazio")
        if not eh_url(cupom.get("fonte_url")):
            rel.erro(onde, f"fonte_url deve ser URL http/https: {cupom.get('fonte_url')!r}")

    conferido = eh_data(cupom.get("conferido_em"))
    if conferido is None and status not in ("confirmado", "candidato"):
        rel.erro(onde, f"conferido_em deve ser data YYYY-MM-DD: {cupom.get('conferido_em')!r}")
    if conferido and atualizado_em and conferido > atualizado_em:
        rel.aviso(onde, "conferido_em posterior ao atualizado_em do arquivo")

    validade_bruta = cupom.get("validade")
    validade = eh_data(validade_bruta) if validade_bruta is not None else None
    if validade_bruta is not None and validade is None:
        rel.erro(onde, f"validade deve ser data YYYY-MM-DD ou null: {validade_bruta!r}")
    if status != "expirado" and validade and conferido and validade < conferido:
        rel.aviso(
            onde,
            f"validade ({validade}) anterior ao conferido_em ({conferido}): "
            "se já venceu, marcar status como expirado",
        )
    if status == "expirado" and validade and conferido and validade >= conferido:
        rel.aviso(onde, "status expirado mas a validade ainda não tinha vencido na conferência")

    checar_url_ou_nulo(rel, onde, "url_destino", cupom.get("url_destino"))


def validar_loja(rel, onde, loja, tipo_esperado, atualizado_em):
    if not checar_campos(rel, onde, loja, CAMPOS_LOJA):
        return

    loja_id = loja.get("id")
    if not isinstance(loja_id, str) or not RE_SLUG.match(loja_id):
        rel.erro(onde, f"id deve ser slug minúsculo com hífens: {loja_id!r}")
    if not eh_texto(loja.get("nome")):
        rel.erro(onde, "nome deve ser texto não vazio")

    tipo = loja.get("tipo")
    if tipo not in TIPOS:
        rel.erro(onde, f"tipo inválido: {tipo!r} (esperado um de {sorted(TIPOS)})")
    elif tipo_esperado and tipo != tipo_esperado:
        rel.erro(onde, f"tipo {tipo!r} não pertence a este arquivo (esperado {tipo_esperado!r})")

    categorias = loja.get("categorias")
    if not isinstance(categorias, list) or not categorias:
        rel.erro(onde, "categorias deve ser lista com pelo menos um item")
    else:
        if any(not eh_texto(c) for c in categorias):
            rel.erro(onde, "toda categoria deve ser texto não vazio")
        if len(categorias) != len(set(categorias)):
            rel.erro(onde, "categorias duplicadas")

    if not eh_url(loja.get("url")):
        rel.erro(onde, f"url deve ser URL http/https: {loja.get('url')!r}")
    checar_url_ou_nulo(rel, onde, "url_cupons", loja.get("url_cupons"))

    instagram = loja.get("instagram")
    if instagram is not None and not (
        (isinstance(instagram, str) and RE_INSTAGRAM.match(instagram)) or eh_url(instagram)
    ):
        rel.erro(onde, f"instagram deve ser @handle, URL do perfil ou null: {instagram!r}")

    if not isinstance(loja.get("descricao"), str):
        rel.erro(onde, "descricao deve ser texto")
    if not isinstance(loja.get("favorito_padrao"), bool):
        rel.erro(onde, "favorito_padrao deve ser true ou false")
    checar_texto_ou_nulo(rel, onde, "observacao", loja.get("observacao"))

    ofertas = loja.get("ofertas")
    if not isinstance(ofertas, list):
        rel.erro(onde, "ofertas deve ser lista")
        ofertas = []
    for i, oferta in enumerate(ofertas):
        validar_oferta(rel, f"{onde} ofertas[{i}]", oferta, atualizado_em)

    cupons = loja.get("cupons")
    if not isinstance(cupons, list):
        rel.erro(onde, "cupons deve ser lista")
        cupons = []
    codigos = {}
    for i, cupom in enumerate(cupons):
        onde_cupom = f"{onde} cupons[{i}]"
        validar_cupom(rel, onde_cupom, cupom, atualizado_em)
        if isinstance(cupom, dict) and eh_texto(cupom.get("codigo")):
            chave = cupom["codigo"].strip().upper()
            if chave in codigos:
                rel.erro(
                    onde_cupom,
                    f"código duplicado na mesma loja: {cupom['codigo']!r} "
                    f"(já está em cupons[{codigos[chave]}])",
                )
            else:
                codigos[chave] = i


def validar_arquivo(rel, caminho, tipo_esperado, ids_vistos, resumo):
    nome = caminho.name
    if not caminho.is_file():
        rel.erro(nome, f"arquivo não encontrado: {caminho}")
        return
    try:
        dados = json.loads(caminho.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError) as exc:
        rel.erro(nome, f"não deu para ler: {exc}")
        return
    except json.JSONDecodeError as exc:
        rel.erro(nome, f"JSON inválido: {exc}")
        return

    if not checar_campos(rel, nome, dados, CAMPOS_RAIZ):
        return
    atualizado_em = eh_data(dados.get("atualizado_em"))
    if atualizado_em is None:
        rel.erro(nome, f"atualizado_em deve ser data YYYY-MM-DD: {dados.get('atualizado_em')!r}")
    if not eh_texto(dados.get("secao")):
        rel.erro(nome, "secao deve ser texto não vazio")

    lojas = dados.get("lojas")
    if not isinstance(lojas, list):
        rel.erro(nome, "lojas deve ser lista")
        return

    nomes_vistos = set()
    for i, loja in enumerate(lojas):
        rotulo = loja.get("id") if isinstance(loja, dict) and loja.get("id") else f"lojas[{i}]"
        onde = f"{nome} [{rotulo}]"
        validar_loja(rel, onde, loja, tipo_esperado, atualizado_em)
        if not isinstance(loja, dict):
            continue
        loja_id = loja.get("id")
        if isinstance(loja_id, str):
            if loja_id in ids_vistos:
                rel.erro(onde, f"id duplicado: já usado em {ids_vistos[loja_id]}")
            else:
                ids_vistos[loja_id] = nome
        nome_loja = loja.get("nome")
        if eh_texto(nome_loja):
            chave = nome_loja.strip().lower()
            if chave in nomes_vistos:
                rel.aviso(onde, f"nome de loja repetido neste arquivo: {nome_loja!r}")
            nomes_vistos.add(chave)

        resumo["lojas"] += 1
        resumo["lojas_por_tipo"][loja.get("tipo")] += 1
        if loja.get("favorito_padrao") is True:
            resumo["favoritos_padrao"] += 1
        if isinstance(loja.get("ofertas"), list):
            resumo["ofertas"] += len(loja["ofertas"])
        if isinstance(loja.get("cupons"), list):
            for cupom in loja["cupons"]:
                if isinstance(cupom, dict):
                    resumo["cupons_por_status"][cupom.get("status")] += 1

    resumo["por_arquivo"].append((nome, len(lojas)))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Valida os dados do Radar de Compras.")
    parser.add_argument("--data-dir", type=pathlib.Path, default=RAIZ / "data",
                        help="pasta com os três JSONs (padrão: data/ do repositório)")
    parser.add_argument("arquivos", nargs="*", type=pathlib.Path,
                        help="arquivos avulsos para validar no lugar dos três padrão")
    args = parser.parse_args(argv)

    if args.arquivos:
        alvos = [(caminho, ARQUIVOS.get(caminho.name)) for caminho in args.arquivos]
    else:
        alvos = [(args.data_dir / nome, tipo) for nome, tipo in ARQUIVOS.items()]

    rel = Relatorio()
    resumo = {
        "lojas": 0,
        "lojas_por_tipo": collections.Counter(),
        "favoritos_padrao": 0,
        "ofertas": 0,
        "cupons_por_status": collections.Counter(),
        "por_arquivo": [],
    }
    ids_vistos = {}
    for caminho, tipo_esperado in alvos:
        validar_arquivo(rel, caminho, tipo_esperado, ids_vistos, resumo)

    print("Resumo")
    for nome, qtd in resumo["por_arquivo"]:
        print(f"  {nome}: {qtd} loja(s)")
    tipos_vistos = sorted(TIPOS | {t for t in resumo["lojas_por_tipo"] if t not in TIPOS},
                          key=lambda t: str(t))
    por_tipo = ", ".join(
        f"{tipo}={resumo['lojas_por_tipo'].get(tipo, 0)}" for tipo in tipos_vistos
    )
    print(f"  Lojas: {resumo['lojas']} ({por_tipo}); favoritos padrão: {resumo['favoritos_padrao']}")
    print(f"  Ofertas: {resumo['ofertas']}")
    cupons = resumo["cupons_por_status"]
    total_cupons = sum(cupons.values())
    status_vistos = sorted(STATUS_CUPOM | {s for s in cupons if s not in STATUS_CUPOM},
                           key=lambda s: str(s))
    por_status = ", ".join(f"{s}={cupons.get(s, 0)}" for s in status_vistos)
    print(f"  Cupons: {total_cupons} ({por_status})")

    if rel.avisos:
        print(f"\nAvisos ({len(rel.avisos)}) — não reprovam, mas vale olhar:")
        for aviso in rel.avisos:
            print(f"  ! {aviso}")
    if rel.erros:
        print(f"\nERROS ({len(rel.erros)}):")
        for erro in rel.erros:
            print(f"  - {erro}")
        return 1
    print("\nTudo válido.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
