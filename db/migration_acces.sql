-- ============================================================
--  MIGRATION : accès payant par code + suivi des sessions d'examen
--  ⚠️  NON destructif : à exécuter sur la base EXISTANTE.
--
--  Exécution :
--    cd backend
--    mysql -u root --default-character-set=utf8mb4 autoecole_db < db/migration_acces.sql
--  (ou copier/coller dans l'onglet SQL de phpMyAdmin, base autoecole_db)
-- ============================================================

USE autoecole_db;

-- ------------------------------------------------------------
--  1) Nouvelles colonnes sur `utilisateurs`
--     code_acces      : le code à 8 chiffres remis par l'auto-école
--     date_expiration : date/heure de fin de validité de l'accès
--     (abonnement_actif existe déjà dans le schéma actuel)
-- ------------------------------------------------------------
ALTER TABLE utilisateurs
  ADD COLUMN code_acces VARCHAR(8) UNIQUE DEFAULT NULL,
  ADD COLUMN date_expiration DATETIME DEFAULT NULL,
  ADD COLUMN derniere_connexion DATETIME DEFAULT NULL;

-- Les utilisateurs créés par l'admin n'ont ni email ni mot de passe :
-- on rend ces colonnes facultatives (email reste UNIQUE, mais MySQL
-- autorise plusieurs NULL sur une colonne UNIQUE).
ALTER TABLE utilisateurs
  MODIFY email VARCHAR(150) DEFAULT NULL,
  MODIFY mot_de_passe VARCHAR(255) DEFAULT NULL;

-- ------------------------------------------------------------
--  2) Nouvelle table `sessions_examen`
--     Une ligne par examen TERMINÉ (durée + score + réussite).
--     C'est la source des statistiques admin et de la couleur des séries.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions_examen (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_utilisateur INT,
  id_serie INT,
  date_debut DATETIME,
  date_fin DATETIME,
  duree_minutes INT DEFAULT 0,
  score INT DEFAULT 0,
  est_reussi BOOLEAN DEFAULT FALSE,
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE,
  FOREIGN KEY (id_serie) REFERENCES series(id)
);

-- Recherche rapide du dernier résultat par (utilisateur, série)
CREATE INDEX idx_sessions_user_serie ON sessions_examen (id_utilisateur, id_serie);

-- ------------------------------------------------------------
--  3) `resultats` : suppression en cascade quand on efface un utilisateur
--     (sinon la contrainte de clé étrangère bloque le DELETE admin)
-- ------------------------------------------------------------
ALTER TABLE resultats DROP FOREIGN KEY resultats_ibfk_1;
ALTER TABLE resultats
  ADD CONSTRAINT resultats_ibfk_1
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE;
