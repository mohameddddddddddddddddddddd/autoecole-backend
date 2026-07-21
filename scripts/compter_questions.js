// ============================================================
//  Script de comptage des questions
//  Parcourt uploads/series/[CATEGORIE]/[TYPE]/[SERIE]/Ecran/
//  et compte les fichiers .jpg (= nombre de questions par série).
//
//  Génère : backend/scripts/questions_count.json
//  Lancement : node scripts/compter_questions.js
// ============================================================

const fs = require('fs');
const path = require('path');

// ------------------------------------------------------------
//  Chemins
// ------------------------------------------------------------

// Dossier des séries : <racine_projet>/uploads/series
const DOSSIER_SERIES = path.join(__dirname, '..', '..', 'uploads', 'series');

// Fichier de sortie
const FICHIER_SORTIE = path.join(__dirname, 'questions_count.json');

// ------------------------------------------------------------
//  Compte les fichiers .jpg dans un dossier "Ecran"
// ------------------------------------------------------------
function compterJpg(dossierEcran) {
  if (!fs.existsSync(dossierEcran)) {
    return 0;
  }
  const fichiers = fs.readdirSync(dossierEcran);
  // On ne garde que les fichiers d'extension .jpg (insensible à la casse)
  return fichiers.filter((f) => f.toLowerCase().endsWith('.jpg')).length;
}

// ------------------------------------------------------------
//  Liste les sous-dossiers d'un dossier donné
// ------------------------------------------------------------
function listerDossiers(chemin) {
  if (!fs.existsSync(chemin)) return [];
  return fs
    .readdirSync(chemin, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
}

// ------------------------------------------------------------
//  Programme principal
// ------------------------------------------------------------
function main() {
  console.log('==============================================');
  console.log('🔢 COMPTAGE DES QUESTIONS');
  console.log('==============================================');
  console.log(`Dossier analysé : ${DOSSIER_SERIES}`);
  console.log('----------------------------------------------');

  if (!fs.existsSync(DOSSIER_SERIES)) {
    console.error(`❌ Dossier introuvable : ${DOSSIER_SERIES}`);
    console.error('   → Lance d\'abord "node scripts/copier_fichiers.js"');
    process.exit(1);
  }

  const resultats = [];
  let totalQuestions = 0;

  // Niveau 1 : les catégories (A, B, C, ...)
  for (const categorie of listerDossiers(DOSSIER_SERIES)) {
    const cheminCategorie = path.join(DOSSIER_SERIES, categorie);

    // Niveau 2 : les types (Tests_en_francais, ...)
    for (const type of listerDossiers(cheminCategorie)) {
      const cheminType = path.join(cheminCategorie, type);

      // Niveau 3 : les séries (Serie_1, Serie_2, ...)
      for (const serie of listerDossiers(cheminType)) {
        const cheminEcran = path.join(cheminType, serie, 'Ecran');
        const nombre = compterJpg(cheminEcran);

        resultats.push({
          categorie,
          type,
          serie,
          nombre_questions: nombre
        });

        totalQuestions += nombre;
        console.log(`   ${categorie}/${type}/${serie} → ${nombre} questions`);
      }
    }
  }

  // Écriture du fichier JSON (indenté pour être lisible)
  fs.writeFileSync(FICHIER_SORTIE, JSON.stringify(resultats, null, 2), 'utf8');

  console.log('----------------------------------------------');
  console.log(`✅ ${resultats.length} séries analysées`);
  console.log(`✅ ${totalQuestions} questions au total`);
  console.log(`📄 Fichier généré : ${FICHIER_SORTIE}`);
  console.log('==============================================');
}

main();
