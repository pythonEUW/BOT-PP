const { EmbedBuilder } = require('discord.js');
const { formatKda, formatDelta } = require('./format');
const { TEAM_EMOJI } = require('./teams');

/**
 * Embed de résumé de fin de game (émis par le gameMonitor à chaque fin de partie custom).
 * payload = { winner, blue, red, updates, durationS, activePlayer, reason }
 */
function buildGameEndEmbed(payload, guild) {
    const { winner, blue, red, updates, durationS } = payload;
    const mins = Math.floor((durationS || 0) / 60);
    const secs = Math.floor((durationS || 0) % 60);

    const deltaFor = (discordId) => updates.find(u => u.discord_id === discordId);

    const line = (p) => {
        const mention = p.discord_id ? `<@${p.discord_id}>` : p.summonerName;
        const d = p.discord_id ? deltaFor(p.discord_id) : null;
        const elo = d ? ` — ${d.eloBefore}→**${d.eloAfter}** (${formatDelta(d.delta)})` : '';
        return `${mention} · ${p.championName || '?'} · ${formatKda(p.kills, p.deaths, p.assists)} · ${p.cs} cs${elo}`;
    };

    const embed = new EmbedBuilder()
        .setTitle(`🏁 Fin de game ${winner ? `— victoire ${TEAM_EMOJI[winner]} ${winner === 'blue' ? 'Bleu' : 'Rouge'}` : ''}`)
        .setDescription(`Durée : **${mins}:${String(secs).padStart(2, '0')}**${payload.activePlayer ? ` · joueur local : ${payload.activePlayer}` : ''}`)
        .addFields(
            { name: `${TEAM_EMOJI.blue} Équipe bleue`, value: blue.length ? blue.map(line).join('\n') : '—', inline: true },
            { name: `${TEAM_EMOJI.red} Équipe rouge`, value: red.length ? red.map(line).join('\n') : '—', inline: true },
        )
        .setColor(winner === 'red' ? '#e74c3c' : '#3498db')
        .setFooter({ text: `ELO interne mis à jour pour ${updates.length} joueur(s) enregistré(s)` });

    return embed;
}

module.exports = { buildGameEndEmbed };
