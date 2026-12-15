# bot-pp

Bot Discord **privé** pour notre serveur, en Node.js (discord.js v14), refactor de l'ancien repo [`BOT-PP`](https://github.com/pythonEUW/BOT-PP.git).

Il se branche sur la **Live Client Data API** de Riot (`https://127.0.0.1:2999`, servie uniquement sur la machine où une game tourne, certificat SSL auto-signé) pour récupérer les infos de la partie en cours, stocke tout dans une **BDD SQLite** (module `node:sqlite` embarqué, zéro dépendance native), et gère un **classement elo interne**, des **stats**, et l'**équilibrage d'équipes 5v5**.

## Fonctionnalités

| Zone | Commandes |
|---|---|
| Base (refactor BOT-PP) | `/ping`, `/draft` (2 capitaines, picks en serpent, rôles `team 1`/`team 2`), `/moveteam` (déplace vers les salons `TEAM 1`/`TEAM 2`), `/reset` (retire les rôles, admin) |
| Compte joueur | `/register <game_name> <tag_line>` (lien Discord ↔ Riot ID, seed de l'elo depuis le rang classé), `/settings lane` (lane principale/secondaire), `/settings show`, `/profile` |
| Elo / classement | `/leaderboard`, `/result <vainqueur>` (met à jour les elos après un 5v5 via les rôles d'équipe), `/stats` (bilan 5v5 + dernières games LoL via match-v5) |
| Équilibrage 5v5 | `/balance` : split **optimal** (différence de somme minimale) à partir du salon vocal, source **elo interne** ou **elo LoL classé** (tier + LP), avec **filtre par classe** (`tier_min`/`tier_max`, ex: Gold → Platine) et répartition des **lanes** |
| Live Client Data API | `/live status \| players \| events \| me \| all` (game en cours sur la machine du bot) |

## Installation

```bash
npm install            # Node >= 22.5 requis (SQLite embarqué via node:sqlite)
cp .env.example .env   # puis remplir les valeurs
npm run deploy         # enregistre les commandes slash sur le serveur privé (GUILD_ID)
npm start              # lance le bot
```

### `.env`

| Variable | Description |
|---|---|
| `DISCORD_BOT_TOKEN` | Token du bot (Developer Portal) |
| `CLIENT_ID` | ID de l'application Discord |
| `GUILD_ID` | ID du serveur privé (déploiement des commandes slash) |
| `RIOT_API_KEY` | Clé API Riot (compte, rang classé, match-v5) — https://developer.riotgames.com/ |
| `RIOT_REGION` | Platform routing : `euw1`, `na1`, `kr`… (défaut `euw1`) |
| `RIOT_REGION_CLUSTER` | Regional routing : `europe`, `americas`, `asia`… (défaut `europe`) |
| `DB_PATH` | Chemin de la BDD SQLite (défaut `./data/bot-pp.db`) |
| `ELO_START`, `ELO_K` | Elo de départ et coefficient K (défaut 1000 / 32) |

## Live Client Data API (Riot)

Pendant une game, le client LoL sert en local :

- **URL** : `https://127.0.0.1:2999` (uniquement sur la machine qui joue)
- **Auth** : aucune, mais **certificat SSL auto-signé** → le bot désactive la vérification (`rejectUnauthorized: false`, voir `src/services/liveClient.js`)
- **Format** : GET simples, JSON, préfixe `/liveclientdata/`

Endpoints utilisés : `/activeplayer`, `/activeplayerabilities`, `/allgamedata`, `/eventdata`, `/gamestats`, `/playerlist`, `/playeritems/:name`, `/playerscores/:name`, `/playermainrunes/:name`, `/teamscores`.

> ⚠️ Le bot doit tourner **sur la machine du joueur** dont on veut lire la game (`/live` interroge `127.0.0.1`). À ne pas confondre avec la **LCU API** (client avant-partie, port aléatoire + token).

## Architecture

```
src/
├── index.js               # client discord.js + handler de commandes slash
├── deploy-commands.js     # npm run deploy -> enregistre les commandes sur GUILD_ID
├── config.js              # env (.env)
├── db/database.js         # SQLite (node:sqlite embarqué) : players, matches, game_events
├── services/
│   ├── riotApi.js         # Riot Games API (compte, summoner, league, match-v5)
│   ├── liveClient.js      # Live Client Data API 127.0.0.1:2999 (cert auto-signé)
│   └── elo.js             # elo interne, seed depuis le rang, split optimal 5v5, lanes
├── commands/              # /ping /register /settings /profile /leaderboard /stats
│                          # /balance /draft /moveteam /reset /result /live
└── utils/                 # constantes (lanes, tiers), formatage, helpers d'équipes
```

### Schéma BDD (SQLite via `node:sqlite`, `data/bot-pp.db`)

- **players** : `discord_id` (PK), Riot ID (`game_name`, `tag_line`, `puuid`, `summoner_id`), lanes, `elo`/`peak_elo`, `wins`/`losses`, dernier rang connu (`rank_tier`/`rank_division`/`rank_lp`)
- **matches** : un 5v5 joué (équipes en JSON, vainqueur, elos moyens)
- **game_events** : événements live enregistrés depuis `/liveclientdata/eventdata`

## Workflow d'un 5v5

```
/balance  (ou /draft)  ->  rôles team 1 / team 2 attribués
/moveteam              ->  tout le monde dans TEAM 1 / TEAM 2
... game ...
/result <vainqueur>   ->  elos mis à jour + match enregistré
/leaderboard           ->  nouveau classement
```

## Roadmap

- [ ] Record automatique des events live (`/liveclientdata/eventdata`) pendant la game
- [ ] Historique des games LoL par joueur (KDA moyen, champions favoris) plus poussé
- [ ] Pronostics / prédiction de victoire avant la game (elo des deux équipes)
- [ ] Persistance multi-machines (relai de la Live Client API vers le serveur du bot)
