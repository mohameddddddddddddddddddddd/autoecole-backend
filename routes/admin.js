// ============================================================
//  Routes d'administration des ACCÈS (codes à 8 chiffres)
//  Toutes protégées par le mot de passe admin (en-tête x-admin-password).
//
//  Montées sur /api/admin dans server.js :
//    POST   /api/admin/login                  → vérifier le mot de passe
//    GET    /api/admin/utilisateurs           → liste + stats résumées
//    POST   /api/admin/utilisateurs           → créer un accès
//    GET    /api/admin/utilisateurs/:id/stats → stats détaillées
//    PUT    /api/admin/utilisateurs/:id       → modifier (date, code, activation)
//    DELETE /api/admin/utilisateurs/:id       → supprimer
// ============================================================

const express = require('express');
const router = express.Router();
const db = require('../db/connection');
const {
  verifierAdmin,
  genererTokenAdmin,
  motDePasseAdminValide,
} = require('../middlewares/admin');

// ------------------------------------------------------------
//  POST /api/admin/login
//  Corps : { motDePasse: "..." }
//  → { valide: true, token: "..." }  ou  { valide: false, message: "..." }
//
//  ⚠️ Cette route est PUBLIQUE (elle est placée AVANT la protection
//     ci-dessous) : c'est elle qui délivre le token admin.
// ------------------------------------------------------------
router.post('/login', (req, res) => {
  const { motDePasse } = req.body;

  if (!motDePasseAdminValide(motDePasse)) {
    // On répond 200 avec valide:false pour simplifier le traitement côté front.
    return res.json({ valide: false, message: 'Mot de passe incorrect' });
  }

  res.json({ valide: true, token: genererTokenAdmin() });
});

// ------------------------------------------------------------
//  À partir d'ici, TOUTES les routes exigent un token admin valide.
// ------------------------------------------------------------
router.use(verifierAdmin);

/**
 * Normalise la date d'expiration envoyée par le formulaire admin.
 * Le <input type="date"> envoie « 2026-12-31 » (sans heure) : tel quel, MySQL
 * l'interprète à 00:00:00, donc l'accès serait déjà expiré LE JOUR MÊME.
 * → on le fait expirer à la FIN de la journée indiquée.
 */
function normaliserDateExpiration(date) {
  const valeur = String(date).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) {
    return `${valeur} 23:59:59`;
  }
  return valeur;
}

/**
 * Remplace la liste des TYPES DE SÉRIE autorisés pour un élève.
 * On efface tout puis on réinsère : c'est la façon la plus simple de rester
 * cohérent quand l'admin coche/décoche des cases dans le formulaire.
 *
 * @param {number} idUtilisateur
 * @param {number[]} idsTypes - ids des types cochés (tableau éventuellement vide)
 */
async function remplacerTypesAutorises(idUtilisateur, idsTypes) {
  await db.query('DELETE FROM acces_utilisateur WHERE id_utilisateur = ?', [idUtilisateur]);

  // On ignore les valeurs non numériques et les doublons éventuels.
  const ids = [...new Set((idsTypes || []).map(Number).filter(Number.isInteger))];
  if (ids.length === 0) return;

  // Une seule requête (INSERT multi-lignes) plutôt qu'une boucle de requêtes.
  await db.query(
    `INSERT INTO acces_utilisateur (id_utilisateur, id_type_serie) VALUES ${ids
      .map(() => '(?, ?)')
      .join(', ')}`,
    ids.flatMap((idType) => [idUtilisateur, idType])
  );
}

/**
 * Vérifie que les types cochés appartiennent bien à la catégorie choisie.
 * @returns {Promise<string|null>} un message d'erreur, ou null si tout va bien
 */
async function verifierTypesDeLaCategorie(idCategorie, idsTypes) {
  const ids = [...new Set((idsTypes || []).map(Number).filter(Number.isInteger))];
  if (ids.length === 0) return null; // aucun type coché : rien à vérifier

  if (!idCategorie) {
    return 'Il faut choisir une catégorie avant de cocher des types';
  }

  const [lignes] = await db.query(
    `SELECT id FROM types_serie
      WHERE id_categorie = ? AND id IN (${ids.map(() => '?').join(', ')})`,
    [idCategorie, ...ids]
  );

  if (lignes.length !== ids.length) {
    return "Un des types cochés n'appartient pas à la catégorie choisie";
  }
  return null;
}

