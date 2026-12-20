#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Mierdisco Experience - actualizar_letterboxd.py

Hace tres cosas, solo con la libreria estandar de Python (no hay que instalar nada):

  1. Rellena el campo "letterboxd" (URL de la peli) en peliculas.json cuando esta vacio.
  2. Hace lo mismo con las peliculas que anades desde el panel de admin
     (estan en Firebase, en /peliculas_extra).
  3. Lee la nota media de cada peli en Letterboxd y la guarda en notas.json,
     que es lo que lee la web para pintar las estrellas.

Uso en local:    python tools/actualizar_letterboxd.py
Opciones utiles: --max 100   (maximo de peticiones a Letterboxd en esta pasada)
                 --dias 3    (refrescar notas con mas de 3 dias)

En GitHub se ejecuta solo con .github/workflows/letterboxd.yml
"""

import argparse
import html as html_lib
import json
import os
import random
import re
import struct
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import date, datetime
from pathlib import Path

PUBLICA = "https://letterboxd.com"
# Para pruebas se puede apuntar a otro servidor con LETTERBOXD_BASE
BASE = os.environ.get("LETTERBOXD_BASE", PUBLICA).rstrip("/")
FIREBASE_URL = os.environ.get(
    "FIREBASE_URL", "https://mierdisco-default-rtdb.europe-west1.firebasedatabase.app"
).rstrip("/")

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)

CAMPOS = [
    "titulo_es", "titulo_original", "año", "decada", "director", "duracion",
    "pais", "generos", "subgeneros", "sinopsis", "vista", "caratula", "letterboxd",
]


class Bloqueado(Exception):
    """Letterboxd esta rechazando las peticiones (403 / 429)."""


class LimiteAlcanzado(Exception):
    """Se ha llegado al maximo de peticiones de esta pasada."""


def id_pelicula(p):
    """Mismo id que calcula la web (computeMovieId en script.js)."""
    crudo = f"{p.get('titulo_es')}||{p.get('año')}||{p.get('director') or ''}"
    datos = crudo.encode("utf-16-le")
    h = 5381
    for (unidad,) in struct.iter_unpack("<H", datos):
        h = (h * 33 + unidad) & 0xFFFFFFFF
    cifras = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while True:
        h, r = divmod(h, 36)
        out = cifras[r] + out
        if h == 0:
            break
    return "p" + out


# --------------------------------------------------------------------------
# Utilidades de URL
# --------------------------------------------------------------------------

def slug_de_url(url):
    m = re.search(r"/film/([a-z0-9][a-z0-9\-_]*)", str(url or "").lower())
    return m.group(1) if m else None


def url_publica(slug):
    return f"{PUBLICA}/film/{slug}/"


def url_descarga(slug):
    return f"{BASE}/film/{slug}/"


def slugify(texto):
    t = unicodedata.normalize("NFKD", texto or "")
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = t.lower().replace("'", "").replace("\u2019", "")
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


# --------------------------------------------------------------------------
# Peticiones
# --------------------------------------------------------------------------

class Cliente:
    def __init__(self, pausa, limite):
        self.pausa = pausa
        self.limite = limite
        self.peticiones = 0
        self.bloqueos = 0
        self._ultimo = 0.0

    def get(self, url):
        """Devuelve (html, url_final) o (None, None) si no existe."""
        if self.peticiones >= self.limite:
            raise LimiteAlcanzado()
        espera = self.pausa - (time.time() - self._ultimo)
        if espera > 0:
            time.sleep(espera + random.random() * 0.4)
        self.peticiones += 1

        req = urllib.request.Request(url, headers={
            "User-Agent": UA,
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "en-US,en;q=0.9",
        })
        for intento in range(3):
            try:
                with urllib.request.urlopen(req, timeout=25) as r:
                    cuerpo = r.read().decode("utf-8", "replace")
                    final = r.geturl()
                self._ultimo = time.time()
                self.bloqueos = 0
                return cuerpo, final
            except urllib.error.HTTPError as e:
                self._ultimo = time.time()
                if e.code == 404:
                    self.bloqueos = 0
                    return None, None
                if e.code in (403, 429, 503):
                    self.bloqueos += 1
                    if self.bloqueos >= 3:
                        raise Bloqueado(f"HTTP {e.code}")
                    time.sleep(5 * (intento + 1))
                    continue
                return None, None
            except (urllib.error.URLError, TimeoutError, OSError):
                time.sleep(2)
        return None, None


# --------------------------------------------------------------------------
# Lectura de una pagina de pelicula
# --------------------------------------------------------------------------

def meta(html, nombre):
    n = re.escape(nombre)
    for patron in (
        rf'<meta[^>]+(?:name|property)="{n}"[^>]*?content="([^"]*)"',
        rf'<meta[^>]+content="([^"]*)"[^>]*?(?:name|property)="{n}"',
    ):
        m = re.search(patron, html, re.I)
        if m:
            return html_lib.unescape(m.group(1))
    return None


def leer_pagina(html):
    """Devuelve {'anio': int|None, 'nota': float|None, 'votos': int|None}."""
    titulo = meta(html, "og:title") or ""
    m = re.search(r"\((\d{4})\)\s*$", titulo.strip())
    anio = int(m.group(1)) if m else None

    nota = None
    d2 = meta(html, "twitter:data2") or ""
    m = re.match(r"\s*([0-9]+(?:\.[0-9]+)?)\s+out of 5", d2)
    if m:
        nota = float(m.group(1))
    else:
        m = re.search(r'"ratingValue"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)', html)
        if m:
            nota = float(m.group(1))
    if nota is not None and not (0 < nota <= 5):
        nota = None

    votos = None
    m = re.search(r'"ratingCount"\s*:\s*"?(\d+)', html)
    if m:
        votos = int(m.group(1))

    return {"anio": anio, "nota": nota, "votos": votos}


# --------------------------------------------------------------------------
# Resolver la URL de una pelicula
# --------------------------------------------------------------------------

def candidatos(p):
    """Slugs que probaremos, del mas al menos probable."""
    lista = []

    def add(s):
        if s and s not in lista:
            lista.append(s)

    anio = p.get("año")
    m = re.search(r"film-poster/(?:\d/)+\d+-(.+?)-0-2000-0-3000-crop", p.get("caratula") or "")
    if m:
        s = m.group(1).strip("-")
        add(s)
        add(re.sub(r"-s(?=-|$)", "s", s))           # all-the-president-s-men -> all-the-presidents-men
        add(re.sub(r"(-\d{4})-\d+$", r"\1", s))      # the-stranger-2025-1 -> the-stranger-2025
        add(re.sub(r"-\d{4}(-\d+)?$", "", s))        # sin el año
    for titulo in (p.get("titulo_original"), p.get("titulo_es")):
        sl = slugify(titulo)
        add(sl)
        if sl and anio:
            add(f"{sl}-{anio}")
    return lista[:7]


def anio_compatible(anio_pagina, anio_peli):
    if not anio_pagina or not anio_peli:
        return False
    return abs(int(anio_pagina) - int(anio_peli)) <= 1


def comprobar(cliente, slug, anio, estricto=False):
    """Descarga /film/<slug>/ y comprueba el año. Devuelve (slug_final, datos) o None.

    Con estricto=True el año tiene que coincidir exactamente (se usa con los
    resultados del buscador, donde hay mas ruido). Si no, se admite +-1 año
    porque Letterboxd y las bases de datos a veces difieren (estreno vs festival).
    """
    html, final = cliente.get(url_descarga(slug))
    if not html:
        return None
    datos = leer_pagina(html)
    if estricto:
        if not datos["anio"] or not anio or int(datos["anio"]) != int(anio):
            return None
    elif not anio_compatible(datos["anio"], anio):
        return None
    slug_final = slug_de_url(final) or slug
    return slug_final, datos


def buscar_en_letterboxd(cliente, consulta):
    """Ultimo recurso: busca en Letterboxd y devuelve los slugs de los resultados."""
    from urllib.parse import quote
    html, _ = cliente.get(f"{BASE}/search/films/{quote(consulta)}/")
    if not html:
        return []
    slugs = []
    for s in re.findall(r'data-film-slug="([a-z0-9\-_]+)"', html) + re.findall(r'href="/film/([a-z0-9\-_]+)/"', html):
        if s not in slugs:
            slugs.append(s)
    return slugs[:4]


def resolver(cliente, p):
    """Devuelve (url_publica, datos_de_pagina) o None."""
    anio = p.get("año")
    for slug in candidatos(p):
        r = comprobar(cliente, slug, anio)
        if r:
            return url_publica(r[0]), r[1]
    for consulta in (f"{p.get('titulo_original') or ''} {anio}".strip(), p.get("titulo_original") or ""):
        if not consulta:
            continue
        for slug in buscar_en_letterboxd(cliente, consulta):
            r = comprobar(cliente, slug, anio, estricto=True)
            if r:
                return url_publica(r[0]), r[1]
    return None


# --------------------------------------------------------------------------
# Ficheros
# --------------------------------------------------------------------------

def serializar_peliculas(peliculas):
    """Mismo estilo que el JSON original: un campo por linea, listas en una linea."""
    bloques = []
    for p in peliculas:
        claves = [k for k in CAMPOS if k in p] + [k for k in p if k not in CAMPOS]
        lineas = [
            f"    {json.dumps(k, ensure_ascii=False)}: {json.dumps(p[k], ensure_ascii=False)}"
            for k in claves
        ]
        bloques.append("  {\n" + ",\n".join(lineas) + "\n  }")
    return "[\n" + ",\n".join(bloques) + "\n]\n"


def serializar_notas(notas):
    lineas = [
        f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}"
        for k, v in sorted(notas.items())
    ]
    return "{\n" + ",\n".join(lineas) + "\n}\n" if lineas else "{}\n"


def leer_json(ruta, defecto):
    try:
        return json.loads(ruta.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return defecto


def escribir_si_cambia(ruta, texto):
    try:
        if ruta.read_text(encoding="utf-8") == texto:
            return False
    except FileNotFoundError:
        pass
    tmp = ruta.with_suffix(ruta.suffix + ".tmp")
    tmp.write_text(texto, encoding="utf-8")
    tmp.replace(ruta)
    return True


def firebase(metodo, ruta, cuerpo=None):
    data = json.dumps(cuerpo).encode("utf-8") if cuerpo is not None else None
    req = urllib.request.Request(
        f"{FIREBASE_URL}/{ruta}.json", data=data, method=metodo,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8") or "null")


def aviso(texto):
    # En GitHub Actions esto sale destacado en el resumen de la ejecucion
    if os.environ.get("GITHUB_ACTIONS"):
        print(f"::warning::{texto}")
    else:
        print(f"AVISO: {texto}")


# --------------------------------------------------------------------------
# Principal
# --------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raiz", default=str(Path(__file__).resolve().parent.parent),
                    help="carpeta donde estan peliculas.json y notas.json")
    ap.add_argument("--max", type=int, default=450, help="maximo de peticiones a Letterboxd")
    ap.add_argument("--pausa", type=float, default=1.2, help="segundos entre peticiones")
    ap.add_argument("--dias", type=int, default=7, help="refrescar notas con mas de N dias")
    ap.add_argument("--reintento-dias", type=int, default=30,
                    help="reintentar pelis sin resolver pasados N dias")
    ap.add_argument("--sin-firebase", action="store_true", help="no tocar las pelis del panel de admin")
    args = ap.parse_args()

    raiz = Path(args.raiz)
    ruta_pelis = raiz / "peliculas.json"
    ruta_notas = raiz / "notas.json"
    ruta_pend = raiz / "tools" / "pendientes.json"

    hoy = date.today()
    pelis = json.loads(ruta_pelis.read_text(encoding="utf-8"))
    notas = leer_json(ruta_notas, {})
    pendientes = leer_json(ruta_pend, {})
    cliente = Cliente(args.pausa, args.max)

    extras = {}
    firebase_ok = False
    if not args.sin_firebase:
        try:
            extras = firebase("GET", "peliculas_extra") or {}
            firebase_ok = True
        except Exception as e:  # noqa: BLE001
            aviso(f"No pude leer las peliculas del panel de admin en Firebase ({e}).")

    # Enlaces puestos desde la web (modo admin): /enlaces_letterboxd/<id> = url
    enlaces = {}
    if firebase_ok:
        try:
            enlaces = {k: v for k, v in (firebase("GET", "enlaces_letterboxd") or {}).items() if slug_de_url(v)}
        except Exception as e:  # noqa: BLE001
            aviso(f"No pude leer los enlaces puestos desde la web ({e}).")

    def edad_dias(texto):
        try:
            return (hoy - datetime.strptime(texto, "%Y-%m-%d").date()).days
        except (TypeError, ValueError):
            return 10**6

    def clave(p):
        return f"{p.get('titulo_original')}|{p.get('año')}"

    resueltas = 0
    sin_resolver = []
    notas_nuevas = 0
    bloqueado = False

    def guardar():
        escribir_si_cambia(ruta_pelis, serializar_peliculas(pelis))
        escribir_si_cambia(ruta_notas, serializar_notas(notas))
        ruta_pend.parent.mkdir(exist_ok=True)
        escribir_si_cambia(ruta_pend, json.dumps(dict(sorted(pendientes.items())), ensure_ascii=False, indent=1) + "\n")

    try:
        # ---- 0) Pasar a peliculas.json los enlaces puestos desde la web ----
        for p in pelis:
            url = enlaces.get(id_pelicula(p))
            if url and not slug_de_url(p.get("letterboxd")):
                p["letterboxd"] = url_publica(slug_de_url(url))
                print(f"  enlace desde la web: {p.get('titulo_es')} -> {p['letterboxd']}")

        # ---- 1) y 2) URLs que faltan --------------------------------------
        por_resolver = [("json", p, None) for p in pelis
                        if not slug_de_url(p.get("letterboxd")) and id_pelicula(p) not in enlaces]
        por_resolver += [("fb", p, k) for k, p in extras.items()
                         if isinstance(p, dict) and not slug_de_url(p.get("letterboxd")) and id_pelicula(p) not in enlaces]

        for origen, p, kfb in por_resolver:
            if edad_dias(pendientes.get(clave(p))) < args.reintento_dias:
                continue
            r = resolver(cliente, p)
            if not r:
                pendientes[clave(p)] = hoy.isoformat()
                sin_resolver.append(f"{p.get('titulo_es')} ({p.get('año')})")
                continue
            url, datos = r
            pendientes.pop(clave(p), None)
            p["letterboxd"] = url
            resueltas += 1
            print(f"  enlace: {p.get('titulo_es')} -> {url}")
            if datos["nota"] is not None:
                notas[url] = {"nota": datos["nota"], "votos": datos["votos"], "fecha": hoy.isoformat()}
                notas_nuevas += 1
            if origen == "fb":
                try:
                    firebase("PATCH", f"peliculas_extra/{kfb}", {"letterboxd": url})
                except Exception as e:  # noqa: BLE001
                    aviso(f"No pude guardar el enlace de '{p.get('titulo_es')}' en Firebase ({e}).")
            if resueltas % 15 == 0:
                guardar()

        # ---- 3) Notas ------------------------------------------------------
        todas = [p for p in pelis] + [p for p in extras.values() if isinstance(p, dict)]
        urls = []
        for origen_url in [p.get("letterboxd") for p in todas] + list(enlaces.values()):
            s = slug_de_url(origen_url)
            if s and url_publica(s) not in urls:
                urls.append(url_publica(s))

        def prioridad(u):
            # primero las que no tienen nota, luego las mas antiguas
            n = notas.get(u)
            return (0, 0) if not n else (1, -edad_dias(n.get("fecha")))

        for u in sorted(urls, key=prioridad):
            n = notas.get(u)
            if n and edad_dias(n.get("fecha")) < args.dias:
                continue
            html, _ = cliente.get(url_descarga(slug_de_url(u)))
            if not html:
                continue
            datos = leer_pagina(html)
            if datos["nota"] is None and n and n.get("nota") is not None:
                continue  # no machacar una nota buena con un hueco
            notas[u] = {"nota": datos["nota"], "votos": datos["votos"], "fecha": hoy.isoformat()}
            notas_nuevas += 1

        # Limpiar notas de enlaces que ya no usa ninguna peli
        if firebase_ok or args.sin_firebase:
            for u in [u for u in notas if u not in urls]:
                del notas[u]

    except Bloqueado as e:
        bloqueado = True
        aviso(f"Letterboxd esta bloqueando las peticiones ({e}). Guardo lo que lleve y paro. "
              "Prueba a ejecutar el script desde tu ordenador.")
    except LimiteAlcanzado:
        print(f"Limite de {args.max} peticiones alcanzado: sigo en la proxima pasada.")
    finally:
        guardar()

    print(f"\nPeticiones: {cliente.peticiones} | enlaces nuevos: {resueltas} | notas actualizadas: {notas_nuevas}")
    if sin_resolver:
        aviso(f"{len(sin_resolver)} pelis sin enlace automatico (pegalos a mano en el campo 'letterboxd'):")
        for t in sin_resolver:
            print(f"   - {t}")
    return 0  # no marcamos error aunque Letterboxd bloquee: el progreso ya esta guardado


if __name__ == "__main__":
    sys.exit(main())
