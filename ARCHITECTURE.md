# Architecture — SmartWaste AI

## Flux

```
Déchet sur plateau → caméra (webcam PC ou ESP32-CAM) → Wi-Fi/HTTP → PC
  → OpenCV (présence) → YOLO (classification, N images) → décision multi-images
  → machine à états (backend FastAPI) → adaptateur actionneurs (simulé | ESP32 HTTP)
  → rotation → inclinaison → bac → retour → SQLite → WebSocket → kiosque / dashboard / jumeau numérique
```

Monolithe modulaire Python. Pas de Docker, broker, cloud ni microservices : aucun besoin réel pour une poubelle unique sur réseau local.

## Décisions

| Sujet | Choix | Raison |
|---|---|---|
| Backend | FastAPI, un process | REST + WebSocket + Swagger natif |
| Base | SQLite via `sqlite3` (stdlib) | Zéro dépendance, persistant, suffisant |
| Lien ESP32 | HTTP local, commande avec ID + ack + timeout | MQTT exige un broker sans gain pour 1 appareil |
| IA | YOLO **classification**, taille nano | Un seul objet, fond neutre contrôlé : pas besoin de boîtes ; annotation 5–10× plus rapide ; inférence plus rapide sur CPU. La détection sera reconsidérée seulement si les mesures montrent un problème de cadrage. |
| Présence | Différence d'image OpenCV vs fond vide | Pas de ML ni capteur requis ; sert aussi à l'anti-doublon (zone libre requise avant nouveau cycle) |
| Incertitude | État `UNKNOWN` distinct, jamais converti en `Other` | Exigence du cahier des charges |
| Écran | Navigateur en mode kiosque sur téléphone/tablette recyclé (0 €) | Réutilise l'interface React ; un TFT ne peut pas l'exécuter. Alternative chiffrée en Phase 6 : ESP32 avec écran (LVGL). |
| Frontend | React + TS + Vite + Tailwind (Phase 3) | Stack demandée |
| Modes | Un seul code métier, adaptateur actionneurs injecté | `SimActuators` aujourd'hui, adaptateur HTTP ESP32 en Phase 4. Le mode `hardware` refuse de démarrer tant qu'il n'existe pas. |

## Machine à états (`backend/app/cycle.py`)

```
IDLE → OBJECT_DETECTED → ANALYZING ─┬→ UNCERTAIN ──────────────────────────────→ IDLE
                                    └→ CLASSIFIED → ROTATING → TILTING → RETURNING → COMPLETED → IDLE
toute erreur matérielle → ERROR (reste bloqué) ── POST /api/reset → MAINTENANCE → IDLE
```

- Un seul cycle actif : l'état est réservé de façon synchrone avant tout `await`.
- Chaque commande : ID unique, limites d'angle vérifiées, timeout, ack dont l'ID doit correspondre.
- Après une erreur : aucun mouvement automatique, aucune répétition de commande. Reprise manuelle seulement.
- Ordre de retour : plateau remis à l'horizontale **avant** toute rotation.
- `status = sorted` signifie « commandes acquittées », pas « chute vérifiée ». `confirmation` = `simulated` ou `command_ack`. Sans capteur de passage, aucun tri n'est déclaré physiquement confirmé.

Décision multi-images (`decide`) : une catégorie est retenue si elle a au moins `min_agreeing_frames` images au-dessus de `confidence_threshold` **et** la majorité stricte de toutes les images. Sinon `UNKNOWN`.

## Socle central

### Géométrie retenue : inclinaison bidirectionnelle

Les 4 bacs sont fixes, en croix autour du plateau. Le plateau s'incline des **deux côtés** de son axe :

| Rotation | Inclinaison − (45°) | Inclinaison + (135°) |
|---|---|---|
| 0° | Bac 1 Plastique | Bac 2 Papier/Carton |
| 90° | Bac 3 Métal | Bac 4 Autres |

Avantages :
- Rotation de 0 à 90° seulement : un servo standard 180° à position absolue suffit, avec marge.
- Pas de câble torsadé ni de bague collectrice : le câble du servo d'inclinaison garde une boucle de mou.
- Rotation 2× plus courte qu'un plateau tournant sur 270°, donc cycle plus rapide.

Rejeté : servo 360° continu, car il n'a pas de retour de position et ne peut pas atteindre un bac de façon répétable. Alternative possible : servo 270° avec bacs à 0/90/180/270 et inclinaison d'un seul côté. Elle ne demande aucun changement de code, seulement les angles de `config/settings.json`.

### Couple (estimation, à confirmer en Phase 6)

