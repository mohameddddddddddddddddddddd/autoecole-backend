// ============================================================
//  Routes des cours (images de cours par catégorie)
//  Fichiers : uploads/cours/[DOSSIER]/[numero].jpg
// ============================================================

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const db = require('../db/connection');

// Dossier racine des cours sur le disque (uploads est à la racine du projet,
// soit deux niveaux au-dessus de backend/routes/).
const RACINE_COURS = path.join(__dirname, '..', '..', 'uploads', 'cours');

// Correspondance CODE catégorie -> DOSSIER de cours (variante arabe par défaut).
// Plusieurs catégories peuvent partager le même dossier (AA utilise A).
const CODE_VERS_DOSSIER = {
  A: 'A',
  AA: 'A',
  B: 'B',
  BE: 'B+E',
  C: 'C',
  CE: 'C+E',
  D: 'D',
  DE: 'D+E',
  G: 'D1'
};

/**
 * Construit l'URL absolue d'une page de cours (segment encodé pour gérer
 * les caractères spéciaux comme « + » dans "B+E").
 */
function urlPage(baseUrl, dossier, numero) {
  return `${baseUrl}/uploads/cours/${encodeURIComponent(dossier)}/${numero}.jpg`;
}

/**
 * Récupère le cours (dossier + nb_pages).
 * Le paramètre peut être :
 *   - un CODE catégorie (A, AA, BE...) -> converti en dossier arabe par défaut
 *   - OU directement un NOM DE DOSSIER (B-FR, D1, C+E...) utilisé pour ouvrir
 *     un cours précis (ex. depuis la correction via categorie_cours).
 */
async function trouverCours(codeOuDossier) {
  const dossier = CODE_VERS_DOSSIER[codeOuDossier] || codeOuDossier;

  const [rows] = await db.query(
    'SELECT id, dossier_nom, nb_pages FROM cours WHERE dossier_nom = ? LIMIT 1',
    [dossier]
  );
  if (rows.length === 0) return null;
  return rows[0];
}

