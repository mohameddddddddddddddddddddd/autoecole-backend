// ============================================================
//  Route d'administration : AJOUT d'une SÉRIE complète
//  (métadonnées en base + fichiers images/sons sur le disque)
//
//  Montée sur /api/admin dans server.js, AVANT admin.js :
//    POST /api/admin/series                 → créer une série + ses questions
//    GET  /api/admin/types/:id/series-nums  → numéros de séries déjà pris
//
//  L'admin envoie, pour un TYPE existant, les dossiers de fichiers déjà
//  nommés 1.jpg, 2.jpg… (Ecran, Question, Reponse, EcranReponse, sons) plus
//  la grille des bonnes réponses. On recrée exactement l'arborescence que le
//  reste du site sait lire (voir routes/questions.js).
// ============================================================

const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const XLSX = require('xlsx');
const db = require('../db/connection');
const { verifierAdmin } = require('../middlewares/admin');

// Conversion du code réponse Excel (1/2/3) vers la lettre (A/B/C = أ/ب/ج),
// identique à scripts/importer_excel.js.
const CODE_VERS_LETTRE = { 1: 'A', 2: 'B', 3: 'C' };

// Dossier physique des uploads : <racine_projet>/uploads (comme server.js).
const CHEMIN_UPLOADS = path.join(__dirname, '..', '..', 'uploads');

// Correspondance CODE catégorie (base) → NOM DE DOSSIER (disque),
// identique à routes/questions.js (certaines catégories ont un espace).
const CODE_VERS_DOSSIER = { BE: 'B E', CE: 'C E', DE: 'D E' };

// Champ de formulaire (front) → sous-dossier disque (lu par questions.js).
const SOUS_DOSSIER = {
  ecran: 'Ecran',
  ecranReponse: 'EcranReponse',
  question: 'Question',
  reponse: 'Reponse',
  sonQuestion: 'Son de question',
  sonReponse: 'Son de reponse',
};

// Les fichiers restent en mémoire : on ne les écrit sur le disque qu'APRÈS
// avoir validé le type/numéro (le chemin de destination en dépend).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 500 }, // 25 Mo/fichier, 500 max
});

// Champs de fichiers acceptés : les 6 dossiers d'images/sons (multiples), plus
// un fichier Excel facultatif pour les bonnes réponses.
const CHAMPS = [
  ...Object.keys(SOUS_DOSSIER).map((name) => ({ name, maxCount: 300 })),
  { name: 'excel', maxCount: 1 },
];

/**
 * Lit un fichier Excel (buffer) et en extrait les métadonnées des questions
 * de LA série concernée uniquement (même catégorie, type et numéro de série).
 * Format des colonnes (sans en-tête), identique à scripts/importer_excel.js :
 *   0 numero_question · 1 categorie · 2 numero_serie · 3 bonne_reponse(1/2/3)
 *   4 est_speciale · 5 est_speciale_2 · 6 type_serie · 7 page_cours
 *   8 categorie_cours
 * @returns {Object<number, object>} { [numeroQuestion]: { ...meta } }
 */
function lireExcelPourSerie(buffer, catCode, typeDossier, numeroSerie) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const lignes = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });

  const parNumero = {};
  for (const l of lignes) {
    if (!l || l.length === 0 || l[0] === null) continue;

    // On ne garde que les lignes de CETTE série (catégorie + type + numéro).
    const cat = String(l[1] ?? '').trim();
    const serie = parseInt(l[2], 10);
    const typeD = String(l[6] ?? '').trim();
    if (cat !== catCode || serie !== numeroSerie || typeD !== typeDossier) continue;

    const numQ = parseInt(l[0], 10);
    if (!Number.isInteger(numQ)) continue;

    parNumero[numQ] = {
      numero: numQ,
      bonne_reponse: CODE_VERS_LETTRE[l[3]] || null,
      est_speciale: Number(l[4]) ? true : false,
      est_speciale_2: Number(l[5]) ? true : false,
      page_cours: l[7] != null ? Number(l[7]) : null,
      categorie_cours: l[8] != null ? Number(l[8]) : null,
    };
  }
  return parNumero;
}

// ------------------------------------------------------------
//  GET /api/admin/types/:id/series-nums
//  Numéros de séries DÉJÀ existants pour un type (pour éviter les doublons).
// ------------------------------------------------------------
router.get('/types/:id/series-nums', verifierAdmin, async (req, res) => {
  try {
    const [lignes] = await db.query(
      'SELECT numero FROM series WHERE id_type_serie = ? ORDER BY numero',
      [req.params.id]
    );
    res.json(lignes.map((l) => l.numero));
  } catch (err) {
    console.error('❌ Erreur GET series-nums :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des séries' });
  }
});

