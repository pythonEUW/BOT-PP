const axios = require('axios');
const config = require('../config');
const { QUEUE_SOLO } = require('../utils/constants');

/**
 * Riot Games API (avec clé RIOT_API_KEY) :
 *  - cluster régional (europe...) : compte Riot ID, active-shards, historique des matchs
 *  - plateforme (euw1, eun1...) : summoner, rang classé (league)
 *
 * La bonne plateforme se déduit du compte via /riot/account/v1/active-shards
 * (un compte EUW et un compte EUNE n'ont pas le même summoner ID).
 * Doc : https://developer.riotgames.com/apis
 */

function makeClient(baseURL) {
    return axios.create({
        baseURL,
        headers: { 'X-Riot-Token': config.RIOT_API_KEY },
        timeout: 10000,
    });
}

const clusterApi = makeClient(`https://${config.RIOT_REGION_CLUSTER}.api.riotgames.com`);
const platformClients = new Map(); // platform ('euw1') -> axios client

function platformApi(platform) {
    const p = (platform || config.RIOT_REGION).toLowerCase();
    if (!platformClients.has(p)) platformClients.set(p, makeClient(`https://${p}.api.riotgames.com`));
    return platformClients.get(p);
}

// Cache puuid -> activeShard ('euw1', 'eun1', ...)
const shardCache = new Map();

function riotError(err, fallback) {
    if (err.response) {
        const status = err.response.status;
        if (status === 404) return new Error('Introuvable (404) côté API Riot.');
        if (status === 401 || status === 403) return new Error('Clé RIOT_API_KEY invalide ou expirée (401/403).');
        if (status === 429) return new Error('Rate limit Riot dépassé (429) — réessaie plus tard.');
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

/**
 * Active shard du compte pour LoL ('euw1', 'eun1', 'na1'...).
 * Sert à router vers la bonne plateforme. Fallback: RIOT_REGION.
 */
async function getActiveShard(puuid) {
    if (shardCache.has(puuid)) return shardCache.get(puuid);
    try {
        const res = await clusterApi.get(`/riot/account/v1/active-shards/by-game/lol/by-puuid/${puuid}`);
        const shard = res.data?.activeShard || config.RIOT_REGION;
        shardCache.set(puuid, shard);
        return shard;
    } catch {
        return config.RIOT_REGION; // compte jamais joué à LoL ou endpoint indisponible
    }
}

/** Summoner via PUUID -> { id, puuid, summonerLevel, ... } (plateforme = active shard du compte) */
async function getSummonerByPuuid(puuid) {
    const shard = await getActiveShard(puuid);
    try {
        const res = await platformApi(shard).get(`/lol/summoner/v4/summoners/by-puuid/${puuid}`);
        return res.data;
    } catch (err) {
        throw riotError(err, `Summoner introuvable sur la plateforme ${shard}.`);
    }
}

/** Toutes les entrées classées du summoner (solo + flex + autres) */
async function getLeagueEntries(summonerId, puuid) {
    const shard = puuid ? await getActiveShard(puuid) : config.RIOT_REGION;
    try {
        const res = await platformApi(shard).get(`/lol/league/v4/entries/by-summoner/${summonerId}`);
        return res.data;
    } catch (err) {
        throw riotError(err);
    }
}

/**
 * Meilleure entrée classée : RANKED_SOLO_5x5 prioritaire, sinon RANKED_FLEX_SR, sinon null.
 * (beaucoup de joueurs n'ont un rang qu'en flex -> sinon le bot dit "non classé" à tort)
 */
function bestRankedEntry(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return null;
    return entries.find(e => e.queueType === QUEUE_SOLO)
        || entries.find(e => e.queueType === 'RANKED_FLEX_SR')
        || entries[0];
}

async function getSoloQueueEntry(summonerId, puuid) {
    const entries = await getLeagueEntries(summonerId, puuid);
    return entries.find(e => e.queueType === QUEUE_SOLO) || null;
}

async function getFlexQueueEntry(summonerId, puuid) {
    const entries = await getLeagueEntries(summonerId, puuid);
    return entries.find(e => e.queueType === 'RANKED_FLEX_SR') || null;
}

/** Entrée solo, sinon flex (pour le seed d'elo et l'affichage) */
async function getBestRankedEntry(summonerId, puuid) {
    const entries = await getLeagueEntries(summonerId, puuid);
    return bestRankedEntry(entries);
}

/** IDs des derniers matchs du joueur (match-v5, cluster régional). NB: les customs n'y figurent pas. */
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
 * Profil Riot complet d'un Riot ID : compte + summoner + rang solo + rang flex.
 * Lève une erreur explicite si la clé API est invalide (401/403) ou le compte introuvable.
 */
async function getRiotProfile(gameName, tagLine) {
    const account = await getAccountByRiotId(gameName, tagLine);
    const summoner = await getSummonerByPuuid(account.puuid);
    let entries = [];
    try {
        entries = await getLeagueEntries(summoner.id, account.puuid);
    } catch (err) {
        // 401/403 = problème de clé -> on remonte l'erreur, sinon on considère "non classé"
        if (/401|403/.test(err.message)) throw err;
        entries = [];
    }
    const soloQueue = entries.find(e => e.queueType === QUEUE_SOLO) || null;
    const flexQueue = entries.find(e => e.queueType === 'RANKED_FLEX_SR') || null;
    return { account, summoner, soloQueue, flexQueue, bestQueue: bestRankedEntry(entries) };
}

/** Extrait le participant d'un match-v5 pour un puuid (stats KDA, win...) */
function findParticipant(match, puuid) {
    return match?.info?.participants?.find(p => p.puuid === puuid) || null;
}

module.exports = {
    getAccountByRiotId,
    getActiveShard,
    getSummonerByPuuid,
    getLeagueEntries,
    getSoloQueueEntry,
    getFlexQueueEntry,
    getBestRankedEntry,
    bestRankedEntry,
    getMatchIds,
    getMatch,
    getRiotProfile,
    findParticipant,
    hasApiKey: () => Boolean(config.RIOT_API_KEY),
};
