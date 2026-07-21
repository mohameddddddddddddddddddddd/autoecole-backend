// ============================================================
//  Middlewares d'authentification JWT
//  - verifierToken   : accès STRICT (rejette si pas de token valide)
//  - tokenOptionnel  : lit le token s'il existe, sans bloquer sinon
//
//  Le token doit être envoyé dans l'en-tête HTTP :
//     Authorization: Bearer <token>
// ============================================================

const jwt = require('jsonwebtoken');

/**
 * Extrait le token JWT de l'en-tête "Authorization: Bearer <token>".
 * Retourne null si absent.
 */
function extraireToken(req) {
  const entete = req.headers.authorization || '';
  if (entete.startsWith('Bearer ')) {
    return entete.slice(7); // on enlève le préfixe "Bearer "
  }
  return null;
}

/**
 * Middleware STRICT : exige un token valide.
 * En cas de succès, ajoute req.utilisateur = { id, email }.
 * À utiliser pour les routes 100 % privées (profil, favoris...).
 */
function verifierToken(req, res, next) {
  const token = extraireToken(req);

  if (!token) {
    return res.status(401).json({ erreur: 'Accès refusé : token manquant. Connecte-toi.' });
  }

  try {
    // Vérifie la signature et l'expiration du token
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.utilisateur = payload; // { id, email }
    next();
  } catch (err) {
    return res.status(401).json({ erreur: 'Token invalide ou expiré' });
  }
}

/**
 * Middleware OPTIONNEL : ne bloque jamais.
 * - Si un token valide est présent : req.utilisateur = { id, email }
 * - Sinon : req.utilisateur = null
 * À utiliser sur les routes accessibles aux visiteurs ET aux membres,
 * où le contenu dépend de la connexion (ex : séries gratuites/payantes).
 */
function tokenOptionnel(req, res, next) {
  const token = extraireToken(req);

  if (!token) {
    req.utilisateur = null;
    return next();
  }

  try {
    req.utilisateur = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    // Token présent mais invalide/expiré → traité comme un visiteur
    req.utilisateur = null;
  }
  next();
}

module.exports = { verifierToken, tokenOptionnel };
