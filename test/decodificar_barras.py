#!/usr/bin/env python3
"""Lee un Code 128 de una imagen (una línea horizontal por el medio de las barras) sin usar el código de la app:
mide los anchos, los pasa a módulos y los decodifica con la tabla de reportlab. Sirve para comprobar
que lo que sale impreso (PDF → imagen) se puede leer."""
import sys
import numpy as np
from PIL import Image
from reportlab.graphics.barcode.code128 import _patterns

W = {'A': 1, 'B': 2, 'C': 3, 'D': 4, 'a': 1, 'b': 2, 'c': 3, 'd': 4}
PAT = {''.join(str(W[c]) for c in _patterns[i]): i for i in range(107)}


def corridas(fila):
    """Anchos alternados (barra, espacio, ...) de una fila binaria, desde la primera barra hasta la última."""
    negro = fila < 128
    idx = np.flatnonzero(negro)
    if not len(idx):
        return []
    tramo = negro[idx[0]:idx[-1] + 1]
    cambios = np.flatnonzero(np.diff(tramo.astype(np.int8))) + 1
    bordes = np.concatenate(([0], cambios, [len(tramo)]))
    return list(np.diff(bordes))


# Para cada símbolo: las cuatro sumas barra+espacio consecutivas, en módulos (de 2 a 7).
T = {}
for _i in range(107):
    _w = [W[c] for c in _patterns[_i]][:6]
    T[tuple(_w[k] + _w[k + 1] for k in range(4))] = _i


def simbolo(grupo, por_bordes):
    x = sum(grupo) / 11
    if por_bordes:
        t = tuple(max(2, min(7, round((grupo[k] + grupo[k + 1]) / x))) for k in range(4))
        if t not in T:
            raise ValueError(f'símbolo ilegible: {grupo} → {t}')
        return T[t]
    mods = ''.join(str(max(1, min(4, round(g / x)))) for g in grupo)
    if mods not in PAT:
        raise ValueError(f'símbolo ilegible: {grupo} → {mods}')
    return PAT[mods]


def decodificar_anchos(px, por_bordes=True):
    """px: anchos en píxeles. Prueba cada símbolo con su propio módulo (11 módulos por símbolo, 13 el cierre)."""
    if len(px) < 6 + 6 + 7 or (len(px) - 7) % 6:
        raise ValueError(f'cantidad de barras y espacios rara: {len(px)}')
    sims = [simbolo(list(px[i:i + 6]), por_bordes) for i in range(0, len(px) - 7, 6)]
    cierre = list(px[-7:])
    x = sum(cierre) / 13
    if por_bordes:
        ok = tuple(round((cierre[k] + cierre[k + 1]) / x) for k in range(4)) == (5, 6, 4, 2)
    else:
        ok = ''.join(str(max(1, min(4, round(g / x)))) for g in cierre) == '2331112'
    if not ok:
        raise ValueError('sin símbolo de cierre')
    inicio, datos, control = sims[0], sims[1:-1], sims[-1]
    if inicio not in (104, 105):
        raise ValueError(f'inicio raro {inicio}')
    if (inicio + sum(v * (k + 1) for k, v in enumerate(datos))) % 103 != control:
        raise ValueError('el dígito de control no coincide')
    juego, txt = ('B' if inicio == 104 else 'C'), ''
    for v in datos:
        if juego == 'B':
            if v == 99: juego = 'C'; continue
            txt += chr(v + 32)
        else:
            if v == 100: juego = 'B'; continue
            txt += '%02d' % v
    return txt


def leer_imagen(ruta, caja=None):
    img = Image.open(ruta).convert('L')
    if caja:
        img = img.crop(caja)
    a = np.asarray(img)
    errores = []
    # varias líneas: la primera que se lea bien
    for y in np.linspace(a.shape[0] * 0.3, a.shape[0] * 0.7, 9).astype(int):
        try:
            return decodificar_anchos(corridas(a[y]))
        except ValueError as e:
            errores.append(str(e))
    raise ValueError('; '.join(errores[:3]))


if __name__ == '__main__':
    print(leer_imagen(sys.argv[1]))
