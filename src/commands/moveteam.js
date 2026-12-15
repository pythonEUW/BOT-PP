const { SlashCommandBuilder } = require('discord.js');
const { getTeamMembers, getOrCreateTeamVoiceChannel } = require('../utils/teams');
const config = require('../config');

/**
 * Refactor de l'ancien `!moveteam` de BOT-PP :
 * déplace les membres ayant le rôle "blue side" / "red side" vers les salons vocaux
 * "BLUE SIDE" / "RED SIDE" (créés si absents).
 */

module.exports = {
    data: new SlashCommandBuilder()
        .setName('moveteam')
        .setDescription('Déplace les membres des rôles blue side / red side vers leurs salons vocaux dédiés.'),

    async execute(interaction) {
        const botMember = await interaction.guild.members.fetchMe();
        if (!botMember.permissions.has('MoveMembers')) {
            return interaction.reply({ content: '❌ Le bot n\'a pas la permission **Déplacer les membres**.', ephemeral: true });
        }

        let moved = 0;
        const errors = [];

        for (const color of ['blue', 'red']) {
            const members = getTeamMembers(interaction.guild, color);
            if (members.length === 0) continue;

            const channel = await getOrCreateTeamVoiceChannel(interaction.guild, color);
            for (const member of members) {
                if (!member.voice.channel) continue; // pas connecté en vocal
                try {
                    await member.voice.setChannel(channel);
                    moved++;
                    console.log(`➡️ ${member.user.tag} déplacé vers "${config.TEAM_VOICE_CHANNELS[color]}"`);
                } catch (err) {
                    errors.push(member.user.tag);
                    console.error(`❌ Impossible de déplacer ${member.user.tag}:`, err.message);
                }
            }
        }

        if (moved > 0) {
            await interaction.reply(`✅ ${moved} membre(s) déplacé(s) vers leurs salons d'équipe${errors.length ? ` (échoué pour : ${errors.join(', ')})` : ''}.`);
        } else {
            await interaction.reply('ℹ️ Aucun membre à déplacer (rôles blue side/red side absents ou personne en vocal).');
        }
    },
};
