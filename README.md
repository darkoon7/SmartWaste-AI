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
```

| Adresse | Contenu |
|---|---|
| http://127.0.0.1:8000/ | Dashboard de supervision et jumeau numérique |
| http://127.0.0.1:8000/#/kiosk | Écran utilisateur (F11 pour le plein écran) |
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

## IA : dataset et entraînement

```powershell
.\.venv\Scripts\python.exe ai\prepare_dataset.py   # télécharge ~2,4 Go (cache HF, hors projet) et construit le dataset
.\.venv\Scripts\python.exe ai\capture.py           # photos du vrai plateau : 1-4 = classe, 0 = inconnu, n = objet suivant
.\scripts\train_model.ps1                          # entraîne yolo26n-cls (CPU) puis évalue sur le test
.\.venv\Scripts\python.exe ai\train.py --eval ai\models\smartwaste-cls.pt
```

Le dataset est écrit dans `ai/datasets/smartwaste/{train,val,test}/<classe>/`, avec `manifest.csv` (chaque image et la raison de son rejet) et `report.json`. Après une nouvelle séance de `capture.py`, relance `prepare_dataset.py` : les photos du vrai plateau sont toujours gardées en priorité.

Sources : [TrashBusters/combined](https://huggingface.co/datasets/TrashBusters/combined) (licence MIT déclarée), [NeoAivara/Waste_Classification_data](https://huggingface.co/datasets/NeoAivara/Waste_Classification_data) (Apache-2.0 déclarée), [RealWaste](https://archive.ics.uci.edu/dataset/908/realwaste) (CC BY 4.0, Single et al., *Information* 2023). Les licences déclarées sur Hugging Face n'ont pas été vérifiées auprès des auteurs d'origine : usage académique et de compétition uniquement.

## Tri automatique avec la webcam

1. Entraîne le modèle : `ai/models/smartwaste-cls.pt` doit exister.
2. Dans `config/settings.json`, mets `"camera": "0"` pour la webcam, ou plus tard `"http://<ip-esp32>/stream"` pour l'ESP32-CAM.
3. `.\scripts\start.ps1`. Dans le dashboard, panneau « Caméra », plateau vide, clique sur « Plateau vide : enregistrer le fond ».
4. Pose un déchet et retire ta main. Le cycle démarre seul, une seule fois par objet.

## Configuration

`config/settings.json` contient le mode, les seuils IA, les timeouts et la calibration des angles (`home`, `bins`). Le fichier est validé au démarrage : un angle hors limites ou un bac manquant empêche le lancement.

La base SQLite est dans `data/smartwaste.db`, ignorée par Git.

## Dépannage

| Problème | Solution |
|---|---|
| `Python 3.12 not found` | Installer Python 3.12 depuis python.org |
| Port 8000 occupé | Fermer l'autre instance ou changer `--port` dans `scripts/start.ps1` |
| `Hardware mode is not implemented yet` | Mettre `"mode": "simulation"` dans `config/settings.json` |
