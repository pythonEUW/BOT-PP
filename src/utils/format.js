const { TIERS_FR, DIVISIONS } = require('./constants');

/** "GOLD" + "II" + 45 LP -> "Or II 45 LP" */
function formatRank(tier, rank, lp) {
    if (!tier) return 'Non classé';
    const t = String(tier).toUpperCase();
    const name = TIERS_FR[t] || t;
    if (!rank || ['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(t)) {
        return `${name}${lp != null ? ` ${lp} LP` : ''}`;
    }
    return `${name} ${rank}${lp != null ? ` ${lp} LP` : ''}`;
}

/** Libellé de file classée */
function formatQueue(queueType) {
    if (queueType === 'RANKED_SOLO_5x5') return 'solo';
    if (queueType === 'RANKED_FLEX_SR') return 'flex';
    return queueType || '—';
}

/** Elo interne -> libellé avec signe pour les deltas. */
function formatElo(elo) {
    return `${Math.round(elo)} elo`;
}

function formatDelta(delta) {
    const sign = delta >= 0 ? '+' : '';
    return `${sign}${Math.round(delta)}`;
}

function formatKda(kills, deaths, assists) {
    const k = Number.isFinite(kills) ? kills : 0;
    const d = Number.isFinite(deaths) ? deaths : 0;
    const a = Number.isFinite(assists) ? assists : 0;
    const kda = d === 0 ? (k + a) : (k + a) / d;
    return `${k}/${d}/${a} (${kda.toFixed(2)})`;
}

function formatWinrate(wins, losses) {
    const total = wins + losses;
    if (total === 0) return '—';
    return `${((wins / total) * 100).toFixed(1)} %`;
}

/** Tronque une chaîne pour tenir dans un champ d'embed Discord (1024 car.). */
function truncate(str, max = 1000) {
    if (!str) return '—';
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

module.exports = { formatRank, formatQueue, formatElo, formatDelta, formatKda, formatWinrate, truncate };
