// ============================================================
//  Middlewares de contrôle d'accès aux séries payantes
//
//  Règle métier :
//    - Série GRATUITE (est_gratuit = 1) → accès libre pour tous
//    - Série PAYANTE  (est_gratuit = 0) → il faut :
//         1) être connecté (token valide)
//         2) avoir un abonnement actif et non expiré
//
//  À utiliser APRÈS le middleware "tokenOptionnel" (qui renseigne
//  req.utilisateur pour les visiteurs connectés sans les bloquer).
// ============================================================

const db = require('../db/connection');

/**
 * Vérifie que l'utilisateur (req.utilisateur) possède un abonnement
 * actif et non expiré. Retourne true/false.
 */
async function abonnementValide(idUtilisateur) {
  const [users] = await db.query(
    'SELECT abonnement_actif, abonnement_expire_le FROM utilisateurs WHERE id = ?',
    [idUtilisateur]
  );

  if (users.length === 0) return false;

  const u = users[0];
  const dateExpiration = u.abonnement_expire_le ? new Date(u.abonnement_expire_le) : null;

  // Abonnement valide si actif ET (pas de date d'expiration OU date future)
  return u.abonnement_actif === 1 && (!dateExpiration || dateExpiration > new Date());
}

/**
 * Autorise l'accès en fonction du caractère gratuit/payant d'une série.
 * @param {number} idSerie - identifiant de la série concernée
 * @returns true si accès autorisé, sinon envoie la réponse d'erreur.
 */
async function controlerAcces(req, res, idSerie) {
  // Récupérer le statut gratuit/payant de la série
  const [series] = await db.query(
    'SELECT est_gratuit FROM series WHERE id = ?',
    [idSerie]
  );

  if (series.length === 0) {
    res.status(404).json({ erreur: 'Série introuvable' });
    return false;
  }

  // Série gratuite → accès libre
  if (series[0].est_gratuit === 1) {
    return true;
  }

  // Série payante → utilisateur connecté obligatoire
  if (!req.utilisateur) {
    res.status(401).json({
      erreur: 'Cette série est réservée aux membres. Connecte-toi pour y accéder.'
    });
    return false;
  }

  // Vérifier l'abonnement de l'utilisateur connecté
  const valide = await abonnementValide(req.utilisateur.id);
  if (!valide) {
    res.status(403).json({
      erreur: 'Abonnement requis pour accéder à cette série payante.'
    });
    return false;
  }

  return true;
}

/**
 * Middleware : protège une route où la série est identifiée par
 * req.params.id (ex : /api/series/:id/questions).
 */
async function verifierAccesSerie(req, res, next) {
  try {
    const autorise = await controlerAcces(req, res, req.params.id);
    if (autorise) next();
  } catch (err) {
    console.error('❌ Erreur verifierAccesSerie :', err.message);
    res.status(500).json({ erreur: "Erreur lors de la vérification des droits d'accès" });
  }
}

/**
 * Middleware : protège une route où l'on part de l'ID d'une question
 * (ex : /api/questions/:id) et où il faut d'abord retrouver sa série.
 */
async function verifierAccesQuestion(req, res, next) {
  try {
    // Retrouver la série à laquelle appartient la question
    const [questions] = await db.query(
      'SELECT id_serie FROM questions WHERE id = ?',
      [req.params.id]
    );

    if (questions.length === 0) {
      return res.status(404).json({ erreur: 'Question introuvable' });
    }

    const autorise = await controlerAcces(req, res, questions[0].id_serie);
    if (autorise) next();
  } catch (err) {
    console.error('❌ Erreur verifierAccesQuestion :', err.message);
    res.status(500).json({ erreur: "Erreur lors de la vérification des droits d'accès" });
  }
}

module.exports = { verifierAccesSerie, verifierAccesQuestion };