- Inclinaison : déchet ≤ 300 g, centre de masse au bord d'un plateau de 15 cm, soit 7,5 cm de l'axe → 0,3 × 7,5 = **2,25 kg·cm**. Avec un facteur de sécurité ×2 → 4,5 kg·cm. Un SG90 (~1,8 kg·cm) ne suffit pas. Un MG996R (~9 kg·cm annoncés, à vérifier sur la fiche du vendeur) convient.
- Rotation : la charge verticale doit reposer sur un roulement plat de type « lazy susan », pas sur l'axe du servo. Le servo ne fournit alors que l'accélération et le frottement. Un MG996R convient aussi (même modèle, même calibration, pièces interchangeables).
- Butées mécaniques aux deux extrémités de l'inclinaison, réglées légèrement au-delà de 45° et 135°.

### Électronique — ESP32-CAM seul, pas de 2ᵉ microcontrôleur

GPIO libres avec caméra active et carte SD **non utilisée** (AI Thinker) :

| GPIO | Usage | Note |
|---|---|---|
| 14 | Servo rotation | Libre, non-strapping |
| 13 | Servo inclinaison | Libre, non-strapping |
| 15 | Capteur de présence optionnel | Strapping, mais acceptable en entrée |
| 12 | **Éviter** | Strapping : tension flash ; tiré haut au boot = échec de démarrage |
| 2, 0 | **Éviter** | Strapping, boot |
| 4 | LED flash | Partagé avec la SD ; utilisable comme éclairage, intensité à vérifier |
| 1, 3 | UART de programmation | |
| 16 | PSRAM | Indisponible |

- La caméra utilise le timer LEDC 0 pour XCLK. Les servos doivent utiliser un **autre timer LEDC** (50 Hz), à forcer dans le firmware.
- Les servos sont alimentés par une alimentation 5 V séparée (≥ 4 A : un MG996R peut tirer ~2,5 A en blocage), **jamais** par les GPIO ni le 5 V de l'ESP32-CAM. La masse est commune. Ajouter un condensateur de 1000 µF sur le rail servo et de 470 µF près de l'ESP32-CAM (sensible aux chutes de tension pendant le Wi-Fi).
- Signal servo en 3,3 V : accepté par la plupart des MG996R, à vérifier au premier test. Sinon, ajouter un adaptateur de niveau à ~1 €.
- Arrêt sécurisé : un interrupteur coupe le rail 5 V des servos.

### Budget estimé (prix indicatifs AliExpress/Amazon, non vérifiés)

| Composant | Estimation |
|---|---|
| 2× MG996R | 8–14 € |
| Alimentation 5 V 4 A + jack | 6–9 € |
| Roulement plat lazy susan 10–15 cm | 3–6 € |
| Condensateurs, borniers, câbles Dupont, interrupteur | 3–5 € |
| Programmeur ESP32-CAM-MB (si absent) | 2–4 € |
| Écran : téléphone/tablette existant | 0 € |
| Structure : carton/bois de récupération | 0–5 € |
| **Total** | **≈ 22–43 €** |

### Calibration

Les angles sont dans `config/settings.json` (`home`, `bins`, `angle_min`, `angle_max`) et validés au démarrage. Méthode prévue en Phase 6 :
1. Servos à `home`, puis montage du plateau à plat, orienté axe 0°.
2. Ajustement de chaque bac par pas de 1° via l'API de test des actionneurs.
3. Enregistrement des valeurs, puis 20 cycles par bac.

## Modules backend

| Fichier | Rôle |
|---|---|
| `app/settings.py` | Catégories, configuration validée |
| `app/cycle.py` | Décision multi-images, machine à états, sécurité des commandes |
| `app/sim.py` | Servos virtuels + injection de pannes (`timeout`, `nack`) |
| `app/db.py` | Événements SQLite, statistiques |
| `app/main.py` | API REST + WebSocket, sert `frontend/dist` |

## Modules frontend (`frontend/src`)

| Fichier | Rôle |
|---|---|
| `model.ts` | Types, catégories et couleurs, état → écran, géométrie du jumeau (testé dans `model.test.ts`) |
| `api.ts` | `fetch` + WebSocket avec reconnexion automatique |
| `Twin.tsx` | Jumeau numérique SVG (vue de dessus), partagé par le kiosque et le dashboard |
| `Kiosk.tsx` | Écran utilisateur, piloté uniquement par l'état du backend |
| `Dashboard.tsx` | Supervision, statistiques, simulation, historique, export CSV |

Routage par hash (`#/kiosk`), sans bibliothèque. Les positions affichées sont les positions **commandées** (cible pendant un mouvement, dernière position acquittée sinon), jamais présentées comme mesurées.
