const { ChannelType } = require('discord.js');
const config = require('../config');

/**
 * Helpers d'équipes (refactor des rôles de l'ancien BOT-PP).
 * blue = rôle "blue side" (salon vocal "BLUE SIDE"), red = rôle "red side" (salon "RED SIDE").
 */

const TEAM_COLORS = { blue: '#3498db', red: '#e74c3c' };
const TEAM_EMOJI = { blue: '🟦', red: '🟥' };

async function getOrCreateTeamRole(guild, color) {
    const name = config.TEAM_ROLES[color];
    let role = guild.roles.cache.find(r => r.name === name);
    if (!role) {
        role = await guild.roles.create({ name, color: TEAM_COLORS[color], reason: 'Équipes 5v5 bot-pp' });
    }
    return role;
}

// Anciens noms de rôles (avant renommage) : /reset les retire aussi s'ils existent encore
const LEGACY_ROLE_NAMES = ['team 1', 'team 2'];

async function removeTeamRoles(guild) {
    const roles = [...Object.values(config.TEAM_ROLES), ...LEGACY_ROLE_NAMES]
        .map(name => guild.roles.cache.find(r => r.name === name))
        .filter(Boolean);
    for (const role of roles) {
        for (const member of role.members.values()) {
            await member.roles.remove(role).catch(() => {});
        }
    }
    return roles.length;
}

function getTeamMembers(guild, color) {
    const role = guild.roles.cache.find(r => r.name === config.TEAM_ROLES[color]);
    if (!role) return [];
    return [...role.members.values()].filter(m => !m.user.bot);
}

async function getOrCreateTeamVoiceChannel(guild, color) {
    const name = config.TEAM_VOICE_CHANNELS[color];
    let channel = guild.channels.cache.find(
        ch => ch.name === name && ch.type === ChannelType.GuildVoice
    );
    if (!channel) {
        channel = await guild.channels.create({
            name,
            type: ChannelType.GuildVoice,
            reason: 'Salon d\'équipe 5v5 bot-pp',
        });
    }
    return channel;
}

module.exports = { TEAM_COLORS, TEAM_EMOJI, getOrCreateTeamRole, removeTeamRoles, getTeamMembers, getOrCreateTeamVoiceChannel };
