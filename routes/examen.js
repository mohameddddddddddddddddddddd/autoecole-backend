// ============================================================
//  Route "examen" — construit les questions à partir des FICHIERS
//  réellement présents sur le disque (source de vérité).
//
//  Pourquoi ? La table `questions` est vide et les noms de types en
//  base ne correspondent pas aux vrais dossiers (accents, arabe,
//  espaces). On scanne donc directement :
//     uploads/series/[CATEGORIE]/[TYPE]/Serie N/[SousDossier]/[k].jpg
//
//  Chaque segment d'URL est encodé (encodeURIComponent) pour gérer
//  les espaces et les caractères arabes.
// ============================================================

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');

// Dossier racine des séries sur le disque
const RACINE_SERIES = path.join(__dirname, '..', '..', 'uploads', 'series');

// Correspondance code catégorie (frontend) -> dossier réel sur le disque.
// Le frontend utilise 'BE'/'CE'/'DE', mais les dossiers ont un espace.
const CAT_DOSSIER = {
  B: 'B',
  A: 'A',
  AA: 'AA',
  BE: 'B E',
  C: 'C',
  CE: 'C E',
  D: 'D',
  DE: 'D E',
  G: 'G'
};

// Type d'examen préféré (dossier). On prend "إمتحان" (examen) s'il existe,
// sinon le premier type disponible dans la catégorie.
const TYPE_PREFERE = 'إمتحان';

/**
 * Liste les sous-dossiers d'un chemin (retourne [] si le chemin n'existe pas).
 */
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

/**
 * Choisit le dossier "type" à utiliser dans une catégorie.
 */
function trouverTypeDossier(cheminCategorie) {
  const types = listerDossiers(cheminCategorie);
  if (types.includes(TYPE_PREFERE)) return TYPE_PREFERE;
  return types[0] || null;
}

// ------------------------------------------------------------
//  GET /api/examen/:cat/:serie/questions
//  Renvoie la liste des questions (URLs d'images) d'une série.
// ------------------------------------------------------------
router.get('/:cat/:serie/questions', (req, res) => {
  try {
    const { cat, serie } = req.params;
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    // 1) Dossier de la catégorie
    const catDossier = CAT_DOSSIER[cat] || cat;
    const cheminCat = path.join(RACINE_SERIES, catDossier);
    if (!fs.existsSync(cheminCat)) {
      return res.json([]); // catégorie absente sur le disque
    }

    // 2) Dossier du type (examen par défaut)
    const typeDossier = trouverTypeDossier(cheminCat);
    if (!typeDossier) return res.json([]);

    // 3) Dossier de la série : "Serie N" (avec un espace)
    const serieDossier = `Serie ${serie}`;
    const cheminEcran = path.join(cheminCat, typeDossier, serieDossier, 'Ecran');
    if (!fs.existsSync(cheminEcran)) return res.json([]);

    // 4) Lister les .jpg du dossier Ecran, triés par numéro
    const numeros = fs
      .readdirSync(cheminEcran)
      .filter((f) => f.toLowerCase().endsWith('.jpg'))
      .map((f) => parseInt(f, 10))
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => a - b);

    // Encodage de chaque segment (espaces, arabe, accents)
    const enc = (s) => encodeURIComponent(s);
    const dossierSerieUrl =
      `${baseUrl}/uploads/series/${enc(catDossier)}/${enc(typeDossier)}/${enc(serieDossier)}`;

    // 5) Construire les questions avec les URLs d'images/sons.
    //    Noms de champs = schéma standard du projet.
    const questions = numeros.map((n, i) => ({
      id: i + 1,
      numero: n,
      // Images
      ecran_url: `${dossierSerieUrl}/Ecran/${n}.jpg`,              // scène routière (question)
      question_url: `${dossierSerieUrl}/Question/${n}.jpg`,        // énoncé + choix أ/ب/ج
      ecran_reponse_url: `${dossierSerieUrl}/EcranReponse/${n}.jpg`,
      reponse_url: `${dossierSerieUrl}/Reponse/${n}.jpg`,          // correction (bonne réponse)
      // Sons (dossiers avec espaces)
      son_question_url: `${dossierSerieUrl}/${enc('Son de question')}/${n}.mp3`,
      son_reponse_url: `${dossierSerieUrl}/${enc('Son de reponse')}/${n}.mp3`,
      // Boutons de réponse pour l'UI (le texte réel est dans l'image).
      answers: [
        { key: 'a', label: 'أ' },
        { key: 'b', label: 'ب' },
        { key: 'c', label: 'ج' }
      ]
    }));

    res.json(questions);
  } catch (err) {
    console.error('❌ Erreur GET /examen/:cat/:serie/questions :', err.message);
    res.status(500).json({ erreur: 'Erreur lors du chargement des questions' });
  }
});

module.exports = router;
