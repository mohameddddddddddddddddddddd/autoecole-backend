// ============================================================
//  Routes d'authentification
//  Inscription + Connexion avec mot de passe haché (bcryptjs)
//  et génération d'un token JWT.
// ============================================================

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db/connection');

// Durée de validité du token (7 jours)
const DUREE_TOKEN = '7d';

/**
 * Génère un token JWT pour un utilisateur donné.
 */
function genererToken(utilisateur) {
  return jwt.sign(
    { id: utilisateur.id, email: utilisateur.email },
    process.env.JWT_SECRET,
    { expiresIn: DUREE_TOKEN }
  );
}

// ------------------------------------------------------------
//  POST /api/auth/inscription
//  Crée un nouvel utilisateur
//  Corps attendu : { nom, prenom, email, mot_de_passe, telephone? }
// ------------------------------------------------------------
router.post('/inscription', async (req, res) => {
  try {
    const { nom, prenom, email, mot_de_passe, telephone } = req.body;

    // Vérification des champs obligatoires
    if (!nom || !email || !mot_de_passe) {
      return res.status(400).json({
        erreur: 'Les champs nom, email et mot de passe sont obligatoires'
      });
    }

    // Vérifier que l'email n'est pas déjà utilisé
    const [existants] = await db.query(
      'SELECT id FROM utilisateurs WHERE email = ?',
      [email]
    );
    if (existants.length > 0) {
      return res.status(409).json({ erreur: 'Cet email est déjà utilisé' });
    }

    // Hachage du mot de passe (10 = niveau de sécurité du salage)
    const motDePasseHache = await bcrypt.hash(mot_de_passe, 10);

    // Insertion du nouvel utilisateur
    const [resultat] = await db.query(
      `INSERT INTO utilisateurs (nom, prenom, email, mot_de_passe, telephone)
       VALUES (?, ?, ?, ?, ?)`,
      [nom, prenom || null, email, motDePasseHache, telephone || null]
    );

    // Construction de l'objet utilisateur (sans le mot de passe)
    // Un nouvel inscrit n'a pas encore d'abonnement actif.
    const utilisateur = {
      id: resultat.insertId,
      nom,
      prenom: prenom || null,
      email,
      telephone: telephone || null,
      abonnement_actif: 0,
      abonnement_expire_le: null
    };

    // Génération du token JWT
    const token = genererToken(utilisateur);

    res.status(201).json({
      message: 'Inscription réussie ✅',
      token,
      utilisateur
    });
  } catch (err) {
    console.error('❌ Erreur POST /auth/inscription :', err.message);
    res.status(500).json({ erreur: "Erreur lors de l'inscription" });
  }
});

// ------------------------------------------------------------
//  POST /api/auth/connexion
//  Authentifie un utilisateur existant
//  Corps attendu : { email, mot_de_passe }
// ------------------------------------------------------------
router.post('/connexion', async (req, res) => {
  try {
    const { email, mot_de_passe } = req.body;

    // Vérification des champs obligatoires
    if (!email || !mot_de_passe) {
      return res.status(400).json({
        erreur: 'Email et mot de passe obligatoires'
      });
    }

    // Recherche de l'utilisateur par son email
    const [utilisateurs] = await db.query(
      'SELECT * FROM utilisateurs WHERE email = ?',
      [email]
    );

    // Message générique pour ne pas révéler si l'email existe ou non
    if (utilisateurs.length === 0) {
      return res.status(401).json({ erreur: 'Email ou mot de passe incorrect' });
    }

    const utilisateur = utilisateurs[0];

    // Comparaison du mot de passe fourni avec le hash stocké
    const motDePasseValide = await bcrypt.compare(mot_de_passe, utilisateur.mot_de_passe);
    if (!motDePasseValide) {
      return res.status(401).json({ erreur: 'Email ou mot de passe incorrect' });
    }

    // Génération du token JWT
    const token = genererToken(utilisateur);

    res.json({
      message: 'Connexion réussie ✅',
      token,
      utilisateur: {
        id: utilisateur.id,
        nom: utilisateur.nom,
        prenom: utilisateur.prenom,
        email: utilisateur.email,
        telephone: utilisateur.telephone,
        abonnement_actif: utilisateur.abonnement_actif,
        abonnement_expire_le: utilisateur.abonnement_expire_le
      }
    });
  } catch (err) {
    console.error('❌ Erreur POST /auth/connexion :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la connexion' });
  }
});

