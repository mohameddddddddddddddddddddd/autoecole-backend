// ============================================================
//  Routes des catégories de permis (A, B, C, ...)
// ============================================================

const express = require('express');
const router = express.Router();
const db = require('../db/connection');

// ------------------------------------------------------------
//  GET /api/categories
//  Retourne la liste de toutes les catégories
// ------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const [categories] = await db.query('SELECT * FROM categories ORDER BY code');
    res.json(categories);
  } catch (err) {
    console.error('❌ Erreur GET /categories :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des catégories' });
  }
});

// ------------------------------------------------------------
//  GET /api/categories/:code/types
//  Retourne les types de séries d'une catégorie (par son code)
//  Exemple : /api/categories/A/types
// ------------------------------------------------------------
router.get('/:code/types', async (req, res) => {
  try {
    const { code } = req.params;

    // Jointure entre categories et types_serie pour récupérer
    // uniquement les types appartenant à la catégorie demandée
    const [types] = await db.query(
      `SELECT t.*
         FROM types_serie t
         JOIN categories c ON t.id_categorie = c.id
        WHERE c.code = ?
        ORDER BY t.id`,
      [code]
    );

    res.json(types);
  } catch (err) {
    console.error('❌ Erreur GET /categories/:code/types :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des types' });
  }
});

module.exports = router;
