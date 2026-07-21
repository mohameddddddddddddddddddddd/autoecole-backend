-- ============================================================
--  Migration : ajout de la gestion d'abonnement aux utilisateurs
--  À exécuter UNIQUEMENT si la table "utilisateurs" a déjà été
--  créée avant l'ajout des colonnes d'abonnement.
--  (Si tu (re)crées la base avec schema.sql, ce fichier est inutile.)
-- ============================================================

USE autoecole_db;

ALTER TABLE utilisateurs
  ADD COLUMN abonnement_actif     TINYINT(1) NOT NULL DEFAULT 0 AFTER telephone,
  ADD COLUMN abonnement_expire_le DATETIME NULL AFTER abonnement_actif;

-- Table d'historique des abonnements / paiements
CREATE TABLE IF NOT EXISTS abonnements (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  id_utilisateur     INT NOT NULL,
  plan               VARCHAR(20) NOT NULL,
  montant            DECIMAL(8,2) NOT NULL,
  date_debut         DATETIME NOT NULL,
  date_fin           DATETIME NOT NULL,
  statut             VARCHAR(20) NOT NULL DEFAULT 'paye',
  reference_paiement VARCHAR(100) NULL,
  cree_le            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Exemple : activer un abonnement d'un an pour l'utilisateur n°1
-- UPDATE utilisateurs
--   SET abonnement_actif = 1,
--       abonnement_expire_le = DATE_ADD(NOW(), INTERVAL 1 YEAR)
--   WHERE id = 1;
