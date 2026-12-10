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
| Modes | Un seul code métier, adaptateur actionneurs injecté | `SimActuators` (simulation) ou `HttpActuators` (`POST /servo` sur l'ESP32-CAM). En mode `hardware`, les routes `/api/simulate/*` répondent 409. |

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

| Rotation | Inclinaison 45° | Inclinaison 135° |
|---|---|---|
| 45° | Papier-carton | Métal |
| 135° | Autres | Plastique |

Les bacs sont en quadrants, cloisons à 0°, 90°, 180° et 270°. Repos : rotation 0°, inclinaison 90° (à plat). Plan coté : `docs/materiel/MECANIQUE.md`.

Avantages :
- Rotation de 0 à 135° seulement : un servo standard 180° à position absolue suffit, avec marge.
- Pas de câble torsadé ni de bague collectrice : le câble du servo d'inclinaison garde une boucle de mou.
- Rotation 2× plus courte qu'un plateau tournant sur 270°, donc cycle plus rapide.

Rejeté : servo 360° continu, car il n'a pas de retour de position et ne peut pas atteindre un bac de façon répétable. Alternative possible : servo 270° avec bacs à 0/90/180/270 et inclinaison d'un seul côté. Elle ne demande aucun changement de code, seulement les angles de `config/settings.json`.

### Couple (estimation, à confirmer en Phase 6)

- Servos retenus : **MG90S** (~2,2 kg·cm, pignons métal), achetés au Maroc.
- Inclinaison : plateau de 20 cm penché à 45°, déchet au bout à 10 × cos 45° ≈ 7 cm de l'axe. Avec une marge ×2, la limite est d'environ **150 g** (canette ≈ 15 g, bouteille vide ≈ 25 g). L'axe passe par le centre de gravité du plateau vide.
- Rotation : la charge verticale repose sur un roulement plat de type « lazy susan », pas sur l'axe du servo. Le servo ne fournit que l'accélération et le frottement, via un entraîneur à jeu.
- Si le MG90S est trop faible : MG996R (~9 kg·cm), même câblage et même code, mais alimentation 5 V 4 A.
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

- La caméra utilise le timer LEDC 0 pour XCLK. Le firmware pilote les servos par l'API IDF sur le **timer LEDC 1, canaux 2 et 3** (50 Hz, 14 bits, horloge APB comme la caméra).
- Alimentation : chargeur USB 5 V 3 A sur une breadboard, **jamais** par les GPIO, le 5 V de l'ESP32-CAM ou le PC. La masse est commune. Condensateur de 1000 µF sur le rail servo et de 470 µF près de l'ESP32-CAM (sensible aux chutes de tension pendant le Wi-Fi). Schéma : `docs/materiel/CABLAGE.md`.
- Signal servo en 3,3 V : accepté par la plupart des MG90S, à vérifier au premier test. Sinon, ajouter un adaptateur de niveau.
- Arrêt : l'interrupteur MTS-102 coupe tout (servos et ESP32-CAM). Le backend voit alors la carte injoignable et passe en ERROR.

### Protocole servo (firmware)

- `POST /servo?id=<id>&axis=rotation|tilt&angle=<deg>` sur le port 80. Réponse `{"id", "ok": true}` une fois le mouvement fini, ou `{"id", "ok": false, "error"}`. L'ack veut dire « commandé et minuté » : un servo ne renvoie pas sa position.
- Vitesse limitée à 120°/s, puis 200 ms de stabilisation.
- Aucune impulsion au démarrage : le plateau ne bouge pas tant que le backend ne l'a pas remis à zéro. Le backend le fait une fois au démarrage en mode `hardware` (inclinaison 90°, puis rotation 0°) ; après une erreur, seulement sur `POST /api/reset`.
- Refus côté firmware : rotation si le plateau n'est pas à plat (à plus de 10° de 90°, ou inconnu) ; inclinaison vers un bac si la rotation est inconnue ; angle hors limites (rotation 0–180°, inclinaison 30–150°) ; `id` hors `[A-Za-z0-9_-]`.

### Budget (Maroc)

| Composant | Prix |
|---|---|
| 2× MG90S, condensateurs, fils Dupont, breadboard, interrupteur (panier shop4makers) | 128 DH + 20 DH de livraison |
| Chargeur USB 5 V 3 A | 40–60 DH (estimation) |
| Roulement lazy susan 10 cm | à trouver (ou récupéré sur le plateau bambou Marjane, 27 DH) |
| Écran : téléphone/tablette existant | 0 DH |
| Structure : bois, carton, bacs de récupération | 0–50 DH (estimation) |

### Calibration

Les angles sont dans `config/settings.json` (`home`, `bins`, `angle_min`, `angle_max`) et validés au démarrage. Méthode prévue en Phase 6 :
1. Servos à `home`, puis montage du plateau à plat, orienté axe 0°.
2. Ajustement de chaque bac par pas de 1° avec `POST /servo` sur l'ESP32, backend arrêté.
3. Enregistrement des valeurs, puis 20 cycles par bac.

## Modules backend

| Fichier | Rôle |
|---|---|
| `app/settings.py` | Catégories, configuration validée |
| `app/cycle.py` | Décision multi-images, machine à états, sécurité des commandes |
| `app/sim.py` | Servos virtuels + injection de pannes (`timeout`, `nack`) |
| `app/hardware.py` | Servos réels : `POST /servo` sur l'ESP32-CAM, panne réseau = refus (`ok: false`) |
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
