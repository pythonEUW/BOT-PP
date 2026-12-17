const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players, matches } = require('../db/database');
const riotApi = require('../services/riotApi');
const { topMates } = require('../services/synergy');
const { formatRank, formatQueue, formatKda, formatWinrate } = require('../utils/format');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('stats')
        .setDescription('Statistiques d\'un joueur : 5v5 internes + dernières games LoL (API Riot).')
        .addUserOption(o => o.setName('joueur').setDescription('Le joueur à afficher (toi par défaut)').setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();
        const target = interaction.options.getUser('joueur') || interaction.user;
        const p = players.get(target.id);
        if (!p) {
            return interaction.editReply(`❌ ${target} n'est pas encore enregistré. Utilise \`/register\`.`);
        }

        // Derniers matchs 5v5 internes
        const recent = matches.forPlayer(target.id, 5);
        let streak = 0;
        for (const m of recent) {
            const inBlue = m.team_blue.includes(target.id);
            const won = (m.winner === 'blue') === inBlue;
            if (m.winner == null) break;
            if (streak === 0) streak = won ? 1 : -1;
            else if ((streak > 0) === won) streak += Math.sign(streak);
            else break;
        }
        const recentLines = recent.length
            ? recent.map(m => {
                const inBlue = m.team_blue.includes(target.id);
                const won = m.winner ? (m.winner === 'blue') === inBlue : null;
                return `${won === null ? '➖' : won ? '✅' : '❌'} ${m.played_at} — ${won === null ? 'match non joué' : won ? 'victoire' : 'défaite'} (${inBlue ? 'bleu' : 'rouge'})`;
            }).join('\n')
            : 'Aucun match 5v5 enregistré.';

        // Dernières games LoL via match-v5
        let lolLines = 'API Riot non configurée (RIOT_API_KEY manquante).';
        if (riotApi.hasApiKey() && p.puuid) {
            try {
                const ids = await riotApi.getMatchIds(p.puuid, 5);
                const games = [];
                for (const id of ids) {
                    const match = await riotApi.getMatch(id);
                    const part = riotApi.findParticipant(match, p.puuid);
                    if (part) {
                        games.push(`${part.win ? '✅' : '❌'} ${part.championName} — ${formatKda(part.kills, part.deaths, part.assists)} — ${Math.round((match.info.gameDuration || 0) / 60)} min`);
                }
                }
                lolLines = games.length ? games.join('\n') : 'Aucune game récente trouvée.';
            } catch (err) {
                lolLines = `❌ ${err.message}`;
            }
        }

        // Winrate par mate (même équipe en 5v5 interne)
        const mates = topMates(target.id, 5);
        const matesLine = mates.length
            ? mates.map(m => `<@${m.discord_id}> — ${m.games} game(s), ${m.winrate == null ? '—' : `${(m.winrate * 100).toFixed(0)} %`}`).join('\n')
            : 'Aucun match en équipe enregistré.';

        const embed = new EmbedBuilder()
            .setTitle(`📊 Stats de ${target.displayName}`)
            .setThumbnail(target.displayAvatarURL({ size: 128 }))
            .addFields(
                { name: '⭐ Elo interne', value: `${p.elo} (peak ${p.peak_elo})`, inline: true },
                { name: '🏆 Bilan 5v5', value: `${p.wins}W / ${p.losses}L — ${formatWinrate(p.wins, p.losses)}`, inline: true },
                { name: '🔥 Série en cours', value: streak === 0 ? '—' : `${Math.abs(streak)} ${streak > 0 ? 'victoire(s)' : 'défaite(s)'}`, inline: true },
                { name: '🏅 Dernier rang connu', value: p.rank_tier ? `${formatRank(p.rank_tier, p.rank_division, p.rank_lp)} (${formatQueue(p.rank_queue)})` : 'Non classé', inline: true },
                { name: '🤝 Winrate par mate (top 5)', value: matesLine },
                { name: '🎮 Derniers matchs 5v5 (bot)', value: recentLines },
                { name: '🎮 Dernières games LoL (Riot)', value: lolLines },
            )
            .setColor('#9b59b6');

        await interaction.editReply({ embeds: [embed] });
    },
};
