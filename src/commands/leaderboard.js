const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players } = require('../db/database');
const { formatWinrate } = require('../utils/format');

const MEDALS = ['🥇', '🥈', '🥉'];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leaderboard')
        .setDescription('Classement elo interne du serveur (5v5).')
        .addIntegerOption(o => o.setName('top').setDescription('Nombre de joueurs à afficher (défaut: 10, max: 25)').setMinValue(3).setMaxValue(25).setRequired(false)),

    async execute(interaction) {
        const top = interaction.options.getInteger('top') || 10;
        const all = players.list();
        if (all.length === 0) {
            return interaction.reply('❌ Aucun joueur enregistré pour le moment. Utilise `/register`.');
        }

        const rows = all.slice(0, top).map((p, i) => {
            const medal = MEDALS[i] || `**${i + 1}.**`;
            return `${medal} <@${p.discord_id}> — **${p.elo}** elo (peak ${p.peak_elo}) — ${p.wins}W/${p.losses}L (${formatWinrate(p.wins, p.losses)})`;
        });

        const embed = new EmbedBuilder()
            .setTitle('🏆 Classement elo — 5v5 internes')
            .setDescription(rows.join('\n'))
            .setColor('#f1c40f')
            .setFooter({ text: `${all.length} joueur(s) enregistré(s)` });

        await interaction.reply({ embeds: [embed] });
    },
};