/**
 * Remplace la liste des COURS autorisés (par nom de dossier) pour un élève.
 * Comme pour les types : on efface tout puis on réinsère.
 * @param {number} idUtilisateur
 * @param {string[]} dossiers - dossiers de cours cochés (ex : ['A','B-FR'])
 */
async function remplacerCoursAutorises(idUtilisateur, dossiers) {
  await db.query('DELETE FROM acces_cours_utilisateur WHERE id_utilisateur = ?', [idUtilisateur]);

  // On ignore les valeurs vides et les doublons éventuels.
  const liste = [...new Set((dossiers || []).map((d) => String(d).trim()).filter(Boolean))];
  if (liste.length === 0) return;

  await db.query(
    `INSERT INTO acces_cours_utilisateur (id_utilisateur, dossier_cours) VALUES ${liste
      .map(() => '(?, ?)')
      .join(', ')}`,
    liste.flatMap((d) => [idUtilisateur, d])
  );
}

/**
 * Cours autorisés de plusieurs élèves, en UNE requête.
 * @param {number[]} idsUtilisateurs
 * @returns {Promise<Map<number, string[]>>}  id → liste de dossiers
 */
async function coursAutorisesParUtilisateur(idsUtilisateurs) {
  const map = new Map();
  if (idsUtilisateurs.length === 0) return map;

  const [lignes] = await db.query(
    `SELECT id_utilisateur, dossier_cours
       FROM acces_cours_utilisateur
      WHERE id_utilisateur IN (${idsUtilisateurs.map(() => '?').join(', ')})
      ORDER BY dossier_cours`,
    idsUtilisateurs
  );
  for (const l of lignes) {
    if (!map.has(l.id_utilisateur)) map.set(l.id_utilisateur, []);
    map.get(l.id_utilisateur).push(l.dossier_cours);
  }
  return map;
}

/**
 * Types autorisés de plusieurs élèves, en UNE requête.
 * @param {number[]} idsUtilisateurs
 * @returns {Promise<Map<number, {ids:number[], noms:string[]}>>}
 */
async function typesAutorisesParUtilisateur(idsUtilisateurs) {
  const map = new Map();
  if (idsUtilisateurs.length === 0) return map;

  const [lignes] = await db.query(
    `SELECT a.id_utilisateur, a.id_type_serie, t.nom
       FROM acces_utilisateur a
       JOIN types_serie t ON t.id = a.id_type_serie
      WHERE a.id_utilisateur IN (${idsUtilisateurs.map(() => '?').join(', ')})
      ORDER BY t.id`,
    idsUtilisateurs
  );

  for (const l of lignes) {
    if (!map.has(l.id_utilisateur)) map.set(l.id_utilisateur, { ids: [], noms: [] });
    const entree = map.get(l.id_utilisateur);
    entree.ids.push(l.id_type_serie);
    entree.noms.push(l.nom);
  }
  return map;
}

/**
 * Génère un code d'accès à 8 chiffres qui n'existe pas déjà en base.
 * (Utilisé quand l'admin laisse le champ « code » vide.)
 */
async function genererCodeUnique() {
  // 20 essais max : largement suffisant (10 millions de combinaisons).
  for (let i = 0; i < 20; i++) {
    const code = String(Math.floor(10000000 + Math.random() * 90000000));
    const [existants] = await db.query(
      'SELECT id FROM utilisateurs WHERE code_acces = ?',
      [code]
    );
    if (existants.length === 0) return code;
  }
  throw new Error('IMPOSSIBLE_DE_GENERER_UN_CODE');
}

