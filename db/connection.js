// ============================================================
//  Connexion à la base de données MySQL
//  Utilise mysql2 avec un pool de connexions (plus performant
//  et plus stable qu'une connexion unique).
// ============================================================

require('dotenv').config();
const mysql = require('mysql2');

// Création d'un pool de connexions à partir des variables du .env
const pool = mysql.createPool({
  host: process.env.DB_HOST,          // Adresse du serveur MySQL (localhost)
  user: process.env.DB_USER,          // Utilisateur MySQL (root)
  password: process.env.DB_PASSWORD,  // Mot de passe (vide par défaut avec XAMPP)
  database: process.env.DB_NAME,      // Nom de la base (autoecole_db)
  port: process.env.DB_PORT,          // Port MySQL (3306)
  waitForConnections: true,
  connectionLimit: 10,                // Nombre maximum de connexions simultanées
  queueLimit: 0,
  charset: 'utf8mb4',                 // Support complet des accents et emojis
  // Les DATE/DATETIME sont renvoyés TELS QUELS ('2026-12-31 23:59:59') au lieu
  // d'être convertis en objets Date, ce qui décalait les dates d'un jour à la
  // sérialisation JSON (conversion en UTC depuis le fuseau local).
  dateStrings: true
});

// Version "promesse" du pool pour utiliser async/await dans les routes
const db = pool.promise();

// ------------------------------------------------------------
//  Test de la connexion au démarrage
// ------------------------------------------------------------
pool.getConnection((err, connection) => {
  if (err) {
    console.error('❌ Impossible de se connecter à MySQL :', err.message);
    console.error('   → Vérifie que MySQL (XAMPP/WAMP) est démarré');
    console.error(`   → Vérifie que la base "${process.env.DB_NAME}" existe`);
    return;
  }
  console.log('✅ Connexion à la base MySQL réussie');
  connection.release(); // On rend la connexion au pool
});

// Export de la version promesse pour les routes
module.exports = db;
