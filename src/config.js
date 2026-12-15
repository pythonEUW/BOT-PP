require('dotenv').config();
const path = require('path');

/**
 * Configuration centrale, chargée depuis les variables d'environnement (.env).
 */
module.exports = {
    DISCORD_BOT_TOKEN: process.env.DISCORD_BOT_TOKEN,
    CLIENT_ID: process.env.CLIENT_ID,
    GUILD_ID: process.env.GUILD_ID,
    RIOT_API_KEY: process.env.RIOT_API_KEY,

    // Routing Riot : platform (euw1...) pour summoner/league, cluster (europe...) pour account/match
    RIOT_REGION: (process.env.RIOT_REGION || 'euw1').toLowerCase(),
    RIOT_REGION_CLUSTER: (process.env.RIOT_REGION_CLUSTER || 'europe').toLowerCase(),

    DB_PATH: process.env.DB_PATH
        ? path.resolve(process.env.DB_PATH)
        : path.join(__dirname, '..', '..', 'data', 'bot-pp.db'),

    // Live Client Data API : servie uniquement sur la machine où la game tourne,
    // avec un certificat SSL auto-signé (voir src/services/liveClient.js).
    LIVE_CLIENT_BASE_URL: process.env.LIVE_CLIENT_BASE_URL || 'https://127.0.0.1:2999',

    // Surveillance auto des games (fin de custom -> résumé + elo) via la Live Client API
    LIVE_WATCH_ENABLED: (process.env.LIVE_WATCH_ENABLED ?? 'true') !== 'false',
    LIVE_POLL_INTERVAL_MS: parseInt(process.env.LIVE_POLL_INTERVAL_MS || '3000', 10),
    // Une game live dont le temps de jeu réel est < cette durée (s) est ignorée
    // (remake, outil d'entraînement, partie custom quittée tôt...)
    LIVE_MIN_GAME_SECONDS: parseInt(process.env.LIVE_MIN_GAME_SECONDS || '300', 10),
    // Salon où poster le résumé de fin de game (optionnel)
    LIVE_RESULT_CHANNEL_ID: process.env.LIVE_RESULT_CHANNEL_ID || null,

    // Elo interne (classement du serveur)
    ELO_START: parseInt(process.env.ELO_START || '1000', 10),
    ELO_K: parseInt(process.env.ELO_K || '32', 10),

    // Rôles & salons vocaux utilisés par le draft / moveteam (refactor de l'ancien BOT-PP)
    // blue = côté bleu (ORDER), red = côté rouge (CHAOS)
    TEAM_ROLES: { blue: 'blue side', red: 'red side' },
    TEAM_VOICE_CHANNELS: { blue: 'BLUE SIDE', red: 'RED SIDE' },
};
