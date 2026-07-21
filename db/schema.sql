-- ============================================================
--  Schéma de la base de données - Auto-École
--  À exécuter une seule fois pour créer la base et les tables.
--  (phpMyAdmin -> onglet SQL, ou : mysql -u root < db/schema.sql)
-- ============================================================

CREATE DATABASE IF NOT EXISTS autoecole_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE autoecole_db;

-- ------------------------------------------------------------
--  Catégories de permis (A, B, C, ...)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(10)  NOT NULL UNIQUE,   -- 'A', 'B', ...
  nom         VARCHAR(100) NOT NULL,
  description TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
--  Types de séries (ex : Tests en français, Tests en arabe...)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS types_serie (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  id_categorie INT NOT NULL,
  nom          VARCHAR(150) NOT NULL,          -- libellé lisible
  dossier      VARCHAR(150) NOT NULL,          -- nom du dossier sur le serveur
  FOREIGN KEY (id_categorie) REFERENCES categories(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
--  Séries (ensembles de questions)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS series (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  id_type_serie    INT NOT NULL,
  numero           INT NOT NULL,
  nom              VARCHAR(150) NOT NULL,       -- ex : 'Serie 1'
  dossier          VARCHAR(150) NOT NULL,       -- ex : 'Serie_1'
  est_gratuit      TINYINT(1) NOT NULL DEFAULT 0,
  nombre_questions INT NOT NULL DEFAULT 0,
  FOREIGN KEY (id_type_serie) REFERENCES types_serie(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
--  Questions
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS questions (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  id_serie      INT NOT NULL,
  numero        INT NOT NULL,
  bonne_reponse VARCHAR(20) NULL,               -- renseigné plus tard
  page_cours    INT NULL,                        -- lien vers une page de cours
  FOREIGN KEY (id_serie) REFERENCES series(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
--  Utilisateurs (comptes du site)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS utilisateurs (
  id                    INT AUTO_INCREMENT PRIMARY KEY,
  nom                   VARCHAR(100) NOT NULL,
  prenom                VARCHAR(100) NULL,
  email                 VARCHAR(150) NOT NULL UNIQUE,
  mot_de_passe          VARCHAR(255) NOT NULL,       -- haché avec bcrypt
  telephone             VARCHAR(30) NULL,
  abonnement_actif      TINYINT(1) NOT NULL DEFAULT 0, -- 1 = accès aux séries payantes
  abonnement_expire_le  DATETIME NULL,                 -- NULL = pas de date limite
  date_inscription      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
--  Abonnements (historique des activations / paiements)
--  Chaque ligne = un achat/renouvellement d'accès aux séries payantes.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS abonnements (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  id_utilisateur     INT NOT NULL,
  plan               VARCHAR(20) NOT NULL,        -- '1_mois', '3_mois', '12_mois'
  montant            DECIMAL(8,2) NOT NULL,       -- prix payé (TND)
  date_debut         DATETIME NOT NULL,
  date_fin           DATETIME NOT NULL,
  statut             VARCHAR(20) NOT NULL DEFAULT 'paye', -- 'paye', 'annule'
  reference_paiement VARCHAR(100) NULL,           -- réf. du prestataire de paiement
  cree_le            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
--  Quelques catégories de départ (facultatif)
-- ------------------------------------------------------------
INSERT IGNORE INTO categories (code, nom) VALUES
  ('A', 'Catégorie A'),
  ('B', 'Catégorie B'),
  ('C', 'Catégorie C');
