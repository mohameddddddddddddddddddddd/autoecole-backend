// ============================================================
//  Point d'entrée du serveur - API Auto-École
//  Express + CORS + dotenv + fichiers statiques (uploads)
// ============================================================

// Chargement des variables d'environnement depuis le fichier .env
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');

// Test de la connexion à la base de données au démarrage
require('./db/connection');

// Import des différentes routes de l'application
const categoriesRoutes = require('./routes/categories');
const seriesRoutes = require('./routes/series');
const questionsRoutes = require('./routes/questions');
const authRoutes = require('./routes/auth');
const abonnementsRoutes = require('./routes/abonnements');
const examenRoutes = require('./routes/examen');
const coursRoutes = require('./routes/cours');
const adminRoutes = require('./routes/admin');
const adminSeriesRoutes = require('./routes/adminSeries');
const resultatsRoutes = require('./routes/resultats');

// Création de l'application Express
const app = express();

// ------------------------------------------------------------
//  Middlewares globaux
// ------------------------------------------------------------

// Autoriser les requêtes provenant du frontend React (CORS)
app.use(cors());

// Permettre à Express de lire le JSON envoyé dans le corps des requêtes
app.use(express.json());

// Lire aussi les données de formulaires (x-www-form-urlencoded)
app.use(express.urlencoded({ extended: true }));

// ------------------------------------------------------------
//  Fichiers statiques (images / audio / vidéo)
//  Dossier physique : <racine_projet>/uploads
//  Accessible via l'URL : http://localhost:5000/uploads/...
//  On résout le chemin relativement à ce fichier pour rester
//  portable, quel que soit l'emplacement du projet.
// ------------------------------------------------------------
const CHEMIN_UPLOADS = path.join(__dirname, '..', 'uploads');
app.use(
  '/uploads',
  express.static(CHEMIN_UPLOADS, {
    // Types MIME explicites pour les vidéos anciennes (.wmv/.avi) afin que le
    // navigateur tente la lecture. NB : la plupart des navigateurs ne lisent
    // PAS le .wmv nativement → préférer la conversion en .mp4 (voir
    // scripts/convertir_videos.js).
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.wmv')) {
        res.setHeader('Content-Type', 'video/x-ms-wmv');
      }
      if (filePath.endsWith('.avi')) {
        res.setHeader('Content-Type', 'video/x-msvideo');
      }
    },
  })
);

// ------------------------------------------------------------
//  Routes de l'API
// ------------------------------------------------------------

// Route de test : vérifier que l'API répond
app.get('/api/test', (req, res) => {
  res.json({ message: 'API fonctionne ✅' });
});

// Branchement des routes métier
app.use('/api/categories', categoriesRoutes);
app.use('/api', seriesRoutes);     // /api/types/:id/series, /api/series/:id
app.use('/api', questionsRoutes);  // /api/series/:id/questions, /api/questions/:id
app.use('/api/auth', authRoutes);  // /api/auth/inscription, /api/auth/connexion
app.use('/api/abonnements', abonnementsRoutes); // /api/abonnements/plans, /activer, /statut, /historique
app.use('/api/examen', examenRoutes); // /api/examen/:cat/:serie/questions (scan du disque)
app.use('/api/cours', coursRoutes); // /api/cours/:code, /api/cours/:code/page/:numero
app.use('/api/admin', adminSeriesRoutes); // /api/admin/series (ajout série + fichiers) — AVANT admin.js
app.use('/api/admin', adminRoutes); // /api/admin/utilisateurs (CRUD accès + stats)
app.use('/api', resultatsRoutes);   // /api/resultats/sauvegarder, /api/utilisateurs/:id/series-status

// ------------------------------------------------------------
//  Gestion des routes inexistantes (404)
// ------------------------------------------------------------
app.use((req, res) => {
  res.status(404).json({ erreur: 'Route introuvable' });
});

// ------------------------------------------------------------
//  Gestionnaire d'erreurs global
// ------------------------------------------------------------
app.use((err, req, res, next) => {
  console.error('❌ Erreur serveur :', err.message);
  res.status(500).json({ erreur: 'Erreur interne du serveur' });
});

// ------------------------------------------------------------
//  Démarrage du serveur
// ------------------------------------------------------------
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log('==============================================');
  console.log(`🚀 Serveur démarré sur http://localhost:${PORT}`);
  console.log(`📂 Fichiers statiques servis depuis : ${CHEMIN_UPLOADS}`);
  console.log(`🧪 Test de l'API : http://localhost:${PORT}/api/test`);
  console.log('==============================================');
});
