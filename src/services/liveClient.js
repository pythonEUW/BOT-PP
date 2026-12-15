const axios = require('axios');
const https = require('https');
const config = require('../config');

/**
 * Live Client Data API de Riot (aussi appelée "In-Game API").
 *
 * - Servie UNIQUEMENT sur la machine où une game est en cours : https://127.0.0.1:2999
 * - Certificat SSL auto-signé -> on désactive la vérification du certificat (httpsAgent).
 * - GET simples, réponses en JSON, préfixe /liveclientdata/.
 *
 * À ne pas confondre avec la LCU API (client avant-partie, port aléatoire + token).
 */

const agent = new https.Agent({ rejectUnauthorized: false });

const api = axios.create({
    baseURL: config.LIVE_CLIENT_BASE_URL,
    httpsAgent: agent, // certificat auto-signé du client LoL
    timeout: 3000,
    // On veut lire le body même sur erreur pour diagnostiquer
    validateStatus: (s) => s >= 200 && s < 500,
});

async function get(path) {
    const res = await api.get(path);
    return res.data;
}

/** true si une partie est en cours sur cette machine (sinon l'API ne répond pas). */
async function isGameRunning() {
    try {
        await get('/liveclientdata/gamestats');
        return true;
    } catch {
        return false;
    }
}

module.exports = {
    isGameRunning,

    // Endpoints /liveclientdata/*
    activePlayer:        () => get('/liveclientdata/activeplayer'),
    activePlayerAbilities: () => get('/liveclientdata/activeplayerabilities'),
    allGameData:         () => get('/liveclientdata/allgamedata'),
    eventData:           () => get('/liveclientdata/eventdata'),
    gameStats:           () => get('/liveclientdata/gamestats'),
    playerList:          () => get('/liveclientdata/playerlist'),
    playerItems:         (summonerName) => get(`/liveclientdata/playeritems/${encodeURIComponent(summonerName)}`),
    playerScores:        (summonerName) => get(`/liveclientdata/playerscores/${encodeURIComponent(summonerName)}`),
    playerMainRunes:     (summonerName) => get(`/liveclientdata/playermainrunes/${encodeURIComponent(summonerName)}`),
    // ⚠️ /liveclientdata/teamscores n'existe pas dans l'API officielle (404) :
    // le score par équipe se calcule depuis allgamedata.allPlayers[].scores.kills par team.
    teamScores:         () => get('/liveclientdata/teamscores'),

    // Instance axios exposée pour des endpoints supplémentaires si besoin
    api,
};
