// ============================================================
//  Conversion des vidéos de cours (.wmv / .avi / .mov) en .mp4
//
//  Les navigateurs modernes ne lisent PAS le .wmv nativement.
//  Ce script parcourt tous les dossiers uploads/cours/[CATEGORIE]
//  et convertit chaque vidéo en .mp4 (H.264 + AAC),
//  SANS écraser un .mp4 déjà présent.
//
//  Aucune installation de ffmpeg sur Windows n'est nécessaire :
//  le binaire est fourni par le package @ffmpeg-installer/ffmpeg.
//
//  Installation :  npm install fluent-ffmpeg @ffmpeg-installer/ffmpeg
//  Lancement    :  node scripts/convertir_videos.js
// ============================================================

const ffmpeg = require('fluent-ffmpeg');
const ffmpegInstaller = require('@ffmpeg-installer/ffmpeg');
const fs = require('fs');
const path = require('path');

// On pointe fluent-ffmpeg vers le binaire embarqué dans node_modules
// plutôt que vers un ffmpeg qui devrait être dans le PATH du système.
ffmpeg.setFfmpegPath(ffmpegInstaller.path);

// uploads/cours est à la racine du projet (deux niveaux au-dessus de backend/scripts)
const coursDir = path.join(__dirname, '..', '..', 'uploads', 'cours');

// Extensions sources à convertir
const EXTENSIONS_SOURCE = ['.wmv', '.avi', '.mov'];

let converties = 0;
let ignorees = 0;
let erreurs = 0;

/**
 * Convertit un fichier vidéo en .mp4 (H.264 + AAC).
 * La promesse est toujours résolue : une erreur sur une vidéo
 * ne doit pas interrompre le traitement des suivantes.
 */
function convertirVideo(input, output) {
  return new Promise((resolve) => {
    ffmpeg(input)
      .videoCodec('libx264')
      .audioCodec('aac')
      .outputOptions(
        // Les .wmv déclarent un débit vidéo de 1000 fps : sans une file
        // de mux élargie, ffmpeg abandonne sur « Too many packets buffered ».
        '-max_muxing_queue_size', '9999',
        // Place l'index du MP4 au début du fichier : la lecture
        // dans le navigateur démarre sans attendre le téléchargement complet.
        '-movflags', '+faststart'
      )
      .on('end', () => {
        console.log(`✅ Converti : ${path.basename(input)}`);
        converties++;
        resolve();
      })
      .on('error', (err) => {
        console.log(`❌ Erreur : ${path.basename(input)} — ${err.message}`);
        erreurs++;

        // Supprimer le .mp4 incomplet laissé par ffmpeg, sinon il serait
        // considéré comme « déjà converti » au prochain lancement.
        if (fs.existsSync(output)) {
          try {
            fs.unlinkSync(output);
          } catch {
            /* on ignore : le fichier est peut-être encore verrouillé */
          }
        }
        resolve();
      })
      .save(output);
  });
}

async function main() {
  console.log('==============================================');
  console.log('🎬 CONVERSION VIDÉOS → MP4');
  console.log(`   ffmpeg : ${ffmpegInstaller.version}`);
  console.log('==============================================');

  if (!fs.existsSync(coursDir)) {
    console.error(`❌ Dossier introuvable : ${coursDir}`);
    process.exit(1);
  }

  // Parcourir tous les dossiers de catégories (A, B, C+E, D1, ...)
  const categories = fs
    .readdirSync(coursDir)
    .filter((nom) => fs.statSync(path.join(coursDir, nom)).isDirectory());

  for (const cat of categories) {
    const catDir = path.join(coursDir, cat);
    const fichiers = fs.readdirSync(catDir);

    console.log(`\n📁 Catégorie : ${cat}`);

    for (const fichier of fichiers) {
      const ext = path.extname(fichier).toLowerCase();
      if (!EXTENSIONS_SOURCE.includes(ext)) continue;

      const input = path.join(catDir, fichier);
      const output = path.join(catDir, `${path.basename(fichier, ext)}.mp4`);

      // Ne pas reconvertir si le .mp4 existe déjà
      if (fs.existsSync(output)) {
        console.log(`⏭️  Déjà converti : ${fichier}`);
        ignorees++;
        continue;
      }

      console.log(`🎬 Conversion : ${cat}/${fichier}`);
      // await séquentiel : une seule conversion à la fois pour ne pas
      // saturer le processeur (chaque encodage H.264 est déjà multi-thread).
      await convertirVideo(input, output);
    }
  }

  console.log('\n==============================================');
  console.log(`✅ Converties : ${converties}`);
  console.log(`⏭️  Ignorées (déjà .mp4) : ${ignorees}`);
  console.log(`❌ Erreurs : ${erreurs}`);
  console.log('==============================================');
}

main();
