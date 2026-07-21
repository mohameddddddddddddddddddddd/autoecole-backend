// ============================================================
//  Routes des RÉSULTATS d'examen
//
//  Montées sur /api dans server.js :
//    POST /api/resultats/sauvegarder            → fin d'examen
//    GET  /api/utilisateurs/:id/series-status   → couleur des cartes de séries
// ============================================================

const express = require('express');
const router = express.Router();
const db = require('../db/connection');

// ------------------------------------------------------------
//  POST /api/resultats/sauvegarder
//  Appelée à la FIN d'un examen. Écrit dans DEUX tables :
//   - resultats       : le détail des réponses (JSON)
//   - sessions_examen : la session (durée, score, réussite) → stats admin
//
//  Corps attendu :
//  {
//    id_utilisateur: 1,       // null si série gratuite sans code → on n'enregistre rien
//    id_serie: 5,
//    score: 26,
//    est_reussi: true,
//    duree_minutes: 12,
//    date_debut: "2026-07-11T10:00:00.000Z",   // optionnel
//    reponses: { ... }                          // optionnel
//  }
// ------------------------------------------------------------
router.post('/resultats/sauvegarder', async (req, res) => {
  try {
    const {
      id_utilisateur,
      id_serie,
      score,
      est_reussi,
      duree_minutes,
      date_debut,
      reponses,
    } = req.body;

    // Sans utilisateur identifié (visiteur sur la série gratuite), il n'y a
    // rien à rattacher : on répond OK sans rien écrire en base.
    if (!id_utilisateur) {
      return res.json({ enregistre: false, message: 'Aucun utilisateur connecté' });
    }
    if (!id_serie) {
      return res.status(400).json({ erreur: 'id_serie est obligatoire' });
    }

    // Dates : début fourni par le frontend (horodaté au chargement de l'examen),
    // fin = maintenant. Si le début est absent/invalide, on retombe sur maintenant.
    const debut = date_debut ? new Date(date_debut) : new Date();
    const fin = new Date();
    const debutValide = Number.isNaN(debut.getTime()) ? fin : debut;

    // Format DATETIME MySQL ('YYYY-MM-DD HH:MM:SS') en heure LOCALE du serveur.
    // (toISOString() donnerait de l'UTC, décalé par rapport au NOW() de MySQL
    //  utilisé pour `derniere_connexion` → dates incohérentes dans les stats.)
    const enDateTime = (d) => {
      const p = (n) => String(n).padStart(2, '0');
      return (
        `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
        `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
      );
    };

    // 1) Détail des réponses
    await db.query(
      `INSERT INTO resultats (id_utilisateur, id_serie, score, reponses)
       VALUES (?, ?, ?, ?)`,
      [id_utilisateur, id_serie, score || 0, JSON.stringify(reponses || {})]
    );

    // 2) Session d'examen (base des statistiques)
    const [resultat] = await db.query(
      `INSERT INTO sessions_examen
         (id_utilisateur, id_serie, date_debut, date_fin, duree_minutes, score, est_reussi)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id_utilisateur,
        id_serie,
        enDateTime(debutValide),
        enDateTime(fin),
        duree_minutes || 0,
        score || 0,
        est_reussi ? 1 : 0,
      ]
    );

    res.status(201).json({ enregistre: true, id_session: resultat.insertId });
  } catch (err) {
    console.error('❌ Erreur POST /resultats/sauvegarder :', err.message);
    res.status(500).json({ erreur: "Erreur lors de l'enregistrement du résultat" });
  }
});

// ------------------------------------------------------------
//  GET /api/utilisateurs/:id/series-status
//  Renvoie, pour chaque série DÉJÀ TENTÉE par cet utilisateur, son
//  DERNIER résultat. Sert à colorer les cartes (vert = réussi, rouge = échoué).
//  Les séries jamais tentées ne sont tout simplement pas dans la liste.
//
//  → [ { id_serie: 1, score: 28, est_reussi: 1, date_fin: "..." }, ... ]
// ------------------------------------------------------------
router.get('/utilisateurs/:id/series-status', async (req, res) => {
  try {
    // Pour chaque série, on ne garde que la session la plus récente :
    // jointure sur le MAX(id) par série (l'id est croissant → dernier passage).
    const [lignes] = await db.query(
      `SELECT s.id_serie, s.score, s.est_reussi, s.date_fin
       FROM sessions_examen s
       INNER JOIN (
         SELECT id_serie, MAX(id) AS dernier_id
         FROM sessions_examen
         WHERE id_utilisateur = ?
         GROUP BY id_serie
       ) d ON d.dernier_id = s.id
       ORDER BY s.id_serie`,
      [req.params.id]
    );

    res.json(lignes);
  } catch (err) {
    console.error('❌ Erreur GET /utilisateurs/:id/series-status :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des statuts' });
  }
});

module.exports = router;
