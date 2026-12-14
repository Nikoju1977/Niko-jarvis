# NIKO JARVIS — RC3

Studio Niko · Assistant agentique local et auto-apprenant.

## Compilation Android ARM64

Le kit source `NIKO-JARVIS-RC3-BUILD-KIT.zip` doit être ajouté à la racine du dépôt. SHA-256 attendu : `1cc4d3c3759422b2260afbd7836f712922b3857c6bd4e17bda40179f99447983`.

Le workflow Android utilise uniquement un runner standard GitHub sur dépôt public, avec une limite de 30 minutes. Il vérifie le kit, exécute les tests, compile un APK de test ARM64 et vérifie sa signature. Aucun déploiement Vercel.

Statut : candidat de validation, pas encore un APK vérifié. Les modèles locaux doivent être installés séparément. Ne pas ajouter de données personnelles, modèles privés ni secrets à ce dépôt public.
