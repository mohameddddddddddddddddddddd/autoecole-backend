-- ============================================================
--  MIGRATION : accès par CATÉGORIE et par TYPE DE SÉRIE
--  ⚠️  NON destructif : à exécuter sur la base EXISTANTE.
--
--  Exécution :
--    cd backend
--    mysql -u root --default-character-set=utf8mb4 autoecole_db < db/migration_acces_categorie.sql
--  (ou copier/coller dans l'onglet SQL de phpMyAdmin, base autoecole_db)
-- ============================================================

USE autoecole_db;

-- ------------------------------------------------------------
--  1) Nouvelle colonne `id_categorie` sur `utilisateurs`
--     La catégorie de permis (A, B, C, ...) que l'élève a le droit
--     de consulter. NULL = aucune restriction de catégorie
--     (comportement des accès créés avant cette migration).
-- ------------------------------------------------------------
ALTER TABLE utilisateurs
  ADD COLUMN IF NOT EXISTS id_categorie INT DEFAULT NULL;

-- Clé étrangère vers `categories`. ON DELETE SET NULL : supprimer une
-- catégorie ne doit pas effacer les élèves qui y étaient rattachés.
ALTER TABLE utilisateurs
  ADD CONSTRAINT fk_utilisateurs_categorie
  FOREIGN KEY (id_categorie) REFERENCES categories(id) ON DELETE SET NULL;

-- ------------------------------------------------------------
--  2) Nouvelle table `acces_utilisateur`
--     Quels TYPES de série (Tests en français, إمتحان, تمارين...)
--     un élève a le droit d'ouvrir. Une ligne par type autorisé.
--
--     Un élève SANS aucune ligne ici n'a accès à aucun type payant
--     (les séries gratuites restent ouvertes à tout le monde).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS acces_utilisateur (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_utilisateur INT NOT NULL,
  id_type_serie INT NOT NULL,

  -- Le même type ne peut pas être autorisé deux fois pour le même élève.
  UNIQUE KEY uniq_utilisateur_type (id_utilisateur, id_type_serie),

  -- Supprimer un élève efface ses autorisations.
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE,
  -- Supprimer un type de série efface les autorisations correspondantes.
  FOREIGN KEY (id_type_serie) REFERENCES types_serie(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Recherche rapide des types autorisés d'un élève (à chaque validation de code).
CREATE INDEX idx_acces_utilisateur ON acces_utilisateur (id_utilisateur);