// ------------------------------------------------------------
//  GET /api/admin/utilisateurs
//  Liste tous les accès avec leurs statistiques résumées :
//  nombre d'examens passés et nombre total de minutes.
// ------------------------------------------------------------
router.get('/utilisateurs', async (req, res) => {
  try {
    // ⚠️ On ne joint PAS `acces_utilisateur` ici : ajouter une seconde table
    // « 1 → N » au GROUP BY multiplierait les lignes de sessions et gonflerait
    // nb_examens / minutes_totales. Les types sont chargés juste après.
    const [utilisateurs] = await db.query(`
      SELECT
        u.id,
        u.nom,
        u.prenom,
        u.code_acces,
        u.date_expiration,
        u.abonnement_actif,
        u.derniere_connexion,
        u.id_categorie,
        c.code                            AS code_categorie,
        COUNT(s.id)                       AS nb_examens,
        COALESCE(SUM(s.duree_minutes), 0) AS minutes_totales,
        COALESCE(SUM(s.est_reussi), 0)    AS nb_reussis
      FROM utilisateurs u
      LEFT JOIN categories c       ON c.id = u.id_categorie
      LEFT JOIN sessions_examen s  ON s.id_utilisateur = u.id
      WHERE u.code_acces IS NOT NULL
      GROUP BY u.id
      ORDER BY u.id DESC
    `);

    // Types + cours autorisés de tous ces élèves, en deux requêtes groupées.
    const ids = utilisateurs.map((u) => u.id);
    const parUtilisateur = await typesAutorisesParUtilisateur(ids);
    const coursParUtilisateur = await coursAutorisesParUtilisateur(ids);

    res.json(
      utilisateurs.map((u) => {
        const types = parUtilisateur.get(u.id) || { ids: [], noms: [] };
        const cours = coursParUtilisateur.get(u.id) || [];
        return {
          ...u,
          types_autorises: types.ids,
          types_autorises_noms: types.noms.join(', '),
          cours_autorises: cours,
          cours_autorises_noms: cours.join(', '),
        };
      })
    );
  } catch (err) {
    console.error('❌ Erreur GET /admin/utilisateurs :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des accès' });
  }
});

// ------------------------------------------------------------
//  POST /api/admin/utilisateurs
//  Crée un accès. Corps : { nom, prenom, code_acces?, date_expiration }
//  Le code est généré automatiquement s'il n'est pas fourni.
// ------------------------------------------------------------
router.post('/utilisateurs', async (req, res) => {
  try {
    const { nom, prenom, date_expiration, id_categorie, types_autorises, cours_autorises } =
      req.body;
    let { code_acces } = req.body;

    // Validation des champs obligatoires
    if (!nom || !prenom) {
      return res.status(400).json({ erreur: 'Le nom et le prénom sont obligatoires' });
    }
    if (!date_expiration) {
      return res.status(400).json({ erreur: "La date d'expiration est obligatoire" });
    }

    // Les types cochés doivent tous appartenir à la catégorie choisie :
    // sinon un élève de la catégorie B pourrait recevoir un type de la C.
    const erreurTypes = await verifierTypesDeLaCategorie(id_categorie, types_autorises);
    if (erreurTypes) {
      return res.status(400).json({ erreur: erreurTypes });
    }

    // Code fourni : il doit faire exactement 8 chiffres. Sinon on en génère un.
    if (code_acces) {
      if (!/^\d{8}$/.test(String(code_acces))) {
        return res.status(400).json({ erreur: 'Le code doit contenir exactement 8 chiffres' });
      }
      const [existants] = await db.query(
        'SELECT id FROM utilisateurs WHERE code_acces = ?',
        [code_acces]
      );
      if (existants.length > 0) {
        return res.status(409).json({ erreur: 'CODE_DEJA_UTILISE' });
      }
    } else {
      code_acces = await genererCodeUnique();
    }

    // L'accès reste valable jusqu'à la fin de la journée choisie.
    const expiration = normaliserDateExpiration(date_expiration);

    // Insertion. On renseigne aussi abonnement_actif / abonnement_expire_le
    // pour rester cohérent avec le middleware d'accès existant (acces.js).
    const [resultat] = await db.query(
      `INSERT INTO utilisateurs
         (nom, prenom, code_acces, date_expiration, abonnement_actif, abonnement_expire_le,
          id_categorie)
       VALUES (?, ?, ?, ?, TRUE, ?, ?)`,
      [nom, prenom, code_acces, expiration, expiration, id_categorie || null]
    );

    // Types de série + cours auxquels l'élève aura accès (cases cochées).
    await remplacerTypesAutorises(resultat.insertId, types_autorises);
    await remplacerCoursAutorises(resultat.insertId, cours_autorises);

    res.status(201).json({
      id: resultat.insertId,
      nom,
      prenom,
      code_acces,
      date_expiration: expiration,
      abonnement_actif: 1,
      id_categorie: id_categorie || null,
      types_autorises: types_autorises || [],
      cours_autorises: cours_autorises || [],
    });
  } catch (err) {
    console.error('❌ Erreur POST /admin/utilisateurs :', err.message);
    res.status(500).json({ erreur: "Erreur lors de la création de l'accès" });
  }
});

