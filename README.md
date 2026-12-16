# NIKO JARVIS PWA 1.1.2

Dans **Réglages**, choisir **Mobile** puis **Charger le moteur Qwen**. Une connexion Wi-Fi est conseillée pour la première installation. Après une interruption, le prochain chargement peut reprendre le téléchargement. Le bouton Arrêter libère le moteur. En cas de fermeture de Chrome au démarrage ou au calcul, essayer **Minimal**. Il réduit le contexte et la longueur des réponses. Le mode WebGPU reste expérimental.

## Si Chrome affiche « Aïe… »

Rouvrir les [réglages Qwen](https://nikoju1977.github.io/Niko-jarvis/?v=1.1.2#qwen) dans Chrome sur le même appareil. Fermer les autres onglets JARVIS, choisir le mode Minimal, puis reprendre. Après un arrêt brutal, JARVIS indique la dernière étape si Chrome a conservé la session. Si le message persiste, relever cette étape et le nombre de Mo affiché. Éviter d’effacer les données du site, qui incluent les notes et les sauvegardes locales.

## Si le navigateur ne peut pas enregistrer 398 Mo

**Autres façons de charger Qwen** propose deux solutions. **Utiliser sans installer** charge Qwen pour la session en cours. Les octets déjà enregistrés sont réutilisés si le serveur accepte la reprise. La partie temporaire doit être rechargée après l’arrêt. Cette option peut consommer davantage de mémoire. En cas de manque de mémoire, privilégier **Ouvrir le fichier Qwen GGUF** et sélectionner le fichier téléchargé via le lien de JARVIS. Le choix du fichier se fait à chaque session. Le moteur de calcul nécessite une connexion au premier lancement. Seul le fichier de la bonne taille avec l’empreinte prévue est accepté.

## Fonctionnement local

- Le fichier [Qwen2.5 0.5B Instruct GGUF Q4_K_M](https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/blob/main/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf) de 397 808 192 octets est téléchargé depuis Hugging Face à la demande. L’écriture se fait dans le stockage privé du navigateur (OPFS), par blocs, avec reprise HTTP si le serveur accepte Range. La taille et le SHA-256 sont vérifiés avant chaque chargement.
- Le calcul s’effectue localement avec [wllama 4.0.0](https://github.com/ngxson/wllama/tree/4.0.0) et la vérification avec [hash-wasm 4.12.0](https://github.com/Daninet/hash-wasm). Les composants de calcul sont récupérés sur jsDelivr et mis en cache séparément. Le stockage du navigateur peut être évincé. Conserver une sauvegarde JSON des notes.
- Un seul moteur à la fois sur les onglets JARVIS. Un seul thread CPU, une séquence, 1 024 jetons de contexte (512 en mode minimal). Les extraits sont retirés en priorité si le contexte est trop long. Les données existantes conservent le même identifiant de stockage. Le code ne supprime pas les anciens caches de modèles partagés.
- Les 12 profils, la recherche dans les notes, les corrections, les sept objectifs symboliques, les examens et les sauvegardes restent accessibles sans modèle. La version APK RC3 sur main est indépendante.

## Tests

Sur Node 22 ou plus récent, lancer `node test-core.mjs`, puis `node --test test-qwen.mjs`. Avec Playwright et Chromium installés, `REAL_MODEL=1 node test-browser.mjs` vérifie également l’installation, l’interruption, la reprise, l’exclusion entre onglets et les réponses en mode installé, temporaire et fichier local, y compris hors ligne. La taille de fenêtre mobile de Chromium ne reproduit pas les limites matérielles d’un smartphone.
