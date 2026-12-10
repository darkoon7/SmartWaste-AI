# Mécanique : plateau tournant et basculant

![Plan mécanique](mecanique.svg)

## Principe

Quatre bacs fixes sont posés en quadrants. Des cloisons les séparent à 0°, 90°, 180° et 270°. Le plateau tourne d'abord vers la diagonale du bac, puis penche d'un côté ou de l'autre.

| Bac | Rotation | Inclinaison |
|---|---|---|
| Métal | 45° | 135° |
| Papier-carton | 45° | 45° |
| Plastique | 135° | 135° |
| Autres | 135° | 45° |
| Repos | 0° | 90° (à plat) |

Ces angles viennent de `config/settings.json` et seront recalés sur la vraie machine. Un cycle suit toujours cet ordre : rotation, inclinaison, pause, retour à plat, retour à 0°. Le plateau revient à plat avant chaque rotation, et le firmware refuse lui aussi une rotation tant que le plateau n'est pas à plat.

## Ce qui change par rapport au premier concept

- **Le roulement porte le poids.** Le roulement « lazy susan » de 10 cm porte le plateau tournant et tout ce qu'il y a dessus. Le servo de rotation se contente de le faire tourner.
- **Entraînement avec du jeu.** Le palonnier du servo de rotation s'emboîte dans un entraîneur collé sous le plateau tournant, avec environ 0,5 mm de jeu. Il n'est pas vissé. Le roulement et le servo ne sont jamais parfaitement alignés, et un montage rigide tordrait l'axe du servo.
- **Petit plateau tournant, long plateau basculant.** Le plateau tournant fait 12 cm de diamètre et le plateau basculant 20 cm de long. Penché à 45°, le bout du plateau dépasse de 1 cm le bord du plateau tournant (7,1 cm contre 6 cm) : le déchet ne retombe pas sur le mécanisme.
- **Collerette fixe à 4 cloisons.** Un anneau incliné, qui ne tourne pas, entoure le plateau tournant. Il reçoit le déchet et le guide dans le bon bac. Il protège aussi le roulement et les servos. Garde au plus 1 cm de jeu entre la collerette et le plateau tournant.
- **Axe au centre de gravité.** L'axe d'inclinaison passe par le centre de gravité du plateau vide, 9,5 cm au-dessus du plateau tournant. Le servo ne porte alors que le déchet.
- **Supports coaxiaux.** Le servo d'inclinaison est fixé sur un support. De l'autre côté, une vis M3 sert de pivot. Perce les deux supports ensemble, serrés l'un contre l'autre, pour que les trous soient alignés.
- **Butées.** Des cales sous le plateau l'arrêtent un peu au-delà de 45° de chaque côté. Deux butées arrêtent la rotation à −10° et à 145° : elles protègent le câble du servo d'inclinaison si on tourne le plateau à la main.
- **Câble du servo d'inclinaison.** Il passe par un trou de 10 mm, décalé de 2 cm du centre, avec 10 cm de mou en boucle. La rotation ne dépasse jamais 135° : pas besoin de contact tournant.
- **Caméra sur potence fixe.** Elle est placée à 25–30 cm au-dessus du plateau et ne touche jamais la partie tournante.
- **Surface du plateau.** Utilise une surface lisse (PVC, plexiglas ou contreplaqué verni) pour que le déchet glisse, de couleur unie et mate pour que la détection de présence voie bien l'objet.

## Cotes proposées

| Pièce | Cote | Matière |
|---|---|---|
| Socle | 40 × 40 cm | MDF ou contreplaqué 10–15 mm |
| Colonne | 8 × 8 cm, h 14,5 cm | Boîte en contreplaqué 5 mm, ou impression 3D |
| Roulement lazy susan | 10 cm | Acier, à billes |
| Plateau tournant | Ø 12 cm | Contreplaqué 5 mm |
| Supports (× 2) | 2 × 1,5 cm, h 10,5 cm, entraxe 11 cm | Bois ou impression 3D |
| Plateau basculant | 20 × 9 cm, 3 mm, rebords 1,5 cm sur les grands côtés | PVC, plexiglas ou contreplaqué |
| Collerette | Ø intérieur 14 cm, Ø extérieur 30 cm, pente 30–35° | Carton plume, PVC ou impression 3D |
| Bacs (× 4) | ≈ 17 × 17 cm, h ≈ 12 cm | Boîtes de récupération |
| Potence caméra | h ≈ 55 cm, bras jusqu'au centre | Tasseau ou tube |

Le plateau tournant en bambou de Marjane (23 cm) est trop large pour servir tel quel. Si son roulement est un anneau métallique vissé, récupère cet anneau et monte-le sous un disque de 12 cm.

## Couple

- **Inclinaison** : un MG90S donne environ 2,2 kg·cm. Penché à 45°, un déchet au bout du plateau agit à 10 cm × cos 45° ≈ 7 cm de l'axe. Avec une marge ×2, la limite est d'environ **150 g**. Une canette pèse environ 15 g, une bouteille vide 25 g, un carton 10 à 50 g.
- **Rotation** : le roulement porte le poids ; le servo ne lutte que contre le frottement et l'inertie.
- **Si c'est trop faible** : passe au MG996R. Le câblage et le code ne changent pas, mais il faut alors une alimentation 5 V 4 A, car un MG996R bloqué tire environ 2,5 A.

## Ordre de montage

1. Fixe la colonne sur le socle. Fixe le servo de rotation sous le dessus de la colonne, son axe au centre.
2. Centre le roulement sur la colonne. Perce un trou de 12 mm au centre pour l'axe du servo.
3. Avant de poser les palonniers, câble l'ensemble ([CABLAGE.md](CABLAGE.md)), flashe le firmware et démarre le backend en mode matériel. Le backend met l'inclinaison à 90° et la rotation à 0° : les servos sont à leur position de référence.
4. Colle l'entraîneur sous le plateau tournant, le plateau orienté vers une cloison (0°). Emboîte-le sur le palonnier de rotation.
5. Monte les supports et le servo d'inclinaison. Fixe le palonnier d'inclinaison avec le plateau à plat.
6. Pose la collerette, les cloisons, les bacs et la potence de la caméra.
7. Calibre les angles.

## Calibration

1. Arrête le backend. Envoie des commandes à la main, comme indiqué dans [CABLAGE.md](CABLAGE.md#tester-les-servos-sans-le-backend) : inclinaison 90, rotation 45, puis inclinaison 135. Regarde quel bac reçoit le déchet. Ajuste les angles par pas de 1 à 5°.
2. Si le plateau part du mauvais côté, échange 45° et 135° pour l'inclinaison des bacs concernés.
3. Si le servo de rotation grogne ou chauffe à 0°, il force sur sa butée interne. Décale alors toutes les rotations de +10° : repos 10°, bacs 55° et 145°.
4. Reporte les angles dans `config/settings.json` (`home`, `bins`).
5. Redémarre le backend en mode matériel, puis fais 20 cycles par bac avec de vrais déchets.
