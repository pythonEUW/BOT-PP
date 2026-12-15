const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { liveGames } = require('../db/database');
const { formatKda } = require('../utils/format');
const { TEAM_EMOJI } = require('../utils/teams');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('history')
        .setDescription('Historique des dernières games détectées (custom 5v5) avec résumé et vainqueur.')
        .addUserOption(o => o.setName('joueur').setDescription('Filtrer sur un joueur (toi par défaut: toutes les games)').setRequired(false))
        .addIntegerOption(o => o.setName('top').setDescription('Nombre de games (défaut: 10, max: 25)').setMinValue(3).setMaxValue(25).setRequired(false)),

    async execute(interaction) {
        const top = interaction.options.getInteger('top') || 10;
        const target = interaction.options.getUser('joueur');
        let games = liveGames.list(100);

        if (target) {
            games = games.filter(g => {
                const all = [...JSON.parse(g.blue), ...JSON.parse(g.red)];
                return all.some(p => p.discord_id === target.id);
            });
        }
        games = games.slice(0, top);

        if (!games.length) {
            return interaction.reply('❌ Aucune game enregistrée pour le moment. Lance une custom 5v5 sur la machine du bot !');
        }

        const lines = games.map(g => {
            const blue = JSON.parse(g.blue), red = JSON.parse(g.red);
            let meLine = '';
            if (target) {
                const me = [...blue, ...red].find(p => p.discord_id === target.id);
                if (me) meLine = ` — ${me.championName} ${formatKda(me.kills, me.deaths, me.assists)}`;
            }
            const mins = Math.floor((g.duration_s || 0) / 60);
            const teamNames = (arr) => arr.map(p => p.discord_id ? `<@${p.discord_id}>` : p.summonerName).join(', ');
            return `${g.winner ? TEAM_EMOJI[g.winner] : '❔'} **${g.ended_at}** (${mins} min) ${meLine}\n   🟦 ${teamNames(blue)}\n   🟥 ${teamNames(red)}`;
        });

        const embed = new EmbedBuilder()
            .setTitle(`📜 Historique des games${target ? ` — ${target.displayName}` : ''}`)
            .setDescription(lines.join('\n\n').slice(0, 4000))
            .setColor('#95a5a6')
            .setFooter({ text: `${games.length} game(s) affichée(s)` });

        await interaction.reply({ embeds: [embed] });
    },
};
