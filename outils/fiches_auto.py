# Référence pour compléter seule une nouvelle fiche dans la caisse (caisse/auto.js) :
# pour chaque article du catalogue harmonisé, sa famille, ses mots, sa surface, le prix du neuf estimé, l'accroche et les idées ;
# le prix de vente actuel (prix proposé), le rapport prix de réemploi / prix du neuf par famille (R) ;
# plus les facteurs CO₂ (ÖKOBAUDAT) utilisés par outils/site_co2.py.
# Usage : python3 outils/fiches_auto.py /mnt/project-files/comptoir/catalogue/catalogue.json
import json, os, re, sys, unicodedata
from site_co2 import F

racine = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cat = json.load(open(sys.argv[1]))
# Référence Impulsion d'origine (la caisse garde celle-là ; 170 ont changé dans le catalogue harmonisé)
IMP = {}
xl = os.path.join(os.path.dirname(sys.argv[1]), 'catalogue-harmonise.xlsx')
if os.path.exists(xl):
    import openpyxl
    rows = list(openpyxl.load_workbook(xl, read_only=True)['Catalogue'].iter_rows(values_only=True))
    H = rows[0]; i, j = H.index('Référence'), H.index('Réf. Impulsion actuelle')
    IMP = {r[i]: str(r[j]).replace(' ', '').upper() for r in rows[1:] if r[i] and r[j]}
VIDES = set('avec pour dans sans plus vendu vendue lot les des une sur par cm de du la le et en'.split())

def sans(s):
    return unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower()

def n(x):
    try: return float(str(x).replace(',', '.'))
    except ValueError: return 0.0

A = []
for a in cat:
    pre = (re.match(r'^[A-Z]+', a['ref'] or '') or [None])[0]
    if not pre: continue
    d = sorted([n(a['L']), n(a['l']), n(a['h'])], reverse=True)
    x = {'c': pre, 'f': a['famille'], 'w': sorted({w for w in re.split(r'[^a-z0-9]+', sans(a['titre'] + ' ' + ' '.join(a.get('mots_cles') or []))) if len(w) >= 3 and not w.isdigit() and w not in VIDES}),
         'u': a['unite'], 'm': a['matiere']}
    t = [w for w in re.split(r'[^a-z0-9]+', sans(a['titre'])) if len(w) >= 3 and not w.isdigit() and w not in VIDES]
    if t: x['t'] = t[0]
    if d[0] and d[1]: x['s'] = round(d[0] * d[1] / 1e4, 3)
    ne = a.get('neuf') or {}
    if ne.get('neuf_max'): x['mn'], x['mx'] = ne['neuf_min'], ne['neuf_max']
    if a.get('accroche'): x['ac'] = a['accroche']
    if a.get('idees'): x['i'] = a['idees'][:3]
    p = n(a.get('prix'))
    if p > 0: x['p'] = p          # prix de vente actuel : base du prix proposé pour une nouvelle fiche
    x['r'], x['n'] = a['ref'], a['titre']
    if IMP.get(a['ref']) and IMP[a['ref']] != a['ref']: x['ri'] = IMP[a['ref']]
    A.append(x)
# Rapport prix de réemploi / prix du neuf (milieu de la fourchette), par famille : médiane des articles qui ont les deux.
R, G = {}, {}
for x in A:
    if x.get('p') and x.get('mx'): G.setdefault(x['f'], []).append(x['p'] / ((x['mn'] + x['mx']) / 2))
tous = sorted(v for L in G.values() for v in L)
for f, L in G.items():
    L.sort(); m = L[len(L) // 2]
    R[f] = round(m if len(L) >= 5 else (m * len(L) + tous[len(tous) // 2] * 5) / (len(L) + 5), 3)
R['*'] = round(tous[len(tous) // 2], 3)
json.dump({'F': {k: [round(v[0], 3), v[1], v[2]] for k, v in F.items()}, 'R': R, 'A': A}, open(os.path.join(racine, 'caisse', 'reference.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(A), 'articles de référence,', os.path.getsize(os.path.join(racine, 'caisse', 'reference.json')) // 1024, 'Ko')