// ------------------------------------------------------------
//  GET /api/admin/utilisateurs/:id/stats
//  Statistiques détaillées d'un utilisateur :
//  séries testées / réussies / échouées, heures totales, dernière
//  connexion et le détail de chaque session d'examen.
// ------------------------------------------------------------
router.get('/utilisateurs/:id/stats', async (req, res) => {
  try {
    const { id } = req.params;

    // L'utilisateur existe-t-il ?
    const [utilisateurs] = await db.query(
      `SELECT id, nom, prenom, code_acces, date_expiration, derniere_connexion
       FROM utilisateurs WHERE id = ?`,
      [id]
    );
    if (utilisateurs.length === 0) {
      return res.status(404).json({ erreur: 'Utilisateur introuvable' });
    }

    // Toutes ses sessions d'examen (la plus récente d'abord),
    // avec le numéro de la série pour un affichage lisible.
    const [sessions] = await db.query(
      `SELECT
         s.id,
         s.id_serie,
         se.numero        AS numero_serie,
         s.date_debut,
         s.date_fin,
         s.duree_minutes,
         s.score,
         s.est_reussi
       FROM sessions_examen s
       LEFT JOIN series se ON se.id = s.id_serie
       WHERE s.id_utilisateur = ?
       ORDER BY s.date_debut DESC`,
      [id]
    );

    // Agrégats calculés en JS (peu de lignes → inutile de refaire un GROUP BY).
    const nbReussies = sessions.filter((s) => s.est_reussi).length;
    const minutesTotales = sessions.reduce((n, s) => n + (s.duree_minutes || 0), 0);

    res.json({
      utilisateur: utilisateurs[0],
      nb_series_testees: sessions.length,
      // Séries DISTINCTES testées (une série retentée ne compte qu'une fois)
      nb_series_distinctes: new Set(sessions.map((s) => s.id_serie)).size,
      nb_series_reussies: nbReussies,
      nb_series_echouees: sessions.length - nbReussies,
      minutes_totales: minutesTotales,
      heures_totales: Math.round((minutesTotales / 60) * 10) / 10, // 1 décimale
      derniere_connexion: utilisateurs[0].derniere_connexion,
      sessions,
    });
  } catch (err) {
    console.error('❌ Erreur GET /admin/utilisateurs/:id/stats :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la récupération des statistiques' });
  }
});

