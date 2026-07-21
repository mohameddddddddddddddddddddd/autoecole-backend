// ============================================================
//  remplir_cours.js
//  Parcourt uploads/cours/ et remplit la table `cours`.
//
//  Pour chaque dossier de cours :
//    - compte les .jpg (= nombre de pages)
//    - insère une ligne par catégorie associée
//
//  Idempotent : relançable sans créer de doublons.
//  Lancement : node scripts/remplir_cours.js
// ============================================================

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

// Dossier racine des cours (scripts -> backend -> racine -> uploads/cours)
const RACINE_COURS = path.join(__dirname, '..', '..', 'uploads', 'cours');

// Correspondance NOM DE DOSSIER (disque) -> CODES catégorie (base).
// Un même dossier peut alimenter plusieurs catégories (A -> A et AA).
// Les variantes « -FR » sont les cours en français de la catégorie.
const DOSSIER_VERS_CODES = {
  A: ['A', 'AA'],
  'A-FR': ['A'],
  B: ['B'],
  'B+E': ['BE'],
  'B-FR': ['B'],
  C: ['C'],
  'C+E': ['CE'],
  D: ['D'],
  'D+E': ['DE'],
  D1: ['G']
};

// Liste les sous-dossiers de la racine cours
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

// Compte les .jpg d'un dossier
function compterJpg(dossier) {
  try {
    return fs
      .readdirSync(dossier)
      .filter((f) => f.toLowerCase().endsWith('.jpg')).length;
  } catch {
    return 0;
  }
}

// Insère une ligne cours si elle n'existe pas déjà (idempotent)
async function insererCours(cx, idCategorie, dossierNom, nbPages) {
  const [rows] = await cx.query(
    'SELECT id FROM cours WHERE id_categorie = ? AND dossier_nom = ?',
    [idCategorie, dossierNom]
  );
  if (rows.length > 0) {
    // Déjà présent : on met juste à jour le nombre de pages
    await cx.query('UPDATE cours SET nb_pages = ? WHERE id = ?', [nbPages, rows[0].id]);
    return false;
  }
  await cx.query(
    'INSERT INTO cours (id_categorie, dossier_nom, nb_pages) VALUES (?, ?, ?)',
    [idCategorie, dossierNom, nbPages]
  );
  return true;
}

async function main() {
  console.log('==============================================');
  console.log('📚 REMPLISSAGE DE LA TABLE COURS');
  console.log('==============================================');
  console.log(`Dossier analysé : ${RACINE_COURS}\n`);

  if (!fs.existsSync(RACINE_COURS)) {
    console.error(`❌ Dossier introuvable : ${RACINE_COURS}`);
    process.exit(1);
  }

  const cx = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: process.env.DB_PORT,
    charset: 'utf8mb4'
  });
  console.log('✅ Connecté à MySQL\n');

  let totalInseres = 0;

  try {
    // S'assurer que la table cours existe (au cas où init.sql n'a pas été relancé)
    await cx.query(`
      CREATE TABLE IF NOT EXISTS cours (
        id INT AUTO_INCREMENT PRIMARY KEY,
        id_categorie INT NOT NULL,
        dossier_nom VARCHAR(100) NOT NULL,
        nb_pages INT DEFAULT 0,
        FOREIGN KEY (id_categorie) REFERENCES categories(id)
      )
    `);

    // Charger la correspondance code -> id
    const [cats] = await cx.query('SELECT id, code FROM categories');
    const codeVersId = {};
    cats.forEach((c) => {
      codeVersId[c.code] = c.id;
    });

    // Parcourir les dossiers de cours présents sur le disque
    for (const dossier of listerDossiers(RACINE_COURS)) {
      const codes = DOSSIER_VERS_CODES[dossier];
      if (!codes) {
        console.warn(`⚠️  Dossier « ${dossier} » sans correspondance → ignoré`);
        continue;
      }

      const nbPages = compterJpg(path.join(RACINE_COURS, dossier));
      console.log(`📁 ${dossier} : ${nbPages} pages → catégories ${codes.join(', ')}`);

      for (const code of codes) {
        const idCategorie = codeVersId[code];
        if (!idCategorie) {
          console.warn(`   ⚠️  Catégorie « ${code} » absente en base → ignorée`);
          continue;
        }
        const insere = await insererCours(cx, idCategorie, dossier, nbPages);
        if (insere) totalInseres++;
      }
    }

    // Résumé
    const [total] = await cx.query('SELECT COUNT(*) AS n, SUM(nb_pages) AS pages FROM cours');
    console.log('\n==============================================');
    console.log('RÉSUMÉ');
    console.log(`Lignes cours insérées cette fois : ${totalInseres}`);
    console.log(`Total lignes cours en base       : ${total[0].n}`);
    console.log(`Total pages (toutes lignes)      : ${total[0].pages}`);
    console.log('✅ Table cours remplie avec succès !');
    console.log('==============================================');
  } catch (err) {
    console.error('\n❌ Erreur :', err.message);
    process.exitCode = 1;
  } finally {
    await cx.end();
  }
}

main();
