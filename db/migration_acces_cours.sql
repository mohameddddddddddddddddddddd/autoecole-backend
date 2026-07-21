-- ============================================================
--  MIGRATION : accès aux COURS (دروس) par utilisateur
--  ⚠️  NON destructif : à exécuter sur la base EXISTANTE.
--
--  Exécution :
--    cd backend
--    mysql -u root --default-character-set=utf8mb4 autoecole_db < db/migration_acces_cours.sql
--  (ou copier/coller dans l'onglet SQL de phpMyAdmin, base autoecole_db)
-- ============================================================

USE autoecole_db;

-- ------------------------------------------------------------
--  Table `acces_cours_utilisateur`
--  Quels COURS (par nom de dossier : 'A', 'B-FR', 'B+E'…) un élève a le
--  droit de consulter en entier. Une ligne par cours autorisé.
--
--  On référence le DOSSIER (et non cours.id) car la table `cours` contient
--  des doublons de dossier (deux lignes « A ») : le dossier est l'identité
--  stable utilisée aussi par le lecteur de cours (CoursPage).
--
--  Un élève SANS aucune ligne ici n'a accès à AUCUN cours complet
--  (choix strict retenu). Les visiteurs non connectés gardent, eux, l'aperçu
--  gratuit des 5 premières pages.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS acces_cours_utilisateur (
  id INT AUTO_INCREMENT PRIMARY KEY,
  id_utilisateur INT NOT NULL,
  dossier_cours VARCHAR(150) NOT NULL,

  -- Le même cours ne peut pas être autorisé deux fois pour le même élève.
  UNIQUE KEY uniq_utilisateur_cours (id_utilisateur, dossier_cours),

  -- Supprimer un élève efface ses autorisations de cours.
  FOREIGN KEY (id_utilisateur) REFERENCES utilisateurs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Recherche rapide des cours autorisés d'un élève (à chaque validation de code).
CREATE INDEX idx_acces_cours_utilisateur ON acces_cours_utilisateur (id_utilisateur);
