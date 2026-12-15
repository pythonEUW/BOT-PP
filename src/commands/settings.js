const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { players } = require('../db/database');
const { LANES, LANE_LABELS } = require('../utils/constants');

const laneChoices = LANES.map(l => ({ label: LANE_LABELS[l], value: l }));

function laneLabel(lane) {
    return lane ? LANE_LABELS[lane] || lane : '—';
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('settings')
        .setDescription('Tes réglages de joueur (lanes, etc.).')
        .addSubcommand(s => s.setName('lane').setDescription('Choisis ta lane principale (et secondaire).'))
        .addSubcommand(s => s.setName('show').setDescription('Affiche tes réglages actuels.')),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const discordId = interaction.user.id;

        if (sub === 'show') {
            const p = players.get(discordId);
            if (!p) return interaction.reply({ content: '❌ Tu n\'es pas encore enregistré. Fais `/register` d\'abord.', ephemeral: true });
            const embed = new EmbedBuilder()
                .setTitle(`⚙️ Réglages de ${interaction.user.displayName}`)
                .addFields(
                    { name: '🎮 Riot ID', value: `${p.game_name}#${p.tag_line}`, inline: true },
                    { name: '⭐ Elo interne', value: String(p.elo), inline: true },
                    { name: '🎯 Lane principale', value: laneLabel(p.main_lane), inline: true },
                    { name: '🔄 Lane secondaire', value: laneLabel(p.secondary_lane), inline: true },
                )
                .setColor('#5865f2');
            return interaction.reply({ embeds: [embed] });
        }

        // sub === 'lane' : menus de sélection interactifs
        const p = players.get(discordId);
        if (!p) return interaction.reply({ content: '❌ Tu n\'es pas encore enregistré. Fais `/register` d\'abord.', ephemeral: true });

        const mainMenu = new StringSelectMenuBuilder()
            .setCustomId('settings_main_lane')
            .setPlaceholder('Lane principale')
            .addOptions(laneChoices);
        const secondMenu = new StringSelectMenuBuilder()
            .setCustomId('settings_second_lane')
            .setPlaceholder('Lane secondaire (optionnel)')
            .addOptions([...laneChoices, { label: 'Aucune', value: 'NONE' }]);

        const row = new ActionRowBuilder().addComponents(mainMenu, secondMenu);
        const msg = await interaction.reply({
            content: 'Choisis ta **lane principale** puis ta **lane secondaire** :',
            components: [row],
            ephemeral: true,
            fetchReply: true,
        });

        let main = p.main_lane || null;
        let secondary = p.secondary_lane || null;

        const collector = msg.createMessageComponentCollector({ time: 60000 });
        collector.on('collect', async (i) => {
            if (i.user.id !== discordId) {
                return i.reply({ content: '⛔ Ce n\'est pas ton menu.', ephemeral: true });
            }
            if (i.customId === 'settings_main_lane') main = i.values[0];
            if (i.customId === 'settings_second_lane') secondary = i.values[0] === 'NONE' ? null : i.values[0];
            players.setLane(discordId, main, secondary);
            await i.update({
                content: `✅ Réglages enregistrés : **principale = ${laneLabel(main)}**, **secondaire = ${laneLabel(secondary)}**`,
                components: [],
            });
            collector.stop();
        });
        collector.on('end', (_, reason) => {
            if (reason === 'time') {
                msg.edit({ content: '⌛ Temps écoulé, réglages non modifiés.', components: [] }).catch(() => {});
            }
        });
    },
};
