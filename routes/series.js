// ============================================================
//  Routes des séries (ensembles de questions)
// ============================================================

const express = require('express');
const router = express.Router();
const db = require('../db/connection');

// ------------------------------------------------------------
//  GET /api/types/:id/series
//  Retourne toutes les séries d'un type donné
//  Inclut le champ "est_gratuit" (série d'essai ou payante)
// ------------------------------------------------------------
router.get('/types/:id/series', async (req, res) => {
  try {
    const { id } = req.params;

    // La table series contient : id, id_type_serie, numero, nb_questions,
    // est_gratuit, dossier_nom
    const [series] = await db.query(
      `SELECT id, id_type_serie, numero, nb_questions, est_gratuit, dossier_nom
         FROM series
        WHERE id_type_serie = ?
        ORDER BY numero`,
      [id]
    );

    res.json(series);
  } catch (err) {
    console.error('❌ Erreur GET /types/:id/series :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des séries' });
  }
});

// ------------------------------------------------------------
//  GET /api/series/:id
//  Retourne le détail d'une seule série
// ------------------------------------------------------------
router.get('/series/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const [series] = await db.query(
      'SELECT * FROM series WHERE id = ?',
      [id]
    );

    // Aucune série trouvée avec cet identifiant
    if (series.length === 0) {
      return res.status(404).json({ erreur: 'Série introuvable' });
    }

    res.json(series[0]);
  } catch (err) {
    console.error('❌ Erreur GET /series/:id :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération de la série' });
  }
});

module.exports = router;