// ------------------------------------------------------------
//  PUT /api/admin/utilisateurs/:id
//  Modifie un accès : nom, prénom, code, date d'expiration, activation.
//  Seuls les champs présents dans le corps sont modifiés.
// ------------------------------------------------------------
router.put('/utilisateurs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      nom,
      prenom,
      code_acces,
      date_expiration,
      abonnement_actif,
      id_categorie,
      types_autorises,
      cours_autorises,
    } = req.body;

    // L'utilisateur existe-t-il ? (et quelle est sa catégorie actuelle ?)
    const [actuels] = await db.query(
      'SELECT id_categorie FROM utilisateurs WHERE id = ?',
      [id]
    );
    if (actuels.length === 0) {
      return res.status(404).json({ erreur: 'Utilisateur introuvable' });
    }

    // Catégorie de référence pour valider les types : la nouvelle si elle est
    // fournie, sinon celle déjà enregistrée.
    const categorieEffective =
      id_categorie !== undefined ? id_categorie : actuels[0].id_categorie;

    if (types_autorises !== undefined) {
      const erreurTypes = await verifierTypesDeLaCategorie(categorieEffective, types_autorises);
      if (erreurTypes) {
        return res.status(400).json({ erreur: erreurTypes });
      }
    }

    // Construction dynamique du SET : on ne touche qu'aux champs fournis.
    const champs = [];
    const valeurs = [];

    if (nom !== undefined) {
      champs.push('nom = ?');
      valeurs.push(nom);
    }
    if (prenom !== undefined) {
      champs.push('prenom = ?');
      valeurs.push(prenom);
    }
    if (code_acces !== undefined) {
      if (!/^\d{8}$/.test(String(code_acces))) {
        return res.status(400).json({ erreur: 'Le code doit contenir exactement 8 chiffres' });
      }
      // Unicité du code (en excluant l'utilisateur courant).
      const [existants] = await db.query(
        'SELECT id FROM utilisateurs WHERE code_acces = ? AND id <> ?',
        [code_acces, id]
      );
      if (existants.length > 0) {
        return res.status(409).json({ erreur: 'CODE_DEJA_UTILISE' });
      }
      champs.push('code_acces = ?');
      valeurs.push(code_acces);
    }
    if (date_expiration !== undefined) {
      // Fin de journée + les deux colonnes de date restent synchronisées.
      const expiration = normaliserDateExpiration(date_expiration);
      champs.push('date_expiration = ?', 'abonnement_expire_le = ?');
      valeurs.push(expiration, expiration);
    }
    if (abonnement_actif !== undefined) {
      champs.push('abonnement_actif = ?');
      valeurs.push(abonnement_actif ? 1 : 0);
    }
    if (id_categorie !== undefined) {
      champs.push('id_categorie = ?');
      valeurs.push(id_categorie || null);
    }

    // Modifier UNIQUEMENT les cases cochées (types ou cours) est un cas valable :
    // on n'exige un champ dans le SET que si rien d'autre ne change non plus.
    if (champs.length === 0 && types_autorises === undefined && cours_autorises === undefined) {
      return res.status(400).json({ erreur: 'Aucun champ à modifier' });
    }

    if (champs.length > 0) {
      valeurs.push(id);
      await db.query(`UPDATE utilisateurs SET ${champs.join(', ')} WHERE id = ?`, valeurs);
    }

    if (types_autorises !== undefined) {
      await remplacerTypesAutorises(Number(id), types_autorises);
    }
    if (cours_autorises !== undefined) {
      await remplacerCoursAutorises(Number(id), cours_autorises);
    }

    // On renvoie l'utilisateur à jour, avec sa catégorie, ses types et ses cours.
    const [lignes] = await db.query(
      `SELECT u.id, u.nom, u.prenom, u.code_acces, u.date_expiration,
              u.abonnement_actif, u.id_categorie, c.code AS code_categorie
         FROM utilisateurs u
         LEFT JOIN categories c ON c.id = u.id_categorie
        WHERE u.id = ?`,
      [id]
    );

    const types = (await typesAutorisesParUtilisateur([Number(id)])).get(Number(id)) || {
      ids: [],
      noms: [],
    };
    const cours = (await coursAutorisesParUtilisateur([Number(id)])).get(Number(id)) || [];

    res.json({
      ...lignes[0],
      types_autorises: types.ids,
      types_autorises_noms: types.noms.join(', '),
      cours_autorises: cours,
      cours_autorises_noms: cours.join(', '),
    });
  } catch (err) {
    console.error('❌ Erreur PUT /admin/utilisateurs/:id :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la modification' });
  }
});

// ------------------------------------------------------------
//  DELETE /api/admin/utilisateurs/:id
//  Supprime l'accès. Les sessions et résultats liés partent en cascade
//  (ON DELETE CASCADE défini dans la migration).
// ------------------------------------------------------------
router.delete('/utilisateurs/:id', async (req, res) => {
  try {
    const [resultat] = await db.query('DELETE FROM utilisateurs WHERE id = ?', [
      req.params.id,
    ]);

    if (resultat.affectedRows === 0) {
      return res.status(404).json({ erreur: 'Utilisateur introuvable' });
    }

    res.json({ message: 'Accès supprimé ✅' });
  } catch (err) {
    console.error('❌ Erreur DELETE /admin/utilisateurs/:id :', err.message);
    res.status(500).json({ erreur: 'Erreur lors de la suppression' });
  }
});

module.exports = router;
