// ============================================================
//  Routes de gestion des abonnements
//  Permet à un utilisateur connecté d'activer / renouveler son
//  accès aux séries payantes.
//
//  Toutes ces routes sont PRIVÉES → middleware verifierToken.
//  Le paiement est ici SIMULÉ : il suffira de brancher un vrai
//  prestataire (Flouci, ClicToPay, Stripe...) à l'endroit indiqué.
// ============================================================

const express = require('express');
const router = express.Router();
const db = require('../db/connection');
const { verifierToken } = require('../middlewares/auth');

// ------------------------------------------------------------
//  Catalogue des formules d'abonnement (prix en TND)
//  Modifie librement les durées et les tarifs ici.
// ------------------------------------------------------------
const PLANS = {
  '1_mois':  { libelle: '1 mois',   duree_mois: 1,  montant: 20 },
  '3_mois':  { libelle: '3 mois',   duree_mois: 3,  montant: 50 },
  '12_mois': { libelle: '12 mois',  duree_mois: 12, montant: 150 }
};

/**
 * Ajoute un nombre de mois à une date et retourne la nouvelle date.
 */
function ajouterMois(date, mois) {
  const nouvelle = new Date(date);
  nouvelle.setMonth(nouvelle.getMonth() + mois);
  return nouvelle;
}

/**
 * Indique si un abonnement (date d'expiration) est encore valide.
 */
function estActif(dateExpiration) {
  return dateExpiration && new Date(dateExpiration) > new Date();
}

// ------------------------------------------------------------
//  GET /api/abonnements/plans
//  Liste publique des formules disponibles (utile au frontend)
// ------------------------------------------------------------
router.get('/plans', (req, res) => {
  // On renvoie le catalogue sous forme de tableau
  const plans = Object.entries(PLANS).map(([code, infos]) => ({ code, ...infos }));
  res.json(plans);
});

// ------------------------------------------------------------
//  GET /api/abonnements/statut
//  Retourne l'état d'abonnement de l'utilisateur connecté
// ------------------------------------------------------------
router.get('/statut', verifierToken, async (req, res) => {
  try {
    const [users] = await db.query(
      'SELECT abonnement_actif, abonnement_expire_le FROM utilisateurs WHERE id = ?',
      [req.utilisateur.id]
    );

    if (users.length === 0) {
      return res.status(404).json({ erreur: 'Utilisateur introuvable' });
    }

    const u = users[0];
    const actif = u.abonnement_actif === 1 && estActif(u.abonnement_expire_le);

    res.json({
      abonnement_actif: actif,
      abonnement_expire_le: u.abonnement_expire_le
    });
  } catch (err) {
    console.error('❌ Erreur GET /abonnements/statut :', err.message);
    res.status(500).json({ erreur: "Erreur lors de la récupération du statut" });
  }
});

// ------------------------------------------------------------
//  POST /api/abonnements/activer
//  Active ou renouvelle l'abonnement de l'utilisateur connecté.
//  Corps attendu : { plan: '1_mois' | '3_mois' | '12_mois' }
// ------------------------------------------------------------
router.post('/activer', verifierToken, async (req, res) => {
  // On récupère une connexion dédiée pour faire une transaction
  // (écriture de l'historique + mise à jour de l'utilisateur = atomique)
  const connexion = await db.getConnection();
  try {
    const { plan } = req.body;

    // Vérifier que la formule demandée existe
    const formule = PLANS[plan];
    if (!formule) {
      return res.status(400).json({
        erreur: 'Formule inconnue',
        plans_disponibles: Object.keys(PLANS)
      });
    }

    // ------------------------------------------------------
    //  💳 PAIEMENT (à brancher ici)
    //  Actuellement simulé : on considère le paiement validé.
    //  Pour un vrai paiement : appeler l'API du prestataire,
    //  vérifier la confirmation, puis continuer ci-dessous.
    // ------------------------------------------------------
    const referencePaiement = `SIMU-${Date.now()}`;

    await connexion.beginTransaction();

    // Récupérer l'abonnement actuel de l'utilisateur (pour renouvellement)
    const [users] = await connexion.query(
      'SELECT abonnement_actif, abonnement_expire_le FROM utilisateurs WHERE id = ? FOR UPDATE',
      [req.utilisateur.id]
    );

    if (users.length === 0) {
      await connexion.rollback();
      return res.status(404).json({ erreur: 'Utilisateur introuvable' });
    }

    const u = users[0];

    // Si l'abonnement est encore actif, on prolonge à partir de sa date
    // de fin ; sinon on démarre à partir de maintenant.
    const maintenant = new Date();
    const base = estActif(u.abonnement_expire_le)
      ? new Date(u.abonnement_expire_le)
      : maintenant;

    const dateFin = ajouterMois(base, formule.duree_mois);

    // 1) Enregistrer l'achat dans l'historique
    await connexion.query(
      `INSERT INTO abonnements
         (id_utilisateur, plan, montant, date_debut, date_fin, statut, reference_paiement)
       VALUES (?, ?, ?, ?, ?, 'paye', ?)`,
      [req.utilisateur.id, plan, formule.montant, maintenant, dateFin, referencePaiement]
    );

    // 2) Mettre à jour le statut d'abonnement de l'utilisateur
    await connexion.query(
      'UPDATE utilisateurs SET abonnement_actif = 1, abonnement_expire_le = ? WHERE id = ?',
      [dateFin, req.utilisateur.id]
    );

    await connexion.commit();

    res.status(201).json({
      message: 'Abonnement activé ✅',
      plan: formule.libelle,
      montant: formule.montant,
      abonnement_actif: true,
      abonnement_expire_le: dateFin,
      reference_paiement: referencePaiement
    });
  } catch (err) {
    await connexion.rollback();
    console.error('❌ Erreur POST /abonnements/activer :', err.message);
    res.status(500).json({ erreur: "Erreur lors de l'activation de l'abonnement" });
  } finally {
    // Toujours rendre la connexion au pool
    connexion.release();
  }
});

// ------------------------------------------------------------
//  GET /api/abonnements/historique
//  Liste des abonnements passés de l'utilisateur connecté
// ------------------------------------------------------------
router.get('/historique', verifierToken, async (req, res) => {
  try {
    const [abonnements] = await db.query(
      `SELECT id, plan, montant, date_debut, date_fin, statut, reference_paiement, cree_le
         FROM abonnements
        WHERE id_utilisateur = ?
        ORDER BY cree_le DESC`,
      [req.utilisateur.id]
    );

    res.json(abonnements);
  } catch (err) {
    console.error('❌ Erreur GET /abonnements/historique :', err.message);
    res.status(500).json({ erreur: "Erreur lors de la récupération de l'historique" });
  }
});

module.exports = router;
