# SmartWaste AI

**Build it simple. Make it smart.**

Poubelle intelligente : une caméra et YOLO reconnaissent le déchet, puis un socle central rotatif et inclinable le dépose dans l'un des 4 bacs fixes.

État actuel : backend et cycle de tri **simulé** (voir `PROJECT_STATUS.md`).

## Prérequis

- Windows, PowerShell
- Python 3.12 (`py -3.12 --version`)

## Installation

Node.js 20 ou plus est aussi nécessaire pour compiler les interfaces.

```powershell
.\scripts\setup.ps1      # crée .venv, installe les dépendances, compile les interfaces
.\scripts\test.ps1       # tests backend + frontend
.\scripts\start.ps1      # un seul serveur pour tout
.\scripts\start.ps1 -Camera 0   # même chose avec la webcam du PC, sans toucher config\settings.json
```

| Adresse | Contenu |
|---|---|
| http://127.0.0.1:8000/ | Dashboard de supervision et jumeau numérique |
| http://127.0.0.1:8000/#/kiosk | Écran utilisateur (F11 pour le plein écran) |
| http://127.0.0.1:8000/#/machine | Caméra avec la détection, et la benne en 3D qui trie en direct |
| http://127.0.0.1:8000/docs | Documentation de l'API |

Développement des interfaces avec rechargement à chaud : `start.ps1` dans un terminal, puis `cd frontend; npm run dev` dans un autre (http://localhost:5173).

Si PowerShell bloque les scripts : `powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1`.

## Essayer un cycle simulé

Le plus simple : le panneau « Simulation » du dashboard. Sinon, depuis http://127.0.0.1:8000/docs :

- `POST /api/simulate/drop` avec `{"category": "metal"}` : cycle complet. Catégories : `plastic`, `paper_cardboard`, `metal`, `other`.
- Avec `{"frames": [["plastic", 0.9], ["metal", 0.8], ["plastic", 0.4]]}` : prédictions contradictoires, résultat `UNCERTAIN`.
- `POST /api/simulate/fault` avec `{"fault": "nack"}` ou `{"fault": "timeout"}`, puis un drop : le système passe en `ERROR`, puis `POST /api/reset` pour reprendre.
- `GET /api/events?mode=simulation`, `GET /api/stats`.
- WebSocket `ws://127.0.0.1:8000/ws` : diffuse chaque changement d'état.

## Interface

- `http://127.0.0.1:8000/` : dashboard de supervision. `http://127.0.0.1:8000/#/kiosk` : écran de la borne, en plein écran sur la tablette. `http://127.0.0.1:8000/#/machine` : image de la caméra avec la détection en haut, benne « Benne IA » en 3D en bas (three.js) ; le socle tourne vers le bac puis se penche, comme la vraie machine. L'écran de la benne 3D affiche les écrans animés du flyer, comme la borne.
- Design : d'après le flyer et le concept « Benne IA » de l'utilisateur. Borne en menthe clair avec les 6 écrans du flyer (illustrations animées en SVG), vue de dessus de la machine (4 bacs en quadrants : plastique bleu, papier-carton ocre, métal jaune, autres anthracite), accent vert feuille, police Geist embarquée. Ancienne planche des directions : `docs/design/directions-2026-12-09.html`.
- Design system : tokens dans `frontend/src/styles.css` (primitifs, sémantiques en `light-dark()`, composants), composants de base dans `frontend/src/ui.tsx`. Thème système, clair ou sombre, sans flash au chargement.
- Après une modification : `cd frontend; npm run build`, puis recharger la page (le HTML n'est jamais mis en cache).

## IA : dataset et entraînement

```powershell
.\.venv\Scripts\python.exe ai\prepare_dataset.py   # télécharge ~3,9 Go (cache HF, hors projet) et construit le dataset
.\.venv\Scripts\python.exe ai\capture.py           # photos du vrai plateau : 1-4 = classe, 0 = inconnu, n = objet suivant
.\scripts\train_model.ps1                          # entraîne yolo26n-cls (CPU) puis évalue sur le test
.\.venv\Scripts\python.exe ai\train.py --eval ai\models\smartwaste-cls.pt
```

Le dataset est écrit dans `ai/datasets/smartwaste/{train,val,test}/<classe>/`, avec `manifest.csv` (chaque image et la raison de son rejet) et `report.json`. Après une nouvelle séance de `capture.py`, relance `prepare_dataset.py` : les photos du vrai plateau sont toujours gardées en priorité.

Sources : [TrashBusters/combined](https://huggingface.co/datasets/TrashBusters/combined) (licence MIT déclarée), [NeoAivara/Waste_Classification_data](https://huggingface.co/datasets/NeoAivara/Waste_Classification_data) (Apache-2.0 déclarée), [RealWaste](https://archive.ics.uci.edu/dataset/908/realwaste) (CC BY 4.0, Single et al., *Information* 2023), [viola77data/recycling-dataset](https://huggingface.co/datasets/viola77data/recycling-dataset) (Apache-2.0 déclarée), [omasteam/waste-garbage-management-dataset](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset) (MIT déclarée), [dmedhi/garbage-image-classification-detection](https://huggingface.co/datasets/dmedhi/garbage-image-classification-detection) (CC BY 4.0 déclarée). Les licences déclarées sur Hugging Face n'ont pas été vérifiées auprès des auteurs d'origine : usage académique et de compétition uniquement.

## Tri automatique avec la webcam

1. Entraîne le modèle : `ai/models/smartwaste-cls.pt` doit exister.
2. Dans `config/settings.json`, mets `"camera": "0"` pour la webcam, ou plus tard `"http://<ip-esp32>/stream"` pour l'ESP32-CAM.
3. `.\scripts\start.ps1`. Dans le dashboard, panneau « Caméra », plateau vide, clique sur « Plateau vide : enregistrer le fond ».
4. Pose un déchet et retire ta main. Le cycle démarre seul, une seule fois par objet.

## ESP32-CAM (caméra)

Firmware : `firmware/esp32_cam/`. Pour l'instant, la carte ne fait que la caméra : flux vidéo, photo et état.

1. Copie `firmware/esp32_cam/secrets.example.h` en `secrets.h` et renseigne ton Wi-Fi. Seul un réseau **2,4 GHz** fonctionne. Ce fichier est ignoré par Git.
2. Installe arduino-cli (`winget install ArduinoSA.CLI`) ou l'IDE Arduino 2, puis le support ESP32 :
   ```powershell
   arduino-cli core update-index --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
   arduino-cli core install esp32:esp32 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
   ```
3. Branche l'ESP32-CAM sur son programmeur ESP32-CAM-MB, puis repère le port : `arduino-cli board list` (par exemple `COM5`).
4. Compile et téléverse :
   ```powershell
   arduino-cli compile --fqbn esp32:esp32:esp32cam firmware/esp32_cam
   arduino-cli upload -p COM5 --fqbn esp32:esp32:esp32cam firmware/esp32_cam
   arduino-cli monitor -p COM5 -c baudrate=115200
   ```
   Si `upload` échoue avec `Invalid head of packet` (cas vu avec notre ESP32-CAM-MB), utilise esptool directement. Compile avec `--output-dir build`, puis :
   ```powershell
   & "$env:LOCALAPPDATA\Arduino15\packages\esp32\tools\esptool_py\5.3.1\esptool.exe" --chip esp32 --port COM4 --baud 460800 write-flash 0x0 build\esp32_cam.ino.merged.bin
   ```
   Pendant `Connecting...`, maintiens **IO0**, appuie une fois sur **RST**, puis relâche IO0 quand `Chip type` s'affiche.
5. En cas d'échec Wi-Fi, le moniteur série affiche un code de raison (`201` réseau introuvable, `15`/`204` mot de passe) et le signal mesuré. L'antenne intégrée est faible : en dessous de -80 dBm, rapproche la carte de la box. Mesure faite : -63 dBm à 1–2 m.
6. Le moniteur série doit afficher `ready: http://smartwaste-cam.local:81/stream`. Vérifie dans le navigateur `http://smartwaste-cam.local/status`, puis mets `"camera": "http://smartwaste-cam.local:81/stream"` dans `config/settings.json`. Si `.local` ne marche pas, mets l'adresse IP affichée.

Avec l'IDE Arduino 2 : carte **AI Thinker ESP32-CAM**, même dossier.

## Configuration

`config/settings.json` contient le mode, les seuils IA, les timeouts et la calibration des angles (`home`, `bins`). Le fichier est validé au démarrage : un angle hors limites ou un bac manquant empêche le lancement.

La base SQLite est dans `data/smartwaste.db`, ignorée par Git.

## Dépannage

| Problème | Solution |
|---|---|
| `Python 3.12 not found` | Installer Python 3.12 depuis python.org |
| Port 8000 occupé | Fermer l'autre instance ou changer `--port` dans `scripts/start.ps1` |
| `Hardware mode is not implemented yet` | Mettre `"mode": "simulation"` dans `config/settings.json` |
