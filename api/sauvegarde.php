<?php
// Sauvegarde quotidienne de toutes les données du Comptoir sur PlanetHoster (Jérôme, 27/11/2026).
// Un zip daté par jour, rangé HORS du site public (dossier sauvegardes-comptoir/ à côté de public_html), les 30 derniers gardés.
// Il contient : api/donnees/ (journaux de la caisse = ventes, mouvements, stock, articles ; envois de l'app d'encodage avec
// leurs photos ; comptes et réservations ; références), le stock publié pour le site (stock.json, outils.json, inspiration.json)
// et les photos du site (photos/). Le cache des photos la-pile.be (donnees/vignettes) n'est pas repris : il se refait seul.
//
// Lancé chaque nuit par une tâche cron N0C :  php /home/<compte>/public_html/api/sauvegarde.php
// ou à la main depuis la caisse (Réglages › Sauvegarde sur le serveur), via l'API (action c_sauvegarde).
declare(strict_types=1);

const GARDER = 30;

function dossier_sauvegardes(): string {
  $d = dirname(__DIR__, 2) . '/sauvegardes-comptoir';           // à côté de public_html : jamais servi par le site
  if (is_dir($d) || @mkdir($d, 0750, true)) return $d;
  $d = __DIR__ . '/donnees/sauvegardes';                         // repli : dans donnees/, protégé par son .htaccess
  if (!is_dir($d)) @mkdir($d, 0750, true);
  return $d;
}

function liste_sauvegardes(): array {
  $L = glob(dossier_sauvegardes() . '/comptoir-*.zip') ?: [];
  rsort($L);
  return array_map(fn($f) => ['nom' => basename($f), 'octets' => filesize($f), 'date' => date('c', filemtime($f))], $L);
}

function ajouter_dossier(ZipArchive $z, string $src, string $dest, array $sauf = []): int {
  if (!is_dir($src)) return 0;
  $n = 0;
  $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($src, FilesystemIterator::SKIP_DOTS));
  foreach ($it as $f) {
    $rel = substr($f->getPathname(), strlen($src) + 1);
    foreach ($sauf as $s) if (str_starts_with($rel, $s)) continue 2;
    if ($f->isFile()) { $z->addFile($f->getPathname(), $dest . '/' . str_replace('\\', '/', $rel)); $n++; }
  }
  return $n;
}

function sauvegarder(array $CFG): array {
  if (!class_exists('ZipArchive')) throw new RuntimeException('ZipArchive manque sur ce serveur.');
  $dos = dossier_sauvegardes();
  $nom = 'comptoir-' . date('Y-m-d') . '.zip';
  $tmp = "$dos/.en-cours-" . getmypid() . '.zip';
  $z = new ZipArchive();
  if ($z->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) throw new RuntimeException("Impossible d'écrire dans $dos.");
  $n = ajouter_dossier($z, __DIR__ . '/donnees', 'api/donnees', ['vignettes', 'sauvegardes']);
  $site = realpath(__DIR__ . '/' . ($CFG['dossier_site'] ?? '..')) ?: dirname(__DIR__);
  foreach (['stock.json', 'outils.json', 'inspiration.json'] as $f) if (is_file("$site/$f")) { $z->addFile("$site/$f", "site/$f"); $n++; }
  $n += ajouter_dossier($z, "$site/photos", 'site/photos');
  // Base MySQL (si le site en utilise une ; sinon tout est déjà dans donnees/comptoir.sqlite).
  if (!empty($CFG['dsn']) && str_starts_with((string)$CFG['dsn'], 'mysql')) {
    $db = new PDO($CFG['dsn'], $CFG['db_user'] ?? null, $CFG['db_pass'] ?? null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    foreach ($db->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $t) {
      $z->addFromString("base/$t.json", json_encode($db->query("SELECT * FROM `$t`")->fetchAll(), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT)); $n++;
    }
  }
  $z->setArchiveComment('Comptoir des Matériaux, sauvegarde du ' . date('d/m/Y H:i'));
  if (!$z->close()) throw new RuntimeException('Le zip n\'a pas pu être fermé.');
  rename($tmp, "$dos/$nom");                                     // même jour : la sauvegarde du jour est remplacée par la plus récente
  $L = glob("$dos/comptoir-*.zip") ?: [];
  rsort($L);
  foreach (array_slice($L, GARDER) as $vieux) @unlink($vieux);
  $r = ['ok' => true, 'nom' => $nom, 'fichiers' => $n, 'octets' => filesize("$dos/$nom"), 'quand' => date('c'), 'dossier' => $dos];
  @file_put_contents(__DIR__ . '/donnees/derniere-sauvegarde.json', json_encode($r, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
  return $r;
}

// Lancé directement (tâche cron) : on fait la sauvegarde et on écrit une ligne de compte rendu.
if (PHP_SAPI === 'cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
  $CFG = (is_file(__DIR__ . '/config.php') ? require __DIR__ . '/config.php' : []) + require __DIR__ . '/config.exemple.php';
  try { $r = sauvegarder($CFG); echo date('c') . " sauvegarde {$r['nom']} : {$r['fichiers']} fichiers, " . round($r['octets'] / 1048576, 1) . " Mo\n"; }
  catch (Throwable $e) {
    @file_put_contents(__DIR__ . '/donnees/derniere-sauvegarde.json', json_encode(['ok' => false, 'erreur' => $e->getMessage(), 'quand' => date('c')], JSON_UNESCAPED_UNICODE));
    fwrite(STDERR, 'Sauvegarde ratée : ' . $e->getMessage() . "\n"); exit(1);
  }
}
