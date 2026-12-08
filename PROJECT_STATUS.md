# État du projet

Dernière mise à jour : 2026-12-08. Phases 0 et 1 (noyau) faites ; Phase 2 : dataset fait, entraînement en cours.

## Environnement vérifié

Windows 11, Python 3.12, 3.13 et 3.14 (projet en **3.12** dans `.venv`), Node 24.15, npm 11.12, Git 2.56. Processeur Ryzen AI 5 340 avec iGPU Radeon 840M, 15 Go de RAM, **pas de GPU NVIDIA** : l'entraînement YOLO se fera sur CPU, d'où le choix d'un modèle nano et d'images en 224 px.

## Validé (avec preuve)

- Machine à états complète, décision multi-images, état `UNKNOWN`, commandes avec ID, ack et timeout, blocage après erreur, reset manuel.
- Servos simulés avec injection de pannes.
- Persistance SQLite et statistiques filtrables par mode.
- API REST + WebSocket.
- `.\scripts\test.ps1` : **22 tests passés** : 4 catégories jusqu'au bon bac puis retour home, incertain sans mouvement, prédictions contradictoires, nack et timeout puis reset, double déclenchement rejeté, persistance après réouverture, flux WebSocket, validation des entrées.
- Serveur réel (`start.ps1`) : un drop `metal` donne rotation 90°, inclinaison 45°, retour home, événement `sorted`, 3,1 s.

## Phase 2 — Dataset (validé)

`ai/prepare_dataset.py` lit 50 116 images de 3 sources publiques et produit **18 376 images**, 4 594 par classe, découpées 80/10/10 (train 14 704, val 1 836, test 1 836). Les images sont redimensionnées à 320 px maximum.

- Rejets : 12 508 doublons, 463 conflits d'étiquette, 13 images vides, 3 trop petites. 18 753 images valides sont écartées par l'équilibrage.
- Déduplication : dHash 256 bits, comparaison gloutonne avec les images gardées. La première version (64 bits + union-find) avait fusionné 2 010 images distinctes sur fond blanc, ce qui a été vu sur une planche de contrôle et corrigé. Le seuil de 12 bits supprime aussi quelques images distinctes, choix assumé : il y a un surplus de données et c'est sans risque pour l'évaluation.
- Audit de la correspondance des étiquettes (`report.json` → `label_mapping`) : polystyrène corrigé en `plastic`, plaquettes de médicaments en `other`. `Tetra Pak` et `paper_cups` restent en `paper_cardboard`.
- Auto-vérification : aucun objet ni groupe de doublons n'est réparti sur deux splits.
- `ai/capture.py` est écrit mais **pas encore testé avec une caméra**. Il n'y a encore **aucune photo du vrai plateau**, et c'est la plus grosse limite actuelle du dataset.

## Phase 2 — Entraînement (en cours)

`yolo26n-cls`, 224 px, CPU, 30 époques max, patience 8, environ 7 min par époque. Log : `ai/runs/train.log`, `ai/runs/train.err.log`. Si l'entraînement est interrompu : `python ai\train.py --resume`. À la fin, `ai/models/smartwaste-cls.pt` est créé et le rapport de test est écrit dans `ai/evaluation/`.

## Pas encore fait

- Frontend : kiosque, dashboard, jumeau numérique (Phase 3).
- IA : dataset, entraînement, webcam, détection de présence (Phase 2).
- Firmware ESP32-CAM et adaptateur matériel (Phase 4).
- Export CSV, configuration via l'API, test individuel des actionneurs, authentification admin. Ces fonctions arrivent avec le dashboard. L'API écoute seulement sur 127.0.0.1 en attendant.
- Scripts `train_model.ps1`, `start_simulation.ps1`, `start_hardware.ps1`, `stop.ps1` et `restart.ps1` : ajoutés quand leur phase existe. Pour l'instant, Ctrl+C arrête `start.ps1`.

## Objectifs chiffrés (cibles, pas des résultats)

| Mesure | Cible initiale |
|---|---|
| Accuracy (jeu de test, images du vrai plateau) | ≥ 90 % |
| F1 macro, recall par classe | ≥ 0,88, aucune classe < 0,80 |
| Inférence CPU par image | < 50 ms |
| Cycle complet (dépôt → retour) | < 6 s |
| Doublons sur 100 cycles | 0 |
| Endurance simulation | 500 cycles sans erreur |

## Risques

1. **Projet dans OneDrive** : synchronisation de `.venv`, du dataset et de `node_modules`, avec lenteurs et verrous de fichiers. Recommandation : déplacer le projet vers `C:\dev\SmartWaste-AI`.
2. Dataset : l'écart entre les images web et le vrai plateau est le principal risque de précision. Il faut photographier le vrai plateau.
3. ESP32-CAM : chutes de tension avec les servos (alimentation séparée), conflit du timer LEDC avec la caméra, latence du flux Wi-Fi.
4. Pas de retour de position sur les servos : la position affichée est la position commandée, pas mesurée.
5. Ancien modèle (93,3 %, biais plastique) : historique, non réutilisé sans audit.

## Prochaine étape

1. Lire le rapport d'évaluation : accuracy, F1 par classe, matrice de confusion, précision par source, latence, compromis du seuil.
2. Photographier 20 à 30 objets réels par classe avec `ai/capture.py`, plus des objets inconnus (touche 0). Reconstruire le dataset, puis réentraîner ou affiner.
3. Brancher la boucle webcam → présence (OpenCV) → YOLO → `decide` → cycle.
