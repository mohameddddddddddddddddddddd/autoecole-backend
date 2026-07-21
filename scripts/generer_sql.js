// ============================================================
//  Script de génération du SQL d'initialisation
//  Lit  : backend/scripts/questions_count.json
//  Écrit: backend/scripts/init_data.sql
//
//  Génère les INSERT pour :
//    - categories
//    - types_serie
//    - series (avec est_gratuit et nombre_questions)
//    - questions (une ligne par question)
//
//  Les espaces dans les noms de dossiers sont remplacés par "_".
//  Lancement : node scripts/generer_sql.js
// ============================================================

const fs = require('fs');
const path = require('path');

// ------------------------------------------------------------
//  Chemins
// ------------------------------------------------------------
const FICHIER_ENTREE = path.join(__dirname, 'questions_count.json');
const FICHIER_SORTIE = path.join(__dirname, 'init_data.sql');

// ------------------------------------------------------------
//  Fonctions utilitaires
// ------------------------------------------------------------

// Remplace les espaces par des underscores (pour les chemins/dossiers)
function remplacerEspaces(texte) {
  return String(texte).replace(/\s+/g, '_');
}

// Transforme un nom de dossier en libellé lisible (underscores -> espaces)
function versLibelle(texte) {
  return String(texte).replace(/_/g, ' ');
}

// Échappe les apostrophes pour éviter de casser le SQL
function echapper(texte) {
  return String(texte).replace(/'/g, "''");
}

// Extrait le numéro d'une série depuis son nom de dossier ("Serie_1" -> 1)
function extraireNumero(nomSerie) {
  const match = nomSerie.match(/(\d+)/);
  return match ? parseInt(match[1], 10) : 0;
}

// ------------------------------------------------------------
//  Programme principal
// ------------------------------------------------------------
function main() {
  console.log('==============================================');
  console.log('🛠️  GÉNÉRATION DU SQL D\'INITIALISATION');
  console.log('==============================================');

  // Vérifier que le fichier de comptage existe
  if (!fs.existsSync(FICHIER_ENTREE)) {
    console.error(`❌ Fichier introuvable : ${FICHIER_ENTREE}`);
    console.error('   → Lance d\'abord "node scripts/compter_questions.js"');
    process.exit(1);
  }

  // Lecture des données de comptage
  const donnees = JSON.parse(fs.readFileSync(FICHIER_ENTREE, 'utf8'));

  // Maps pour attribuer des identifiants déterministes
  const categories = new Map(); // code -> id
  const types = new Map();      // "cat||type" -> { id, id_categorie, nom, dossier }
  const series = [];            // liste ordonnée des séries

  let idCategorie = 1;
  let idType = 1;
  let idSerie = 1;

  // Parcours des données pour construire les entités uniques
  for (const ligne of donnees) {
    const codeCat = remplacerEspaces(ligne.categorie);
    const dossierType = remplacerEspaces(ligne.type);
    const dossierSerie = remplacerEspaces(ligne.serie);

    // --- Catégorie ---
    if (!categories.has(codeCat)) {
      categories.set(codeCat, idCategorie++);
    }

    // --- Type de série ---
    const cleType = `${codeCat}||${dossierType}`;
    if (!types.has(cleType)) {
      types.set(cleType, {
        id: idType++,
        id_categorie: categories.get(codeCat),
        nom: versLibelle(dossierType),
        dossier: dossierType
      });
    }

    // --- Série ---
    const numero = extraireNumero(dossierSerie);
    series.push({
      id: idSerie++,
      id_type_serie: types.get(cleType).id,
      numero,
      nom: versLibelle(dossierSerie),
      dossier: dossierSerie,
      // Convention : la première série de chaque type est gratuite (essai)
      est_gratuit: numero === 1 ? 1 : 0,
      nombre_questions: ligne.nombre_questions
    });
  }

  // ------------------------------------------------------------
  //  Construction du texte SQL
  // ------------------------------------------------------------
  const lignes = [];

  lignes.push('-- ============================================');
  lignes.push('-- Données d\'initialisation générées automatiquement');
  lignes.push(`-- Généré le : ${new Date().toLocaleString('fr-FR')}`);
  lignes.push('-- ============================================');
  lignes.push('');
  lignes.push('USE autoecole_db;');
  lignes.push('');
  lignes.push('-- On vide les tables avant réinsertion (ordre inverse des dépendances)');
  lignes.push('SET FOREIGN_KEY_CHECKS = 0;');
  lignes.push('TRUNCATE TABLE questions;');
  lignes.push('TRUNCATE TABLE series;');
  lignes.push('TRUNCATE TABLE types_serie;');
  lignes.push('TRUNCATE TABLE categories;');
  lignes.push('SET FOREIGN_KEY_CHECKS = 1;');
  lignes.push('');

  // --- INSERT catégories ---
  lignes.push('-- Catégories');
  for (const [code, id] of categories) {
    lignes.push(
      `INSERT INTO categories (id, code, nom) VALUES ` +
      `(${id}, '${echapper(code)}', 'Catégorie ${echapper(code)}');`
    );
  }
  lignes.push('');

  // --- INSERT types_serie ---
  lignes.push('-- Types de séries');
  for (const type of types.values()) {
    lignes.push(
      `INSERT INTO types_serie (id, id_categorie, nom, dossier) VALUES ` +
      `(${type.id}, ${type.id_categorie}, '${echapper(type.nom)}', '${echapper(type.dossier)}');`
    );
  }
  lignes.push('');

  // --- INSERT series ---
  lignes.push('-- Séries');
  for (const serie of series) {
    lignes.push(
      `INSERT INTO series (id, id_type_serie, numero, nom, dossier, est_gratuit, nombre_questions) VALUES ` +
      `(${serie.id}, ${serie.id_type_serie}, ${serie.numero}, '${echapper(serie.nom)}', ` +
      `'${echapper(serie.dossier)}', ${serie.est_gratuit}, ${serie.nombre_questions});`
    );
  }
  lignes.push('');

  // --- INSERT questions ---
  lignes.push('-- Questions (une ligne par question)');
  let idQuestion = 1;
  for (const serie of series) {
    for (let numero = 1; numero <= serie.nombre_questions; numero++) {
      lignes.push(
        `INSERT INTO questions (id, id_serie, numero, bonne_reponse, page_cours) VALUES ` +
        `(${idQuestion}, ${serie.id}, ${numero}, NULL, NULL);`
      );
      idQuestion++;
    }
  }
  lignes.push('');

  // Écriture du fichier SQL
  fs.writeFileSync(FICHIER_SORTIE, lignes.join('\n'), 'utf8');

  console.log(`✅ ${categories.size} catégories`);
  console.log(`✅ ${types.size} types de séries`);
  console.log(`✅ ${series.length} séries`);
  console.log(`✅ ${idQuestion - 1} questions`);
  console.log(`📄 Fichier généré : ${FICHIER_SORTIE}`);
  console.log('==============================================');
}

main();
