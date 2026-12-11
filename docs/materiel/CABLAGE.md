# Câblage : alimentation, servos, ESP32-CAM

![Schéma de câblage](cablage.svg)

Plan trou par trou pour la breadboard 400 points : [fabrication/breadboard.svg](fabrication/breadboard.svg). Le tableau des fils et les tests pas à pas sont dans la Phase A du guide [fabrication/guide.pdf](fabrication/guide.pdf). Ces 3 pages seules, à imprimer : [fabrication/cablage.pdf](fabrication/cablage.pdf) (imprimé depuis `guide.html?only=cablage`).

Alimentation par le secteur, sans batterie. Les servos prennent le 5 V sur la breadboard, jamais sur l'ESP32-CAM ni sur le PC. Toutes les masses (GND) sont reliées.

## Matériel

| Pièce | Qté | Rôle |
|---|---|---|
| Chargeur USB 5 V 3 A (2 A minimum) | 1 | Alimente tout |
| Vieux câble USB, coupé, ≤ 50 cm | 1 | Rouge = +5 V, noir = GND ; vert et blanc inutilisés |
| Interrupteur MTS-102 | 1 | Coupe tout (servos + ESP32-CAM) |
| Breadboard 400 points | 1 | Rangées + et − |
| Condensateur 1000 µF 16 V (C1) | 1 | Absorbe les pics des servos |
| Condensateur 470 µF 16 V (C2) | 1 | Stabilise l'alimentation de l'ESP32-CAM |
| Servo MG90S 180° | 2 | Rotation (IO14) et inclinaison (IO13) |
| Fils Dupont mâle-mâle | ~6 | Servos vers breadboard |
| Fils Dupont mâle-femelle | ~4 | Broches de l'ESP32-CAM vers breadboard |
| Gaine thermorétractable, fer à souder | – | Soudures de l'interrupteur et du câble USB |
| Carte ESP32-CAM-MB | 1 | Seulement pour flasher le firmware |

## Connexions

| # | De | Vers | Fil |
|---|---|---|---|
| 1 | Câble USB, fil rouge | Interrupteur, broche du milieu **C** (soudure) | rouge |
| 2 | Interrupteur, broche **A** | Rail **+** | rouge |
| 3 | Câble USB, fil noir | Rail **−** | noir |
| 4 | C1 1000 µF | Rail + (patte longue) et rail − (bande) | – |
| 5 | Servo rotation : marron / rouge / orange | Rail − / rail + / **IO14** | Dupont |
| 6 | Servo inclinaison : marron / rouge / orange | Rail − / rail + / **IO13** | Dupont |
| 7 | ESP32-CAM **5V** et **GND** | Rail + et rail − | Dupont M-F |
| 8 | C2 470 µF | Entre les fils 5V et GND de l'ESP32-CAM, là où ils arrivent sur la breadboard | – |

Pour un signal (fil orange) : enfonce un fil mâle-mâle dans la prise du servo et dans une rangée libre de la breadboard. Relie ensuite la broche IO de l'ESP32-CAM à la même rangée avec un fil mâle-femelle.

Sur l'ESP32-CAM, la rangée qui sert est : `5V, GND, IO12, IO13, IO15, IO14, IO2, IO4`. Vérifie les noms imprimés sur ta carte. Ne branche rien sur IO12 : la carte ne démarre plus si cette broche est tirée vers le haut. Sur l'autre rangée, la broche `VCC` est une sortie : ne l'alimente pas.

## Première mise sous tension

1. Interrupteur sur OFF. Ne branche que le chargeur, le câble et l'interrupteur.
2. Interrupteur sur ON. Mesure entre le rail + et le rail − (calibre DCV 20) : tu dois lire **5,0 à 5,2 V**. Une valeur négative veut dire + et − inversés : corrige avant tout.
3. Interrupteur sur OFF. Branche C1, C2, les deux servos et l'ESP32-CAM.
4. Interrupteur sur ON. Les servos ne bougent pas : le firmware attend la première commande du backend. Le servo de rotation peut tressaillir une fois, car IO14 bouge pendant le démarrage de l'ESP32.
5. Lance le backend en mode matériel (voir plus bas) : il met le plateau à plat (inclinaison 90°), puis tourne à 0°.

## Pièges

- **Câble USB fin ou long** : il fait chuter la tension quand un servo force. L'ESP32-CAM redémarre alors en plein mouvement. Garde le câble court (≤ 50 cm), de préférence un câble « charge rapide » aux fils plus gros. Les deux condensateurs aident aussi.
- **Fils multibrins du câble USB** : ils s'écrasent dans la breadboard et font de mauvais contacts. Étame-les à la soudure, ou soude-les sur une broche mâle.
- **Rails de la breadboard** : sur certaines breadboards, ils sont coupés au milieu. Vérifie la continuité d'un bout à l'autre au multimètre.
- **Flasher le firmware** : retire l'ESP32-CAM de ses fils, pose-la sur la carte MB, branche l'USB au PC. Ne relie jamais en même temps la carte MB et le rail 5 V : les deux alimentations se battraient.
- **Couper l'interrupteur** : cela coupe aussi l'ESP32-CAM. Le backend voit alors la carte injoignable et passe en ERROR. Après remise sous tension, clique sur « Réinitialiser » dans le tableau de bord.

## Tester les servos sans le backend

Arrête d'abord le backend : sinon, la position qu'il croit connaître devient fausse. Dans PowerShell :

```powershell
Invoke-RestMethod -Method Post "http://smartwaste-cam.local/servo?id=t1&axis=tilt&angle=90"
```

```powershell
Invoke-RestMethod -Method Post "http://smartwaste-cam.local/servo?id=t2&axis=rotation&angle=45"
```

```powershell
Invoke-RestMethod http://smartwaste-cam.local/status
```

Réponse attendue : `{"id":"t1","ok":true}`. Le firmware refuse un mouvement (`"ok":false` avec la raison) dans ces cas :

- une rotation pendant que le plateau n'est pas à plat (inclinaison à plus de 10° de 90°, ou inconnue depuis le démarrage) ;
- une inclinaison vers un bac pendant que la rotation est inconnue depuis le démarrage ;
- un angle hors limites : rotation 0 à 180°, inclinaison 30 à 150° ;
- un `id` contenant autre chose que des lettres, des chiffres, `-` ou `_`.

`/status` donne les derniers angles commandés (`null` = jamais commandé depuis le démarrage). Ce ne sont pas des angles mesurés : un servo ne renvoie pas sa position.

## Passer en mode matériel

1. Flashe le firmware (`firmware/esp32_cam/esp32_cam.ino`) en suivant la procédure du `README.md`.
2. Dans `config/settings.json`, mets `"mode": "hardware"`. `actuators_url` vaut déjà `http://smartwaste-cam.local`. Si la résolution de ce nom est lente, mets plutôt l'adresse IP affichée par la carte au démarrage.
3. Lance `.\scripts\start.ps1`. Au démarrage, le backend met le plateau à plat puis tourne à 0°. Si la carte ne répond pas, il reste en ERROR : allume la carte, puis clique sur « Réinitialiser ».

En mode matériel, les boutons de simulation sont masqués et l'API les refuse (code 409), pour ne jamais mélanger des dépôts simulés avec des mouvements réels.
