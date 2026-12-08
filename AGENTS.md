# AGENTS.md — règles pour les assistants IA

Lire d'abord `PROJECT_STATUS.md` (état, prochaine étape), puis `ARCHITECTURE.md` si besoin. Ne pas relire tout le projet.

## Règles

- Solution la plus simple qui fonctionne. Pas de Docker, broker, cloud, microservice ou dépendance sans besoin démontré.
- Un seul code métier pour la simulation et le matériel. Le matériel passe par un adaptateur qui implémente `Actuators.command(cmd_id, axis, angle) -> ack` (`backend/app/cycle.py`).
- Ne jamais confondre simulé et physique : le champ `mode` est enregistré sur chaque événement ; `sorted` = commandes acquittées, pas chute vérifiée.
- `UNKNOWN` n'est jamais converti en `other`. Un cas incertain ne fait jamais bouger le plateau.
- Après une erreur matérielle : aucun mouvement automatique ni nouvelle tentative de commande.
- Toujours remettre le plateau à l'horizontale avant de tourner.
- Aucune statistique inventée : tout vient de la table `events`.
- Aucun secret dans Git (identifiants Wi-Fi dans `firmware/**/secrets.h`, ignoré).
- Ne jamais annoncer une fonctionnalité terminée sans test exécuté. Mettre à jour `PROJECT_STATUS.md` après chaque étape.
- Les scripts `.ps1` restent en ASCII : PowerShell 5.1 lit mal l'UTF-8 sans BOM.

## Conventions

- Code et identifiants en anglais ; documentation en français.
- Tests : `.\scripts\test.ps1` (pytest, `backend/tests`).
- Configuration : `config/settings.json`, validée par `backend/app/settings.py`.