// ------------------------------------------------------------
//  POST /api/admin/series
//  Corps multipart :
//    - champs texte : id_type_serie, numero, est_gratuit, questions (JSON)
//    - champs fichiers : ecran[], question[], reponse[], ecranReponse[],
//                        sonQuestion[], sonReponse[]  (nommés 1.jpg, 2.mp3…)
//    « questions » = [{ numero, bonne_reponse, est_speciale, est_speciale_2,
//                       page_cours, categorie_cours }, …]
// ------------------------------------------------------------
router.post('/series', verifierAdmin, upload.fields(CHAMPS), async (req, res) => {
  // Dossier de la série : on le mémorise pour pouvoir nettoyer en cas d'échec.
  let dossierSerieAbs = null;
  let dossierCree = false;

  try {
    let idType = parseInt(req.body.id_type_serie, 10);
    const nouveauType = String(req.body.nouveau_type || '').trim();
    const idCategorie = parseInt(req.body.id_categorie, 10);
    const numero = parseInt(req.body.numero, 10);
    const estGratuit = req.body.est_gratuit === 'true' || req.body.est_gratuit === '1' ? 1 : 0;

    if (!Number.isInteger(numero) || numero < 1) {
      return res.status(400).json({ erreur: 'Numéro de série invalide' });
    }

    // Type : soit un id existant, soit un NOUVEAU type à créer (saisie libre).
    if (!Number.isInteger(idType)) {
      if (!nouveauType) {
        return res.status(400).json({ erreur: 'Type de série manquant' });
      }
      if (!Number.isInteger(idCategorie)) {
        return res.status(400).json({ erreur: 'Catégorie manquante pour le nouveau type' });
      }
      // La catégorie doit exister.
      const [cats] = await db.query('SELECT id FROM categories WHERE id = ?', [idCategorie]);
      if (cats.length === 0) {
        return res.status(404).json({ erreur: 'Catégorie introuvable' });
      }
      // Si un type du même nom existe déjà dans cette catégorie, on le réutilise
      // (évite les doublons quand l'admin retape un nom existant).
      const [memeNom] = await db.query(
        'SELECT id FROM types_serie WHERE id_categorie = ? AND nom = ?',
        [idCategorie, nouveauType]
      );
      if (memeNom.length > 0) {
        idType = memeNom[0].id;
      } else {
        // dossier_nom = nom nettoyé de tout séparateur de chemin (on garde les
        // espaces, comme les types existants). Le dossier disque portera ce nom.
        const dossierType = nouveauType.replace(/[\\/]/g, ' ').trim();
        const [resType] = await db.query(
          'INSERT INTO types_serie (id_categorie, nom, dossier_nom) VALUES (?, ?, ?)',
          [idCategorie, nouveauType, dossierType]
        );
        idType = resType.insertId;
      }
    }

    // Les images d'écran sont obligatoires : ce sont elles qui définissent
    // combien de questions compte la série.
    const fichiers = req.files || {};
    const ecrans = fichiers.ecran || [];
    if (ecrans.length === 0) {
      return res.status(400).json({ erreur: 'Au moins une image « Ecran » est requise' });
    }

    // Métadonnées des questions (grille des bonnes réponses).
    let metaQuestions = [];
    if (req.body.questions) {
      try {
        metaQuestions = JSON.parse(req.body.questions);
      } catch {
        return res.status(400).json({ erreur: 'Grille des réponses illisible (JSON invalide)' });
      }
    }

    // Type existe-t-il ? On récupère les noms de dossiers pour le disque.
    const [types] = await db.query(
      `SELECT t.dossier_nom AS type_dossier, c.code AS cat_code
         FROM types_serie t
         JOIN categories c ON c.id = t.id_categorie
        WHERE t.id = ?`,
      [idType]
    );
    if (types.length === 0) {
      return res.status(404).json({ erreur: 'Type de série introuvable' });
    }
    const { type_dossier, cat_code } = types[0];
    const catDossier = CODE_VERS_DOSSIER[cat_code] || cat_code;
    const serieDossier = `Serie ${numero}`;

    // Pas deux séries du même numéro dans le même type.
    const [existantes] = await db.query(
      'SELECT id FROM series WHERE id_type_serie = ? AND numero = ?',
      [idType, numero]
    );
    if (existantes.length > 0) {
      return res.status(409).json({ erreur: `La série ${numero} existe déjà pour ce type` });
    }

    // Chemin absolu du dossier de la série sur le disque.
    dossierSerieAbs = path.join(CHEMIN_UPLOADS, 'series', catDossier, type_dossier, serieDossier);

    // Refuser si le dossier existe déjà (série orpheline sur disque) : on ne
    // veut pas écraser des fichiers par accident.
    if (fs.existsSync(dossierSerieAbs)) {
      return res.status(409).json({ erreur: 'Un dossier existe déjà pour cette série sur le disque' });
    }

    // Création de l'arborescence : le dossier de la série + ses 6 sous-dossiers.
    fs.mkdirSync(dossierSerieAbs, { recursive: true });
    dossierCree = true;
    for (const sous of Object.values(SOUS_DOSSIER)) {
      fs.mkdirSync(path.join(dossierSerieAbs, sous), { recursive: true });
    }

    // Écriture des fichiers reçus dans le bon sous-dossier, en conservant leur
    // nom d'origine (1.jpg, 2.mp3…). path.basename bloque tout ../ malveillant.
    for (const champ of Object.keys(SOUS_DOSSIER)) {
      for (const f of fichiers[champ] || []) {
        const nom = path.basename(f.originalname);
        fs.writeFileSync(path.join(dossierSerieAbs, SOUS_DOSSIER[champ], nom), f.buffer);
      }
    }

    // Insertion de la série (nb_questions = nombre d'écrans fournis).
    const [resSerie] = await db.query(
      `INSERT INTO series (id_type_serie, numero, nb_questions, est_gratuit, dossier_nom)
       VALUES (?, ?, ?, ?, ?)`,
      [idType, numero, ecrans.length, estGratuit, serieDossier]
    );
    const idSerie = resSerie.insertId;

    // Numéros des questions déduits des noms de fichiers Ecran (1.jpg → 1).
    const numerosDepuisFichiers = ecrans
      .map((f) => parseInt(path.basename(f.originalname), 10))
      .filter(Number.isInteger)
      .sort((a, b) => a - b);

    // Métadonnées issues de l'Excel (si fourni), filtrées sur CETTE série.
    let metaExcel = {};
    if (fichiers.excel && fichiers.excel[0]) {
      try {
        metaExcel = lireExcelPourSerie(fichiers.excel[0].buffer, cat_code, type_dossier, numero);
      } catch {
        return res.status(400).json({ erreur: 'Fichier Excel illisible' });
      }
    }

    // Métadonnées issues de la grille saisie à l'écran, indexées par numéro.
    const metaGrille = {};
    for (const q of metaQuestions) {
      const n = parseInt(q.numero, 10);
      if (Number.isInteger(n)) metaGrille[n] = q;
    }

    // Une ligne par question (un écran = une question). Priorité à l'Excel,
    // puis à la grille, sinon question sans réponse.
    const lignesQuestions = numerosDepuisFichiers.map(
      (n) => metaExcel[n] || metaGrille[n] || { numero: n }
    );

    // Insertion des questions (une par question de la série).
    for (const q of lignesQuestions) {
      const n = parseInt(q.numero, 10);
      if (!Number.isInteger(n)) continue;
      // bonne_reponse normalisée en 'A' | 'B' | 'C' (ou null si non renseignée).
      const bonne = q.bonne_reponse ? String(q.bonne_reponse).toUpperCase() : null;

      await db.query(
        `INSERT INTO questions
           (id_serie, numero, bonne_reponse, page_cours, est_speciale, est_speciale_2, categorie_cours)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          idSerie,
          n,
          bonne,
          q.page_cours ? parseInt(q.page_cours, 10) : null,
          q.est_speciale ? 1 : 0,
          q.est_speciale_2 ? 1 : 0,
          q.categorie_cours !== undefined && q.categorie_cours !== '' && q.categorie_cours !== null
            ? parseInt(q.categorie_cours, 10)
            : null,
        ]
      );
    }

    res.status(201).json({
      id: idSerie,
      numero,
      nb_questions: ecrans.length,
      est_gratuit: estGratuit,
      dossier_nom: serieDossier,
    });
  } catch (err) {
    console.error('❌ Erreur POST /admin/series :', err.message);
    // Nettoyage : si on a créé le dossier mais que la base a échoué, on le
    // retire pour ne pas laisser une série à moitié créée sur le disque.
    if (dossierCree && dossierSerieAbs) {
      try {
        fs.rmSync(dossierSerieAbs, { recursive: true, force: true });
      } catch {
        /* on ignore l'échec du nettoyage */
      }
    }
    res.status(500).json({ erreur: "Erreur lors de la création de la série" });
  }
});

module.exports = router;