// ------------------------------------------------------------
//  GET /api/cours
//  Liste des cours DISTINCTS (par dossier), pour l'admin : sert à cocher
//  les cours auxquels un élève aura accès. La table `cours` ayant des
//  doublons de dossier, on regroupe par dossier_nom.
// ------------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT dossier_nom, MAX(nb_pages) AS nb_pages
         FROM cours
        GROUP BY dossier_nom
        ORDER BY dossier_nom`
    );
    res.json(rows);
  } catch (err) {
    console.error('❌ Erreur GET /cours :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des cours' });
  }
});

// ------------------------------------------------------------
//  GET /api/cours/:codeCategorie
//  Retourne les infos du cours + la liste des URLs des pages.
// ------------------------------------------------------------
router.get('/:codeCategorie', async (req, res) => {
  try {
    const { codeCategorie } = req.params;
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const cours = await trouverCours(codeCategorie);
    if (!cours) {
      return res.status(404).json({ erreur: 'Cours introuvable pour cette catégorie' });
    }

    // Construire la liste des pages : 1.jpg, 2.jpg, ... nb_pages.jpg
    const pages = [];
    for (let n = 1; n <= cours.nb_pages; n++) {
      pages.push(urlPage(baseUrl, cours.dossier_nom, n));
    }

    res.json({
      id: cours.id,
      dossier_nom: cours.dossier_nom,
      nb_pages: cours.nb_pages,
      pages
    });
  } catch (err) {
    console.error('❌ Erreur GET /cours/:codeCategorie :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération du cours' });
  }
});

// ------------------------------------------------------------
//  GET /api/cours/:codeCategorie/page/:numero
//  Retourne l'URL d'une page précise.
// ------------------------------------------------------------
router.get('/:codeCategorie/page/:numero', async (req, res) => {
  try {
    const { codeCategorie, numero } = req.params;
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const cours = await trouverCours(codeCategorie);
    if (!cours) {
      return res.status(404).json({ erreur: 'Cours introuvable pour cette catégorie' });
    }

    const num = parseInt(numero, 10);
    // Vérifier que le numéro de page est valide
    if (Number.isNaN(num) || num < 1 || num > cours.nb_pages) {
      return res.status(404).json({ erreur: 'Page introuvable' });
    }

    res.json({
      url: urlPage(baseUrl, cours.dossier_nom, num),
      numero: num,
      total: cours.nb_pages
    });
  } catch (err) {
    console.error('❌ Erreur GET /cours/:codeCategorie/page/:numero :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération de la page' });
  }
});

// ------------------------------------------------------------
//  GET /api/cours/:codeCategorie/index
//  Retourne le SOMMAIRE du cours, lu depuis le fichier index.txt du dossier.
//  Chaque ligne du fichier est de la forme « Titre-NuméroPage » (le numéro
//  de page est le nombre après le DERNIER tiret).
//  → [ { titre: 'المقدّمة', page: 1 }, … ]
// ------------------------------------------------------------
router.get('/:codeCategorie/index', (req, res) => {
  try {
    const dossier = CODE_VERS_DOSSIER[req.params.codeCategorie] || req.params.codeCategorie;
    const chemin = path.join(RACINE_COURS, dossier, 'index.txt');

    if (!fs.existsSync(chemin)) {
      return res.json([]); // pas de sommaire pour ce cours : liste vide
    }

    // Lecture UTF-8 (titres en arabe/français), sans le BOM éventuel.
    const contenu = fs.readFileSync(chemin, 'utf8').replace(/^﻿/, '');

    const sommaire = contenu
      .split(/\r?\n/)
      .map((ligne) => ligne.trim())
      .filter(Boolean)
      .map((ligne) => {
        // On coupe sur le DERNIER tiret : le titre peut contenir des tirets,
        // mais le numéro de page est toujours le nombre final.
        const m = ligne.match(/^(.*)-\s*(\d+)\s*$/);
        if (!m) return null;
        return { titre: m[1].trim(), page: parseInt(m[2], 10) };
      })
      .filter((e) => e && Number.isInteger(e.page));

    res.json(sommaire);
  } catch (err) {
    console.error('❌ Erreur GET /cours/:codeCategorie/index :', err.message);
    res.json([]); // en cas d'erreur : sommaire vide (non bloquant)
  }
});

// ------------------------------------------------------------
//  GET /api/cours/:codeCategorie/total
//  Nombre de pages (images) réellement présentes sur le disque.
// ------------------------------------------------------------
router.get('/:codeCategorie/total', (req, res) => {
  try {
    // Le paramètre peut être un code (A, BE...) ou directement un dossier (B+E, D1...)
    const dossier = CODE_VERS_DOSSIER[req.params.codeCategorie] || req.params.codeCategorie;
    const dir = path.join(RACINE_COURS, dossier);

    const fichiers = fs.readdirSync(dir);
    const images = fichiers.filter((f) =>
      ['.jpg', '.jpeg', '.png'].includes(path.extname(f).toLowerCase())
    );
    res.json({ total: images.length });
  } catch (err) {
    // Dossier absent / illisible → 0 page (pas d'erreur bloquante)
    res.json({ total: 0 });
  }
});

// ------------------------------------------------------------
//  GET /api/cours/:codeCategorie/video/:page
//  Vérifie si une vidéo existe pour cette page (même nom que l'image).
//  On privilégie .mp4 (lisible nativement par les navigateurs).
// ------------------------------------------------------------
router.get('/:codeCategorie/video/:page', (req, res) => {
  try {
    const dossier = CODE_VERS_DOSSIER[req.params.codeCategorie] || req.params.codeCategorie;
    const { page } = req.params;
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    // .mp4 en premier (compatible navigateur), puis les formats d'origine.
    const extensions = ['.mp4', '.wmv', '.avi', '.mov'];
    for (const ext of extensions) {
      const cheminVideo = path.join(RACINE_COURS, dossier, `${page}${ext}`);
      if (fs.existsSync(cheminVideo)) {
        const url = `${baseUrl}/uploads/cours/${encodeURIComponent(dossier)}/${page}${ext}`;
        return res.json({ existe: true, url });
      }
    }
    res.json({ existe: false });
  } catch (err) {
    res.json({ existe: false });
  }
});

module.exports = router;
