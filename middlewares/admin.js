// ============================================================
//  Sécurité de l'espace admin
//
//  Fonctionnement :
//   1) L'admin envoie son mot de passe à POST /api/admin/login
//   2) Le serveur lui renvoie un TOKEN signé (JWT, valable 12 h)
//   3) Le frontend renvoie ce token sur chaque requête admin :
//         Authorization: Bearer <token>
//
//  Le token est SIGNÉ avec JWT_SECRET : il ne peut donc pas être
//  fabriqué depuis le navigateur (contrairement à un simple base64).
//  Le mot de passe, lui, ne transite qu'une fois et n'est jamais stocké
//  côté client.
// ============================================================

const jwt = require('jsonwebtoken');

// Durée de validité du token admin.
const DUREE_TOKEN_ADMIN = '12h';

/**
 * Génère le token admin renvoyé après une connexion réussie.
 */
function genererTokenAdmin() {
  return jwt.sign({ role: 'admin' }, process.env.JWT_SECRET, {
    expiresIn: DUREE_TOKEN_ADMIN,
  });
}

/**
 * Le mot de passe fourni est-il le bon ?
 */
function motDePasseAdminValide(motDePasse) {
  const attendu = process.env.ADMIN_PASSWORD;
  if (!attendu) {
    console.error('❌ ADMIN_PASSWORD absent du fichier .env');
    return false;
  }
  return motDePasse === attendu;
}

/**
 * Middleware : exige un token admin valide.
 * Rejette toute requête sans token, avec un token invalide/expiré, ou
 * avec un token d'ÉLÈVE (rôle différent de 'admin').
 */
function verifierAdmin(req, res, next) {
  const entete = req.headers.authorization || '';

  if (!entete.startsWith('Bearer ')) {
    return res.status(401).json({ erreur: 'Accès admin refusé : token manquant' });
  }

  try {
    const payload = jwt.verify(entete.slice(7), process.env.JWT_SECRET);

    // Un token d'élève ne doit PAS ouvrir l'espace admin.
    if (payload.role !== 'admin') {
      return res.status(403).json({ erreur: 'Accès admin refusé' });
    }

    req.admin = payload;
    next();
  } catch (err) {
    return res.status(401).json({ erreur: 'Token admin invalide ou expiré' });
  }
}

module.exports = { verifierAdmin, genererTokenAdmin, motDePasseAdminValide };
