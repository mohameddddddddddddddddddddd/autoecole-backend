-- ============================================================
--  Initialisation complète de la base autoecole_db
--  ⚠️  Ce script SUPPRIME puis RECRÉE toutes les tables.
--  À importer dans phpMyAdmin (base autoecole_db sélectionnée)
--  ou : mysql -u root --default-character-set=utf8mb4 autoecole_db < db/init.sql
-- ============================================================

USE autoecole_db;

-- Désactiver les contraintes le temps de tout supprimer proprement
-- (évite les erreurs de clé étrangère, ex : table abonnements héritée)
SET FOREIGN_KEY_CHECKS = 0;

-- Supprimer les tables si elles existent (ordre inverse des dépendances)
DROP TABLE IF EXISTS sessions_examen;
DROP TABLE IF EXISTS resultats;
DROP TABLE IF EXISTS abonnements;
DROP TABLE IF EXISTS cours;
DROP TABLE IF EXISTS questions;
DROP TABLE IF EXISTS series;
DROP TABLE IF EXISTS types_serie;
DROP TABLE IF EXISTS utilisateurs;
DROP TABLE IF EXISTS categories;

SET FOREIGN_KEY_CHECKS = 1;

-- Catégories
CREATE TABLE categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  nom_ar VARCHAR(100),
  nom_fr VARCHAR(100)
);

-- Types de série
CREATE TABLE types_serie (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_categorie INT NOT NULL,
  nom VARCHAR(200) NOT NULL,
  dossier_nom VARCHAR(200) NOT NULL,
  FOREIGN KEY (id_categorie) REFERENCES categories(id)
);

-- Séries
CREATE TABLE series (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_type_serie INT NOT NULL,
  numero INT NOT NULL,
  nb_questions INT DEFAULT 0,
  est_gratuit BOOLEAN DEFAULT FALSE,
  dossier_nom VARCHAR(200),
  FOREIGN KEY (id_type_serie) REFERENCES types_serie(id)
);

-- Questions
CREATE TABLE questions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_serie INT NOT NULL,
  numero INT NOT NULL,
  bonne_reponse CHAR(1) DEFAULT NULL,
  est_speciale BOOLEAN DEFAULT FALSE,
  est_speciale_2 BOOLEAN DEFAULT FALSE,
  page_cours INT DEFAULT NULL,
  categorie_cours INT DEFAULT NULL,
  FOREIGN KEY (id_serie) REFERENCES series(id)
);

-- Utilisateurs
-- Deux types d'utilisateurs cohabitent :
--  - les inscrits « classiques » (email + mot_de_passe haché)
--  - les accès créés par l'admin (code_acces à 8 chiffres + date_expiration),
--    qui n'ont ni email ni mot de passe → ces colonnes sont facultatives.
CREATE TABLE utilisateurs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nom VARCHAR(100),
  prenom VARCHAR(100),
  telephone VARCHAR(8),
  cin VARCHAR(8),
  email VARCHAR(150) UNIQUE DEFAULT NULL,
  mot_de_passe VARCHAR(255) DEFAULT NULL,
  id_categorie INT,
  code_acces VARCHAR(8) UNIQUE DEFAULT NULL,
  date_expiration DATETIME DEFAULT NULL,
  derniere_connexion DATETIME DEFAULT NULL,
  abonnement_actif BOOLEAN DEFAULT FALSE,
  abonnement_expire_le DATETIME DEFAULT NULL,
  date_inscription TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (id_categorie) REFERENCES categories(id)
);

-- Résultats (réponses détaillées d'un examen)
CREATE TABLE resultats (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_utilisateur INT,
  id_serie INT,
  score INT,
  reponses JSON,
  date_examen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE,
  FOREIGN KEY (id_serie) REFERENCES series(id)
);

-- Sessions d'examen (une ligne par examen terminé : durée, score, réussite)
-- Source des statistiques admin et de la couleur des cartes de séries.
CREATE TABLE sessions_examen (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_utilisateur INT,
  id_serie INT,
  date_debut DATETIME,
  date_fin DATETIME,
  duree_minutes INT DEFAULT 0,
  score INT DEFAULT 0,
  est_reussi BOOLEAN DEFAULT FALSE,
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE,
  FOREIGN KEY (id_serie) REFERENCES series(id),
  INDEX idx_sessions_user_serie (id_utilisateur, id_serie)
);

-- Cours (images par catégorie/dossier)
CREATE TABLE cours (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_categorie INT NOT NULL,
  dossier_nom VARCHAR(100) NOT NULL,
  nb_pages INT DEFAULT 0,
  FOREIGN KEY (id_categorie) REFERENCES categories(id)
);

-- Insérer les catégories
INSERT INTO categories (code, nom_fr, nom_ar) VALUES
('A',  'Catégorie A',   'صنف أ'),
('AA', 'Catégorie AA',  'صنف أأ'),
('B',  'Catégorie B',   'صنف ب'),
('BE', 'Catégorie ب+ه', 'صنف ب+ه'),
('C',  'Catégorie C',   'صنف ج'),
('CE', 'Catégorie C+E', 'صنف ج+ه'),
('D',  'Catégorie D',   'صنف د'),
('DE', 'Catégorie D+E', 'صنف د+ه'),
('G',  'Catégorie G',   'صنف ج');
