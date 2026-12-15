const { matches } = require('../db/database');

/**
 * Stats de synergie entre joueurs, calculées depuis les matchs 5v5 internes
 * enregistrés (table matches : team_blue / team_red en JSON, winner 'blue'|'red').
 */

function eachMatch(fn) {
    // Un serveur privé = quelques centaines de matchs max, on charge tout en mémoire.
    for (const m of matches.list(2000)) {
        if (!m.winner) continue;
        const blue = JSON.parse(m.team_blue);
        const red = JSON.parse(m.team_red);
        fn(m, blue, red);
    }
}

/**
 * Winrate de `discordId` jouant DANS LA MÊME ÉQUIPE que `mateId`.
 * Retourne { games, wins, winrate }.
 */
function synergyBetween(discordId, mateId) {
    let games = 0, wins = 0;
    eachMatch((m, blue, red) => {
        const meBlue = blue.some(p => p.discord_id === discordId);
        const meRed = red.some(p => p.discord_id === discordId);
        if (!meBlue && !meRed) return;
        const mateSameTeam = meBlue
            ? blue.some(p => p.discord_id === mateId)
            : red.some(p => p.discord_id === mateId);
        if (!mateSameTeam) return;
        games++;
        if ((m.winner === 'blue') === meBlue) wins++;
    });
    return { games, wins, winrate: games ? wins / games : null };
}

/**
 * Top des mates de `discordId` (games ensemble, trié par games puis victoires).
 */
function topMates(discordId, limit = 5) {
    const acc = new Map(); // mateId -> { games, wins }
    eachMatch((m, blue, red) => {
        const meBlue = blue.some(p => p.discord_id === discordId);
        const meRed = red.some(p => p.discord_id === discordId);
        if (!meBlue && !meRed) return;
        const team = meBlue ? blue : red;
        const won = (m.winner === 'blue') === meBlue;
        for (const p of team) {
            if (p.discord_id === discordId) continue;
            const a = acc.get(p.discord_id) || { games: 0, wins: 0 };
            a.games++;
            if (won) a.wins++;
            acc.set(p.discord_id, a);
        }
    });
    return [...acc.entries()]
        .map(([discord_id, v]) => ({ discord_id, games: v.games, wins: v.wins, winrate: v.games ? v.wins / v.games : null }))
        .sort((a, b) => b.games - a.games || b.wins - a.wins)
        .slice(0, limit);
}

module.exports = { synergyBetween, topMates };