// ------------------------------------------------------------
//  POST /api/auth/verifier-acces
//  Vérifie un CODE D'ACCÈS à 8 chiffres (remis par l'auto-école).
//  Corps attendu : { code: "12345678" }
//
//  Réponses :
//    { valide: true,  utilisateur: {...} }
//    { valide: false, raison: 'INTROUVABLE'|'EXPIRE', message: "..." }
//
//  NB : on répond toujours 200 — c'est le champ `valide` qui compte.
//  Cela simplifie le traitement côté frontend (pas de gestion d'erreur HTTP).
// ------------------------------------------------------------
router.post('/verifier-acces', async (req, res) => {
  try {
    const code = String(req.body.code || '').trim();

    // Le code doit faire exactement 8 chiffres.
    if (!/^\d{8}$/.test(code)) {
      return res.json({
        valide: false,
        raison: 'INTROUVABLE',
        message: 'Le code doit contenir 8 chiffres',
      });
    }

    // Recherche de l'utilisateur porteur de ce code (avec sa catégorie).
    const [utilisateurs] = await db.query(
      `SELECT u.id, u.nom, u.prenom, u.code_acces, u.date_expiration,
              u.abonnement_actif, u.id_categorie, c.code AS code_categorie
         FROM utilisateurs u
         LEFT JOIN categories c ON c.id = u.id_categorie
        WHERE u.code_acces = ?`,
      [code]
    );

    if (utilisateurs.length === 0) {
      return res.json({
        valide: false,
        raison: 'INTROUVABLE',
        message: 'Code invalide',
      });
    }

    const utilisateur = utilisateurs[0];

    // L'accès est-il encore valide ? (date d'expiration dans le futur
    // ET abonnement non désactivé manuellement par l'admin)
    const expire =
      !utilisateur.date_expiration ||
      new Date(utilisateur.date_expiration) < new Date();

    if (expire || !utilisateur.abonnement_actif) {
      return res.json({
        valide: false,
        raison: 'EXPIRE',
        message: 'Code expiré',
      });
    }

    // Types de série auxquels cet élève a droit (cases cochées par l'admin).
    // Le frontend s'en sert pour verrouiller les types non autorisés.
    const [types] = await db.query(
      'SELECT id_type_serie FROM acces_utilisateur WHERE id_utilisateur = ?',
      [utilisateur.id]
    );

    // Cours (دروس) autorisés, par nom de dossier ('A', 'B-FR'…).
    // Le lecteur de cours s'en sert pour bloquer les cours non autorisés.
    const [cours] = await db.query(
      'SELECT dossier_cours FROM acces_cours_utilisateur WHERE id_utilisateur = ?',
      [utilisateur.id]
    );

    // Accès accordé : on horodate la connexion (visible dans les stats admin).
    await db.query(
      'UPDATE utilisateurs SET derniere_connexion = NOW() WHERE id = ?',
      [utilisateur.id]
    );

    res.json({
      valide: true,
      utilisateur: {
        ...utilisateur,
        types_autorises: types.map((t) => t.id_type_serie),
        cours_autorises: cours.map((c) => c.dossier_cours),
      },
    });
  } catch (err) {
    console.error('❌ Erreur POST /auth/verifier-acces :', err.message);
    res.status(500).json({ valide: false, message: 'Erreur serveur' });
  }
});

module.exports = router;
