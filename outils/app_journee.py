# Fabrique encodage/journee/ (app de la journée d'encodage) à partir de l'app du quotidien : même code (index.html),
# avec <base href="../"> pour reprendre les fichiers de /encodage/, son propre manifeste et un titre à part.
# L'app reconnaît « /journee/ » dans son adresse (const JOURNEE) et garde ses fiches dans sa propre base.
import os, sys
racine = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..')
s = open(os.path.join(racine, 'index.html'), encoding='utf-8').read()
s = s.replace('<head>\n', '<head>\n<base href="../">\n', 1)
s = s.replace('<title>Encodage Comptoir</title>', "<title>Journée d'encodage</title>", 1)
s = s.replace('<link rel="manifest" href="manifest.webmanifest"', '<link rel="manifest" href="journee/manifest.webmanifest"', 1)
assert '<base href="../">' in s and 'journee/manifest.webmanifest' in s
os.makedirs(os.path.join(racine, 'journee'), exist_ok=True)
open(os.path.join(racine, 'journee', 'index.html'), 'w', encoding='utf-8').write(s)
open(os.path.join(racine, 'journee', 'manifest.webmanifest'), 'w', encoding='utf-8').write('''{"name":"Journée d'encodage – Comptoir des Matériaux","short_name":"Journée","start_url":"./","scope":"../","display":"standalone",
"background_color":"#f3f2ee","theme_color":"#ffd800","icons":[{"src":"../icon-192.png","sizes":"192x192","type":"image/png"},{"src":"../icon-512.png","sizes":"512x512","type":"image/png"}]}
''')
print('journee/ ok')
