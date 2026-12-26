# Airlo · Méthode de transformation OpenWeather · 1.3.16

Version du 26 décembre 2026. Cette méthode permet de reproduire les transformations des données OpenWeather effectuées par le serveur pour Airlo 1.3.16. Elle ne contient ni données réelles ni identifiants de connexion.

## Exécuter les quatre exemples hors connexion

Décompressez l’archive. Dans ce dossier, avec Node.js 24 ou ultérieur, lancez `node --test reproduce.test.mjs`. Aucun module à installer. Les quatre tests utilisent exclusivement les données fictives définies dans ce fichier et vérifient les sorties attendues.

| Flux | Ressource OpenWeather 2.5 | Opérations illustrées |
| --- | --- | --- |
| weather/current | weather | Vent en km/h, code météo principal |
| weather/forecast | forecast | Prévisions à trois heures, probabilité en %, cumul pluie et neige en mm |
| air/forecast | air_pollution/forecast | Concentrations horaires de cinq polluants, zéro conservé |
| air/history-pair | air_pollution/history | Deux échéances consécutives, H−1 et H |

## Reproduire une réponse

1. Appelez `job` avec le flux, le point de recherche et l’instant en millisecondes UTC. La météo utilise les coordonnées arrondies au centième et les unités métriques. Les concentrations Air conservent les coordonnées du point. Les bornes de la requête historique sont en secondes Unix.
2. Passez à `envelope` le résultat de `job`, la réponse OpenWeather, la date de collecte en millisecondes, la politique `defaults`, le nom « OpenWeather » et l’identifiant de réponse à reproduire. Sans identifiant, un UUID est généré. Les fonctions de `transform.ts` définissent les conversions, les états des champs, la sélection des échéances et la validité.
3. Pour la livraison, `delivered` applique la date de mise en cache au format ISO (ou null) et un booléen indiquant une lecture depuis le cache. Ces métadonnées sont fournies par le serveur.

L’AQI est calculé séparément sur le téléphone. Les températures horaires WeatherAPI et les autres fournisseurs ne relèvent pas de cette méthode. Consultez LICENCES.md pour les attributions et les licences.

La version 1.3.17 conserve les transformations de la 1.3.16. [Méthode et téléchargement gratuit](https://www.melchior.pm/airlo/methode-openweather/).
