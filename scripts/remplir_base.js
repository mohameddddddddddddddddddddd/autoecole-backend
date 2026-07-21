// ============================================================
//  remplir_base.js
//  Lit l'arborescence uploads/series/ et remplit la base MySQL.
//
//  Arborescence attendue :
//    uploads/series/[CATEGORIE]/[TYPE]/Serie N/Ecran/*.jpg
//
//  Pour chaque :
//    - catégorie  -> retrouve son id dans la table `categories`
//    - type       -> INSERT dans `types_serie`
//    - série      -> INSERT dans `series` (nb de .jpg dans Ecran/)
//    - question   -> INSERT dans `questions` (1 ligne par question)
//
//  Le script est IDEMPOTENT : on peut le relancer sans créer de
//  doublons (les séries déjà présentes sont ignorées).
//
//  Lancement : node scripts/remplir_base.js
// ============================================================

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

// Charger le .env du dossier backend (on est dans backend/scripts)
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

// ------------------------------------------------------------
//  Chemins & configuration
// ------------------------------------------------------------

// Dossier racine des séries, résolu relativement à ce script.
// scripts -> backend -> racine projet -> uploads/series
const RACINE_SERIES = path.join(__dirname, '..', '..', 'uploads', 'series');

// Correspondance NOM DE DOSSIER (disque) -> CODE catégorie (en base).
// Sur le disque certaines catégories ont un espace (« B E ») alors que
// le code en base n'en a pas (« BE »).
const DOSSIER_VERS_CODE = {
  A: 'A',
  AA: 'AA',
  B: 'B',
  'B E': 'BE',
  C: 'C',
  'C E': 'CE',
  D: 'D',
  'D E': 'DE',
  G: 'G'
};

// ------------------------------------------------------------
//  Petites fonctions utilitaires (lecture disque)
// ------------------------------------------------------------

