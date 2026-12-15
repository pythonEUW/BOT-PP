const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { removeTeamRoles } = require('../utils/teams');

/**
 * Refactor de l'ancien `!reset` de BOT-PP (admin) :
 * retire les rôles "blue side" et "red side" de tous les membres du serveur.
 */

module.exports = {
    data: new SlashCommandBuilder()
        .setName('reset')
        .setDescription('Retire les rôles blue side / red side de tout le serveur (admin).')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({ content: '❌ Tu n\'as pas la permission d\'exécuter cette commande.', ephemeral: true });
        }

        const count = await removeTeamRoles(interaction.guild);
        await interaction.reply(`✅ Rôles d'équipe retirés de tous les membres (${count} rôle(s) concerné(s)).`);
    },
};
