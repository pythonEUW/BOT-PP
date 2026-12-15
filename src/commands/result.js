const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players, matches } = require('../db/database');
const eloService = require('../services/elo');
const { formatDelta } = require('../utils/format');
const { getTeamMembers, TEAM_EMOJI } = require('../utils/teams');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('result')
        .setDescription('Enregistre le résultat d\'un 5v5 (équipes = rôles blue side / red side) et met à jour les elos.')
        .addStringOption(o => o
            .setName('vainqueur')
            .setDescription('L\'équipe gagnante')
            .setRequired(true)
            .addChoices(
                { name: '🟦 Blue side (bleu)', value: 'blue' },
                { name: '🟥 Red side (rouge)', value: 'red' },
            )),

    async execute(interaction) {
        await interaction.deferReply();
        const winner = interaction.options.getString('vainqueur'); // 'blue' | 'red'
        const loser = winner === 'blue' ? 'red' : 'blue';

        const blueMembers = getTeamMembers(interaction.guild, 'blue');
        const redMembers = getTeamMembers(interaction.guild, 'red');

        const bluePlayers = blueMembers.map(m => players.get(m.id)).filter(Boolean)
            .map(p => ({ discord_id: p.discord_id, elo: p.elo }));
        const redPlayers = redMembers.map(m => players.get(m.id)).filter(Boolean)
            .map(p => ({ discord_id: p.discord_id, elo: p.elo }));

        if (bluePlayers.length === 0 || redPlayers.length === 0) {
            return interaction.editReply('❌ Il faut des joueurs **enregistrés** avec les rôles `blue side` et `red side` (voir `/balance` ou `/draft`).');
        }

        const scoreBlue = winner === 'blue' ? 1 : 0;
        const updates = eloService.updateTeamElo(bluePlayers, redPlayers, scoreBlue);

        // Application en BDD
        for (const u of updates) {
            const won = (u.discord_id in Object.fromEntries(bluePlayers.map(p => [p.discord_id, true])))
                ? winner === 'blue'
                : winner === 'red';
            players.applyResult(u.discord_id, u.eloAfter, won);
        }

        const avg = arr => arr.reduce((s, p) => s + p.elo, 0) / arr.length;
        matches.add({
            winner,
            teamBlue: bluePlayers,
            teamRed: redPlayers,
            avgEloBlue: avg(bluePlayers),
            avgEloRed: avg(redPlayers),
        });

        const lines = updates.map(u => {
            const member = interaction.guild.members.cache.get(u.discord_id);
            return `<@${u.discord_id}> (${member?.displayName || '?'}) : ${u.eloBefore} → **${u.eloAfter}** (${formatDelta(u.delta)})`;
        });

        const embed = new EmbedBuilder()
            .setTitle(`🏁 Résultat enregistré : victoire ${TEAM_EMOJI[winner]} ${winner === 'blue' ? 'Blue side' : 'Red side'}`)
            .setDescription(lines.join('\n'))
            .addFields(
                { name: 'Moy. elo 🟦', value: String(Math.round(avg(bluePlayers))), inline: true },
                { name: 'Moy. elo 🟥', value: String(Math.round(avg(redPlayers))), inline: true },
            )
            .setColor(winner === 'blue' ? '#3498db' : '#e74c3c');

        await interaction.editReply({ embeds: [embed] });
    },
};
