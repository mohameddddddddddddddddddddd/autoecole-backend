// ============================================================
//  Routes des questions
//  Construit dynamiquement les URLs des fichiers (images / sons)
//  à partir de la structure de dossiers sur le serveur :
//  uploads/series/[CATEGORIE]/[TYPE]/[SERIE]/[SousDossier]/[numero].ext
// ============================================================

const express = require('express');
const router = express.Router();
const db = require('../db/connection');

// Middlewares de sécurité :
//   - tokenOptionnel : identifie l'utilisateur s'il est connecté (sans bloquer)
//   - verifierAccesSerie / verifierAccesQuestion : bloquent les séries payantes
const { tokenOptionnel } = require('../middlewares/auth');
const { verifierAccesSerie, verifierAccesQuestion } = require('../middlewares/acces');

// Correspondance CODE catégorie (base) -> NOM DE DOSSIER (disque).
// Sur le disque certaines catégories ont un espace (« B E »).
const CODE_VERS_DOSSIER = {
  BE: 'B E',
  CE: 'C E',
  DE: 'D E'
};

// Colonnes de la requête (sélection commune aux deux routes) :
// on récupère les VRAIS noms de dossiers stockés en base (dossier_nom).
const SELECT_QUESTION = `
  SELECT q.id, q.numero, q.bonne_reponse, q.page_cours,
         q.est_speciale, q.est_speciale_2, q.categorie_cours,
         s.dossier_nom AS serie_dossier,
         t.dossier_nom AS type_dossier,
         c.code        AS cat_code
    FROM questions q
    JOIN series      s ON q.id_serie      = s.id
    JOIN types_serie t ON s.id_type_serie = t.id
    JOIN categories  c ON t.id_categorie  = c.id`;

/**
 * Construit l'objet complet d'une question avec toutes ses URLs.
 * Les noms de dossiers proviennent directement de la base (dossier_nom),
 * ce qui garantit qu'ils correspondent EXACTEMENT aux dossiers du disque
 * (espaces, accents, arabe). Chaque segment d'URL est encodé.
 *   - catégorie : code -> dossier disque (ex : "BE" -> "B E")
 *   - type      : types_serie.dossier_nom (ex : "Tests  en français", "إمتحان")
 *   - série     : series.dossier_nom      (ex : "Serie 1")
 * @param {object} q       - ligne SQL (question + infos via jointure)
 * @param {string} baseUrl - ex : "http://localhost:5000"
 */
function construireQuestion(q, baseUrl) {
  const enc = encodeURIComponent;
  const catDossier = CODE_VERS_DOSSIER[q.cat_code] || q.cat_code;

  // Chemin de base du dossier de la série (segments encodés)
  const dossierSerie =
    `${baseUrl}/uploads/series/${enc(catDossier)}/${enc(q.type_dossier)}/${enc(q.serie_dossier)}`;

  return {
    id: q.id,
    numero: q.numero,
    // Images (.jpg)
    ecran_url: `${dossierSerie}/Ecran/${q.numero}.jpg`,
    ecran_reponse_url: `${dossierSerie}/EcranReponse/${q.numero}.jpg`,
    question_url: `${dossierSerie}/Question/${q.numero}.jpg`,
    reponse_url: `${dossierSerie}/Reponse/${q.numero}.jpg`,
    // Sons (.mp3) — dossiers avec espaces
    son_question_url: `${dossierSerie}/${enc('Son de question')}/${q.numero}.mp3`,
    son_reponse_url: `${dossierSerie}/${enc('Son de reponse')}/${q.numero}.mp3`,
    // Boutons de réponse pour l'UI (le texte réel est dans l'image).
    answers: [
      { key: 'a', label: 'أ' },
      { key: 'b', label: 'ب' },
      { key: 'c', label: 'ج' }
    ],
    // Champs métier (issus de l'import Excel)
    bonne_reponse: q.bonne_reponse ?? null,     // 'A' | 'B' | 'C' | null
    est_speciale: q.est_speciale === 1,          // question spéciale ?
    est_speciale_2: q.est_speciale_2 === 1,      // 2e type de question spéciale ?
    page_cours: q.page_cours ?? null,            // page du cours liée
    categorie_cours: q.categorie_cours ?? null   // dossier de cours (0..9)
  };
}

// ------------------------------------------------------------
//  GET /api/series/:id/questions
//  Retourne toutes les questions d'une série avec leurs URLs.
//  Protégé : série gratuite = libre / série payante = abonnement requis.
// ------------------------------------------------------------
router.get('/series/:id/questions', tokenOptionnel, verifierAccesSerie, async (req, res) => {
  try {
    const { id } = req.params;

    // URL de base reconstruite depuis la requête (protocole + hôte)
    // → fonctionne aussi bien en local qu'en production
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    // Jointure pour récupérer les vrais noms de dossiers (dossier_nom)
    const [questions] = await db.query(
      `${SELECT_QUESTION}
        WHERE q.id_serie = ?
        ORDER BY q.numero`,
      [id]
    );

    // Transformation de chaque ligne en objet avec URLs complètes
    const resultat = questions.map((q) => construireQuestion(q, baseUrl));

    res.json(resultat);
  } catch (err) {
    console.error('❌ Erreur GET /series/:id/questions :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des questions' });
  }
});

// ------------------------------------------------------------
//  GET /api/questions/:id
//  Retourne le détail d'une seule question (avec ses URLs).
//  Protégé de la même manière (via la série de la question).
// ------------------------------------------------------------
router.get('/questions/:id', tokenOptionnel, verifierAccesQuestion, async (req, res) => {
  try {
    const { id } = req.params;
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const [questions] = await db.query(
      `${SELECT_QUESTION}
        WHERE q.id = ?`,
      [id]
    );

    if (questions.length === 0) {
      return res.status(404).json({ erreur: 'Question introuvable' });
    }

    res.json(construireQuestion(questions[0], baseUrl));
  } catch (err) {
    console.error('❌ Erreur GET /questions/:id :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération de la question' });
  }
});

module.exports = router;
