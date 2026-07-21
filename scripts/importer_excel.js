// ============================================================
//  importer_excel.js
//  Importe les bonnes réponses (et infos associées) depuis un
//  fichier Excel vers la table `questions`.
//
//  Fichier attendu : backend/scripts/questions.xlsx
//  Colonnes (SANS ligne d'en-tête) :
//    A(0) numero_question   B(1) categorie      C(2) numero_serie
//    D(3) bonne_reponse(1/2/3)  E(4) est_speciale  F(5) est_speciale_2
//    G(6) type_serie        H(7) page_cours     I(8) categorie_cours
//
//  Prérequis : npm install xlsx
//  Lancement : node scripts/importer_excel.js
// ============================================================

const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

// Chemin du fichier Excel
const FICHIER_EXCEL = path.join(__dirname, 'questions.xlsx');

// Conversion du code réponse (1/2/3) vers la lettre (A/B/C = أ/ب/ج)
const CODE_VERS_LETTRE = { 1: 'A', 2: 'B', 3: 'C' };

// Construit la clé unique d'une question (catégorie|série|question|type)
function cle(code, numeroSerie, numeroQuestion, typeDossier) {
  return `${code}|${numeroSerie}|${numeroQuestion}|${typeDossier}`;
}

async function main() {
  console.log('==============================================');
  console.log('📥 IMPORT DES RÉPONSES DEPUIS EXCEL');
  console.log('==============================================');

  // Vérifier la présence du fichier Excel
  if (!fs.existsSync(FICHIER_EXCEL)) {
    console.error(`❌ Fichier introuvable : ${FICHIER_EXCEL}`);
    console.error('   → Copie le fichier "questions.xlsx" dans backend/scripts/');
    process.exit(1);
  }

  // Lecture du fichier Excel (1re feuille, lignes brutes sans en-tête)
  const wb = XLSX.readFile(FICHIER_EXCEL);
  const ws = wb.Sheets[wb.SheetNames[0]];
  const lignes = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
  console.log(`📄 ${lignes.length} lignes lues dans "${wb.SheetNames[0]}"\n`);

  // Connexion MySQL
  const cx = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: process.env.DB_PORT,
    charset: 'utf8mb4'
  });
  console.log('✅ Connecté à MySQL\n');

  // Compteurs
  let misAJour = 0;
  let nonTrouvees = 0;
  let erreurs = 0;
  const exemplesNonTrouves = [];

  try {
    // 1) Charger TOUTES les questions en une seule requête -> map clé -> id
    //    (évite des dizaines de milliers de SELECT)
    const [rows] = await cx.query(
      `SELECT q.id,
              q.numero AS q_num,
              s.numero AS s_num,
              t.dossier_nom AS type_dossier,
              c.code   AS cat
         FROM questions q
         JOIN series      s ON q.id_serie      = s.id
         JOIN types_serie t ON s.id_type_serie = t.id
         JOIN categories  c ON t.id_categorie  = c.id`
    );

    const indexQuestions = new Map();
    for (const r of rows) {
      indexQuestions.set(cle(r.cat, r.s_num, r.q_num, r.type_dossier), r.id);
    }
    console.log(`🗂️  ${indexQuestions.size} questions indexées en mémoire\n`);

    // 2) Parcourir les lignes Excel et appliquer les mises à jour
    await cx.beginTransaction();

    for (let i = 0; i < lignes.length; i++) {
      const ligne = lignes[i];
      // Ignorer les lignes vides
      if (!ligne || ligne.length === 0 || ligne[0] === null) continue;

      const numeroQuestion = ligne[0];
      const categorie = String(ligne[1] ?? '').trim();
      const numeroSerie = ligne[2];
      const codeReponse = ligne[3];
      const estSpeciale = Number(ligne[4]) ? 1 : 0;
      const estSpeciale2 = Number(ligne[5]) ? 1 : 0;
      const typeSerie = String(ligne[6] ?? '').trim();
      const pageCours = ligne[7] != null ? Number(ligne[7]) : null;
      const categorieCours = ligne[8] != null ? Number(ligne[8]) : null;

      // Convertir la bonne réponse (1/2/3 -> A/B/C)
      const bonneReponse = CODE_VERS_LETTRE[codeReponse] || null;

      // Retrouver l'id de la question
      const id = indexQuestions.get(
        cle(categorie, numeroSerie, numeroQuestion, typeSerie)
      );

      if (!id) {
        nonTrouvees++;
        if (exemplesNonTrouves.length < 10) {
          exemplesNonTrouves.push(
            `${categorie} / ${typeSerie} / Série ${numeroSerie} / Q${numeroQuestion}`
          );
        }
        continue;
      }

      try {
        await cx.query(
          `UPDATE questions SET
             bonne_reponse   = ?,
             est_speciale    = ?,
             est_speciale_2  = ?,
             page_cours      = ?,
             categorie_cours = ?
           WHERE id = ?`,
          [bonneReponse, estSpeciale, estSpeciale2, pageCours, categorieCours, id]
        );
        misAJour++;

        // Progression (une ligne toutes les 1000 pour ne pas noyer la console)
        if (misAJour % 1000 === 0) {
          console.log(`   ... ${misAJour} questions mises à jour`);
        }
      } catch (e) {
        erreurs++;
        if (erreurs <= 5) console.error(`   ❌ Erreur ligne ${i + 1} : ${e.message}`);
      }
    }

    await cx.commit();

    // 3) Résumé
    console.log('\n==============================================');
    console.log('RÉSUMÉ');
    console.log(`✅ Total mis à jour : ${misAJour} questions`);
    console.log(`⚠️  Non trouvées     : ${nonTrouvees}`);
    console.log(`❌ Erreurs          : ${erreurs}`);
    if (exemplesNonTrouves.length > 0) {
      console.log('\nExemples non trouvés (clé catégorie/type/série/question) :');
      exemplesNonTrouves.forEach((e) => console.log('   - ' + e));
    }
    console.log('==============================================');
  } catch (err) {
    await cx.rollback();
    console.error('❌ Import annulé (rollback) :', err.message);
    process.exitCode = 1;
  } finally {
    await cx.end();
  }
}

main();
