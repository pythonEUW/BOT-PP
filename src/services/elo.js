const config = require('../config');
const { TIERS, DIVISIONS, LANES } = require('../utils/constants');

/**
 * Moteur elo interne + équilibrage des équipes 5v5.
 *
 * - Elo interne du serveur, seed possible depuis le rang classé LoL.
 * - Score "ranked" : conversion tier/division/LP en nombre comparable.
 * - balanceTeams : split optimal (différence de somme minimale) pour un nombre pair de joueurs.
 * - assignLanes : répartition des lanes dans une équipe (main lane, puis secondaire, puis au plus proche).
 */

/* --------------------------- conversion rang classé --------------------------- */

function tierToIndex(tier) {
    return TIERS.indexOf(String(tier || '').toUpperCase()); // -1 si inconnu
}

/** Entrée league (RANKED_SOLO_5x5) -> score numérique comparable (ex: GOLD II 45LP -> 3*100 + 2*25 + 0.45 = 350.45) */
function rankedToScore(entry) {
    if (!entry || !entry.tier) return null;
    const t = tierToIndex(entry.tier);
    if (t < 0) return null;
    const d = Math.max(0, DIVISIONS.indexOf(String(entry.rank || 'IV').toUpperCase()));
    return t * 100 + d * 25 + (entry.leaguePoints || 0) / 100;
}

/** Nom de tier -> index (pour le filtre min/max), -1 si invalide */
function tierNameToIndex(name) {
    return tierToIndex(name);
}

/** true si le tier du joueur est dans [minTier, maxTier] (bornes incluses, null = ouvert) */
function isTierInRange(playerTier, minTier, maxTier) {
    const t = tierToIndex(playerTier);
    if (t < 0) return false; // non classé -> exclu si un filtre est actif
    const min = minTier ? tierToIndex(minTier) : 0;
    const max = maxTier ? tierToIndex(maxTier) : TIERS.length - 1;
    return t >= min && t <= max;
}

/** Seed de l'elo interne depuis le rang classé (ex: GOLD -> ~1000, CHALLENGER -> ~2200) */
const TIER_BASE_ELO = {
    IRON: 600, BRONZE: 750, SILVER: 900, GOLD: 1000, PLATINUM: 1150,
    EMERALD: 1300, DIAMOND: 1450, MASTER: 1700, GRANDMASTER: 1900, CHALLENGER: 2200,
};

function seedEloFromRank(entry) {
    if (!entry || !entry.tier) return config.ELO_START;
    const t = String(entry.tier).toUpperCase();
    const base = TIER_BASE_ELO[t] != null ? TIER_BASE_ELO[t] : config.ELO_START;
    const d = Math.max(0, DIVISIONS.indexOf(String(entry.rank || 'IV').toUpperCase()));
    return Math.round(base + d * 40 + (entry.leaguePoints || 0) / 2);
}

/* ------------------------------- calcul elo ------------------------------- */

/** Probabilité de victoire de A contre B (formule Elo standard) */
function expectedScore(eloA, eloB) {
    return 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
}

/** Nouvel elo de A après un match contre B (score : 1 victoire, 0.5 nul, 0 défaite) */
function updateElo(eloA, eloB, score, k = config.ELO_K) {
    return Math.round(eloA + k * (score - expectedScore(eloA, eloB)));
}

/**
 * Met à jour l'elo de deux équipes (listes de { discord_id, elo }).
 * Chaque joueur joue contre l'elo moyen adverse. scoreA : 1 si team A gagne, 0 sinon.
 * Retourne [{ discord_id, eloBefore, eloAfter, delta }].
 */
function updateTeamElo(teamA, teamB, scoreA, k = config.ELO_K) {
    const avgB = teamB.reduce((s, p) => s + p.elo, 0) / teamB.length;
    const avgA = teamA.reduce((s, p) => s + p.elo, 0) / teamA.length;
    const out = [];
    for (const p of teamA) {
        const after = updateElo(p.elo, avgB, scoreA, k);
        out.push({ discord_id: p.discord_id, eloBefore: p.elo, eloAfter: after, delta: after - p.elo });
    }
    for (const p of teamB) {
        const after = updateElo(p.elo, avgA, 1 - scoreA, k);
        out.push({ discord_id: p.discord_id, eloBefore: p.elo, eloAfter: after, delta: after - p.elo });
    }
    return out;
}

/* --------------------------- équilibrage des équipes --------------------------- */

/** Générateur de combinaisons d'indices de taille k */
function* combinations(n, k) {
    const combo = Array.from({ length: k }, (_, i) => i);
    yield combo.slice();
    while (true) {
        let i = k - 1;
        while (i >= 0 && combo[i] === i + n - k) i--;
        if (i < 0) return;
        combo[i]++;
        for (let j = i + 1; j < k; j++) combo[j] = combo[j - 1] + 1;
        yield combo.slice();
    }
}

/**
 * Split optimal d'une liste de joueurs en deux équipes de taille égale,
 * en minimisant |somme des scores équipe A - somme équipe B|.
 * getScore(player) -> nombre. n pair recommandé (10 pour du 5v5).
 * Retourne { teamA, teamB, diffA, diffB, diff }.
 */
function balanceTeams(players, getScore) {
    const n = players.length;
    if (n < 2) throw new Error('Il faut au moins 2 joueurs.');
    if (n % 2 !== 0) throw new Error('Il faut un nombre pair de joueurs.');
    const half = n / 2;
    const score = players.map(getScore);
    let best = null;
    for (const combo of combinations(n, half)) {
        const set = new Set(combo);
        let sumA = 0, sumB = 0;
        for (let i = 0; i < n; i++) (set.has(i) ? (sumA += score[i]) : (sumB += score[i]));
        const diff = Math.abs(sumA - sumB);
        if (!best || diff < best.diff) {
            best = {
                teamA: combo.map(i => players[i]),
                teamB: players.filter((_, i) => !set.has(i)),
                diffA: sumA, diffB: sumB, diff,
            };
        }
    }
    return best;
}

/**
 * Répartit les lanes dans une équipe.
 * Ordre de priorité par lane : main_lane du joueur, puis secondary_lane, puis le joueur
 * restant le plus "haut elo" (pour éviter de mettre un support main sur un rôle random).
 * Retourne une Map lane -> player.
 */
function assignLanes(team, getScore) {
    const sorted = [...team].sort((a, b) => (getScore(b) - getScore(a)));
    const assigned = new Map();
    const used = new Set();
    for (const lane of LANES) {
        let p = sorted.find(pl => !used.has(pl.discord_id) && String(pl.main_lane || '').toUpperCase() === lane)
            || sorted.find(pl => !used.has(pl.discord_id) && String(pl.secondary_lane || '').toUpperCase() === lane);
        if (!p) p = sorted.find(pl => !used.has(pl.discord_id));
        if (p) {
            assigned.set(lane, p);
            used.add(p.discord_id);
        }
    }
    return assigned;
}

module.exports = {
    tierToIndex,
    rankedToScore,
    tierNameToIndex,
    isTierInRange,
    seedEloFromRank,
    expectedScore,
    updateElo,
    updateTeamElo,
    balanceTeams,
    assignLanes,
};
