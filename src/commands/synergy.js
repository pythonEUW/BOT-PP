const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players } = require('../db/database');
const { synergyBetween, topMates } = require('../services/synergy');
const { formatWinrate } = require('../utils/format');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('synergy')
        .setDescription('Winrate avec un joueur spécifique (games jouées dans la même équipe en 5v5).')
        .addUserOption(o => o.setName('joueur').setDescription('Le mate avec qui voir la synergie').setRequired(true)),

    async execute(interaction) {
        const mate = interaction.options.getUser('joueur');
        const me = interaction.user;
        if (mate.id === me.id) {
            return interaction.reply({ content: '❌ Choisis un autre joueur que toi 😄', ephemeral: true });
        }
        const meP = players.get(me.id);
        const mateP = players.get(mate.id);
        if (!meP || !mateP) {
            return interaction.reply({ content: '❌ Il faut que vous soyez tous les deux enregistrés (`/register`).', ephemeral: true });
        }

        const s = synergyBetween(me.id, mate.id);
        const embed = new EmbedBuilder()
            .setTitle(`🤝 Synergie ${me.displayName} × ${mate.displayName}`)
            .addFields(
                { name: '🎮 Games ensemble', value: String(s.games), inline: true },
                { name: '🏆 Victoires ensemble', value: String(s.wins), inline: true },
                { name: '📈 Winrate', value: s.winrate == null ? '—' : formatWinrate(s.wins, s.games - s.wins), inline: true },
            )
            .setColor('#1abc9c');

        // Top mates de chacun pour contexte
        const myTop = topMates(me.id, 3).map(t => `<@${t.discord_id}> — ${t.games} games, ${t.winrate == null ? '—' : (t.winrate * 100).toFixed(0) + '%'}`).join('\n') || '—';
        embed.addFields({ name: `🔝 Top mates de ${me.displayName}`, value: myTop });

        await interaction.reply({ embeds: [embed] });
    },
};