// Liste les SOUS-DOSSIERS d'un chemin (retourne [] si absent/erreur)
function listerDossiers(chemin) {
  try {
    return fs
      .readdirSync(chemin, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

// Compte les fichiers .jpg d'un dossier (0 si le dossier n'existe pas)
function compterJpg(dossier) {
  try {
    return fs
      .readdirSync(dossier)
      .filter((f) => f.toLowerCase().endsWith('.jpg')).length;
  } catch {
    return 0; // gestion d'erreur : dossier Ecran/ absent -> 0 question
  }
}

// Extrait le numéro d'une série depuis son nom (« Serie 1 » -> 1)
function extraireNumero(nomDossier) {
  const m = nomDossier.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

// ------------------------------------------------------------
//  Accès base : insertion idempotente (pas de doublon)
// ------------------------------------------------------------

/**
 * Récupère l'id d'un type de série, en l'insérant s'il n'existe pas.
 * @returns {Promise<{id:number, inserted:boolean}>}
 */
async function getOrInsertType(cx, idCategorie, typeNom) {
  const [rows] = await cx.query(
    'SELECT id FROM types_serie WHERE id_categorie = ? AND dossier_nom = ?',
    [idCategorie, typeNom]
  );
  if (rows.length > 0) {
    return { id: rows[0].id, inserted: false };
  }
  const [res] = await cx.query(
    'INSERT INTO types_serie (id_categorie, nom, dossier_nom) VALUES (?, ?, ?)',
    [idCategorie, typeNom, typeNom]
  );
  return { id: res.insertId, inserted: true };
}

/**
 * Récupère l'id d'une série, en l'insérant si elle n'existe pas.
 * @returns {Promise<{id:number, inserted:boolean}>}
 */
async function getOrInsertSerie(cx, idType, numero, nbQuestions, estGratuit, dossierNom) {
  const [rows] = await cx.query(
    'SELECT id FROM series WHERE id_type_serie = ? AND numero = ?',
    [idType, numero]
  );
  if (rows.length > 0) {
    return { id: rows[0].id, inserted: false };
  }
  const [res] = await cx.query(
    `INSERT INTO series (id_type_serie, numero, nb_questions, est_gratuit, dossier_nom)
     VALUES (?, ?, ?, ?, ?)`,
    [idType, numero, nbQuestions, estGratuit, dossierNom]
  );
  return { id: res.insertId, inserted: true };
}

// ------------------------------------------------------------
//  Programme principal
// ------------------------------------------------------------
async function main() {
  console.log('==============================================');
  console.log('🗄️  REMPLISSAGE DE LA BASE DEPUIS LES DOSSIERS');
  console.log('==============================================');
  console.log(`Dossier analysé : ${RACINE_SERIES}\n`);

  // Vérifier que le dossier des séries existe
  if (!fs.existsSync(RACINE_SERIES)) {
    console.error(`❌ Dossier introuvable : ${RACINE_SERIES}`);
    console.error('   → Vérifie que les fichiers ont bien été copiés dans uploads/series/');
    process.exit(1);
  }

  // 1) Connexion à MySQL
  const cx = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: process.env.DB_PORT,
    charset: 'utf8mb4' // indispensable pour les noms arabes
  });
  console.log('✅ Connecté à MySQL\n');

  // Compteurs pour le résumé final
  let totalTypes = 0;
  let totalSeries = 0;
  let totalQuestions = 0;
  const categoriesTraitees = new Set();

  try {
    // Charger la correspondance code -> id depuis la table categories
    const [cats] = await cx.query('SELECT id, code FROM categories');
    const codeVersId = {};
    cats.forEach((c) => {
      codeVersId[c.code] = c.id;
    });

    // 2) Parcourir les dossiers de catégories
    const dossiersCategories = listerDossiers(RACINE_SERIES);

    for (const dossierCat of dossiersCategories) {
      // 4) Retrouver l'id de la catégorie
      const code = DOSSIER_VERS_CODE[dossierCat] || dossierCat;
      const idCategorie = codeVersId[code];

      // Gestion d'erreur : catégorie absente en base -> warning + on passe
      if (!idCategorie) {
        console.warn(
          `⚠️  Aucune catégorie en base pour le dossier « ${dossierCat} » (code « ${code} ») → ignorée`
        );
        continue;
      }

      console.log(`\n✅ Catégorie ${code} traitée  (dossier « ${dossierCat} »)`);
      const cheminCat = path.join(RACINE_SERIES, dossierCat);

      // 5) Parcourir les types de série (sous-dossiers)
      for (const typeNom of listerDossiers(cheminCat)) {
        const type = await getOrInsertType(cx, idCategorie, typeNom);
        if (type.inserted) totalTypes++;

        const cheminType = path.join(cheminCat, typeNom);
        const dossiersSeries = listerDossiers(cheminType);
        console.log(`   → Type « ${typeNom} » : ${dossiersSeries.length} séries`);

        // 6) Parcourir les séries (Serie 1, Serie 2, ...)
        for (const serieDossier of dossiersSeries) {
          const numero = extraireNumero(serieDossier);
          if (numero === null) {
            console.warn(`      ⚠️  « ${serieDossier} » sans numéro → ignorée`);
            continue;
          }

          // Compter les questions = nombre de .jpg dans Ecran/
          const cheminEcran = path.join(cheminType, serieDossier, 'Ecran');
          const nbQuestions = compterJpg(cheminEcran);

          // Série 1 gratuite, les autres payantes
          const estGratuit = numero === 1;

          const serie = await getOrInsertSerie(
            cx,
            type.id,
            numero,
            nbQuestions,
            estGratuit,
            serieDossier
          );

          // 9) Doublon : série déjà insérée -> on ignore
          if (!serie.inserted) {
            console.log(`      → Serie ${numero} déjà présente → ignorée`);
            continue;
          }

          totalSeries++;
          totalQuestions += nbQuestions;
          console.log(`      → Serie ${numero} : ${nbQuestions} questions`);

          // 7) Insérer les questions (1 ligne par question) en une seule requête
          if (nbQuestions > 0) {
            const valeurs = [];
            for (let n = 1; n <= nbQuestions; n++) {
              valeurs.push([serie.id, n]);
            }
            await cx.query('INSERT INTO questions (id_serie, numero) VALUES ?', [valeurs]);
          }
        }
      }

      categoriesTraitees.add(code);
    }

    // 8) Résumé final
    console.log('\n==============================================');
    console.log('RÉSUMÉ FINAL');
    console.log(`Total catégories : ${categoriesTraitees.size}`);
    console.log(`Total types      : ${totalTypes}`);
    console.log(`Total séries     : ${totalSeries}`);
    console.log(`Total questions  : ${totalQuestions}`);
    console.log('✅ Base de données remplie avec succès !');
    console.log('==============================================');
  } catch (err) {
    console.error('\n❌ Erreur pendant le remplissage :', err.message);
    process.exitCode = 1;
  } finally {
    // Toujours fermer la connexion
    await cx.end();
  }
}

// Lancement
main();
