const axios = require('axios');
const config = require('../config');
const { QUEUE_SOLO } = require('../utils/constants');

/**
 * Riot Games API (avec clé RIOT_API_KEY) :
 *  - cluster régional (europe...) : compte Riot ID, historique des matchs
 *  - plateforme (euw1...) : summoner, rang classé (league)
 * Doc : https://developer.riotgames.com/apis
 */

const platformApi = axios.create({
    baseURL: `https://${config.RIOT_REGION}.api.riotgames.com`,
    headers: { 'X-Riot-Token': config.RIOT_API_KEY },
    timeout: 10000,
});

const clusterApi = axios.create({
    baseURL: `https://${config.RIOT_REGION_CLUSTER}.api.riotgames.com`,
    headers: { 'X-Riot-Token': config.RIOT_API_KEY },
    timeout: 10000,
});

function riotError(err, fallback) {
    if (err.response) {
        const status = err.response.status;
        if (status === 404) return new Error('Introuvable (404) côté API Riot.');
        if (status === 401 || status === 403) return new Error('Clé RIOT_API_KEY invalide ou expirée (401/403).');
        return new Error(`API Riot : erreur ${status}.`);
    }
    return new Error(fallback || 'API Riot injoignable.');
}

/** Compte Riot via Riot ID (gameName#TAG) -> { puuid, gameName, tagLine } */
async function getAccountByRiotId(gameName, tagLine) {
    try {
        const res = await clusterApi.get(
            `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`
        );
        return res.data;
    } catch (err) {
        throw riotError(err, `Aucun compte Riot trouvé pour ${gameName}#${tagLine}.`);
    }
}

/** Summoner via PUUID -> { id, puuid, summonerLevel, ... } */
async function getSummonerByPuuid(puuid) {
    try {
        const res = await platformApi.get(`/lol/summoner/v4/summoners/by-puuid/${puuid}`);
        return res.data;
    } catch (err) {
        throw riotError(err);
    }
}

/** Entrées classées du summoner -> liste (on filtre ensuite RANKED_SOLO_5x5) */
async function getLeagueEntries(summonerId) {
    try {
        const res = await platformApi.get(`/lol/league/v4/entries/by-summoner/${summonerId}`);
        return res.data;
    } catch (err) {
        throw riotError(err);
    }
}

/** Entrée RANKED_SOLO_5x5 uniquement, ou null si non classé */
async function getSoloQueueEntry(summonerId) {
    const entries = await getLeagueEntries(summonerId);
    return entries.find(e => e.queueType === QUEUE_SOLO) || null;
}

/** IDs des derniers matchs du joueur (match-v5, cluster régional) */
async function getMatchIds(puuid, count = 5) {
    try {
        const res = await clusterApi.get(`/lol/match/v5/matches/by-puuid/${puuid}/ids`, {
            params: { count, start: 0 },
        });
        return res.data;
    } catch (err) {
        throw riotError(err);
    }
}

/** Détail d'un match (match-v5) */
async function getMatch(matchId) {
    try {
        const res = await clusterApi.get(`/lol/match/v5/matches/${matchId}`);
        return res.data;
    } catch (err) {
        throw riotError(err);
    }
}

/**
 * Profil Riot complet d'un Riot ID : compte + summoner + entrée solo queue.
 */
async function getRiotProfile(gameName, tagLine) {
    const account = await getAccountByRiotId(gameName, tagLine);
    const summoner = await getSummonerByPuuid(account.puuid);
    let soloQueue = null;
    try {
        soloQueue = await getSoloQueueEntry(summoner.id);
    } catch {
        soloQueue = null; // rang classé indisponible -> on laisse null
    }
    return { account, summoner, soloQueue };
}

/** Extrait le participant d'un match-v5 pour un puuid (stats KDA, win...) */
function findParticipant(match, puuid) {
    return match?.info?.participants?.find(p => p.puuid === puuid) || null;
}

module.exports = {
    getAccountByRiotId,
    getSummonerByPuuid,
    getLeagueEntries,
    getSoloQueueEntry,
    getMatchIds,
    getMatch,
    getRiotProfile,
    findParticipant,
    hasApiKey: () => Boolean(config.RIOT_API_KEY),
};
