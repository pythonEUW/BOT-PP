# bot-pp

Bot Discord **privé** pour notre serveur, en Node.js (discord.js v14), refactor de l'ancien repo [`BOT-PP`](https://github.com/pythonEUW/BOT-PP.git).

Il se branche sur la **Live Client Data API** de Riot (`https://127.0.0.1:2999`, servie uniquement sur la machine où une game tourne, certificat SSL auto-signé) pour récupérer les infos de la partie en cours, stocke tout dans une **BDD SQLite** (module `node:sqlite` embarqué, zéro dépendance native), et gère un **classement elo interne**, des **stats**, et l'**équilibrage d'équipes 5v5**.

## Fonctionnalités

| Zone | Commandes |
|---|---|
| Base (refactor BOT-PP) | `/ping`, `/draft` (2 capitaines, picks en serpent 1-2-2-1-1-2-2-1, rôles `blue side`/`red side` attribués au fil des picks), `/moveteam` (déplace vers les salons `BLUE SIDE`/`RED SIDE`), `/reset` (retire les rôles, admin) |
| Compte joueur | `/register <game_name> <tag_line>` (lien Discord ↔ Riot ID, seed de l'elo depuis le rang classé), `/settings lane` (lane principale/secondaire), `/settings show`, `/profile` |
| Elo / classement | `/leaderboard`, `/result <vainqueur>` (mise à jour manuelle via les rôles d'équipe), `/stats` (bilan 5v5, série, **winrate par mate**, dernières games LoL via match-v5) |
| Fin de game auto | Quand une game se termine sur la machine du bot (event `GameEnd` de la Live Client API) : **résumé posté dans un salon Discord** (`LIVE_RESULT_CHANNEL_ID`), **elo interne attribué** aux gagnants/perdants, match + stats enregistrés. `/live watch on\|off\|status` pour piloter la surveillance |
| Stats avancées | `/synergy @joueur` (winrate avec un mate précis), `/history [joueur]` (dernières games custom détectées, KDA, vainqueur) |
| Équilibrage 5v5 | `/balance` : split **optimal** (différence de somme minimale) à partir du salon vocal, source **elo interne** ou **elo LoL classé** (tier + LP), avec **filtre par classe** (`tier_min`/`tier_max`, ex: Gold → Platine) et répartition des **lanes** |
| Live Client Data API | `/live status \| players \| events \| me \| all \| watch` (game en cours sur la machine du bot) |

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
| `RIOT_REGION` | Platform routing **de secours** : `euw1`, `na1`, `kr`… (défaut `euw1`). La plateforme réelle de chaque compte est auto-détectée via `active-shards` (un compte EUNE n'est pas sur `euw1`) |
| `RIOT_REGION_CLUSTER` | Regional routing : `europe`, `americas`, `asia`… (défaut `europe`) |
| `DB_PATH` | Chemin de la BDD SQLite (défaut `./data/bot-pp.db`) |
| `ELO_START`, `ELO_K` | Elo de départ et coefficient K (défaut 1000 / 32) |
| `LIVE_WATCH_ENABLED` | Surveillance auto des games via `127.0.0.1:2999` (défaut `true`) |
| `LIVE_POLL_INTERVAL_MS` | Intervalle de poll de la Live Client API (défaut `3000`) |
| `LIVE_MIN_GAME_SECONDS` | Temps de jeu réel minimum (s) pour qu'une game soit enregistrée — remake, outil d'entraînement (`PRACTICETOOL`) et parties quittées tôt sont ignorées (défaut `300`) |
| `LIVE_RESULT_CHANNEL_ID` | Salon Discord où poster le résumé de fin de game (optionnel) |

## Live Client Data API (Riot)

Pendant une game, le client LoL sert en local :

- **URL** : `https://127.0.0.1:2999` (uniquement sur la machine qui joue)
- **Auth** : aucune, mais **certificat SSL auto-signé** → le bot désactive la vérification (`rejectUnauthorized: false`, voir `src/services/liveClient.js`)
- **Format** : GET simples, JSON, préfixe `/liveclientdata/`

Endpoints utilisés : `/activeplayer`, `/activeplayerabilities`, `/allgamedata`, `/eventdata`, `/gamestats`, `/playerlist`, `/playeritems/:name`, `/playerscores/:name`, `/playermainrunes/:name`.

> ℹ️ Notes sur les schémas : `/activeplayer` ne contient **pas** `championName` ni le KDA (champion/niveau/scores du joueur local → `allgamedata.activePlayer`, KDA/CS → `playerscores/{summonerName}`) ; les niveaux de sorts sont `activeplayerabilities.Q.abilityLevel` etc. ; il n'existe pas d'endpoint fiable de score d'équipe, le score est calculé en sommant les `scores.kills` de `allgamedata.allPlayers` par équipe. À la fin d'une game, seules les vraies games sont enregistrées : mode `PRACTICETOOL`/tutoriel exclu, équipe vide exclue, et temps de jeu réel < `LIVE_MIN_GAME_SECONDS` (défaut 300 s) exclu (remake, partie quittée tôt…).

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
│   ├── elo.js             # elo interne, seed depuis le rang, split optimal 5v5, lanes
│   ├── gameMonitor.js     # détection fin de game (event GameEnd) -> résumé + elo auto
│   └── synergy.js         # winrate par mate depuis l'historique des matchs
├── commands/              # /ping /register /settings /profile /leaderboard /stats
│                          # /balance /draft /moveteam /reset /result /live /synergy /history
└── utils/                 # constantes (lanes, tiers), formatage, helpers d'équipes, embeds
```

### Schéma BDD (SQLite via `node:sqlite`, `data/bot-pp.db`)

- **players** : `discord_id` (PK), Riot ID (`game_name`, `tag_line`, `puuid`, `summoner_id`), lanes, `elo`/`peak_elo`, `wins`/`losses`, dernier rang connu (`rank_tier`/`rank_division`/`rank_lp`)
- **matches** : un 5v5 joué (équipes en JSON, vainqueur, elos moyens) — alimente le classement et les stats de synergie
- **game_events** : événements live enregistrés depuis `/liveclientdata/eventdata`
- **live_games** : games détectées automatiquement à la fin (vainqueur, durée, stats par joueur en JSON, deltas d'elo) — alimente `/history`

## Workflow d'un 5v5

```
/balance  (ou /draft)  ->  rôles team 1 / team 2 attribués
/moveteam              ->  tout le monde dans TEAM 1 / TEAM 2
... game custom sur la machine du bot ...
   ->  à la fin, le bot détecte la fin (event GameEnd), poste le résumé
       dans LIVE_RESULT_CHANNEL_ID et attribue les elos automatiquement
/result <vainqueur>   ->  idem manuellement (si le bot n'est pas sur la machine)
/leaderboard /stats /synergy /history  ->  classement, stats, winrates
```

## Roadmap

- [x] Record automatique des events live (`/liveclientdata/eventdata`) pendant la game
- [x] Détection de fin de game custom -> résumé Discord + elo interne auto + `/history`
- [x] Stats de synergie (winrate avec chaque mate) : `/stats` + `/synergy`
- [ ] Historique des games LoL par joueur (KDA moyen, champions favoris) plus poussé
- [ ] Pronostics / prédiction de victoire avant la game (elo des deux équipes)
- [ ] Persistance multi-machines (relai de la Live Client API vers le serveur du bot)
