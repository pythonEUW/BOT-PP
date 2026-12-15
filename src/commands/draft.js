const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const { getOrCreateTeamRole, TEAM_EMOJI } = require('../utils/teams');

/**
 * Refactor de l'ancien `!draft` de BOT-PP :
 * deux capitaines mentionnés, ordre de pick en serpent (1, 2, 2, 1, 1, 2, 2, 1...),
 * rôles "team 1" / "team 2" attribués au fil des picks.
 */

// Ordre des picks pour 8 joueurs à répartir (2 capitaines déjà placés)
const PICK_PATTERN = [1, 2, 2, 1, 1, 2, 2, 1];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('draft')
        .setDescription('Draft interactif : 2 capitaines se répartissent les joueurs du salon vocal.')
        .addUserOption(o => o.setName('capitaine1').setDescription('Premier capitaine').setRequired(true))
        .addUserOption(o => o.setName('capitaine2').setDescription('Deuxième capitaine').setRequired(true)),

    async execute(interaction) {
        const captain1 = interaction.options.getMember('capitaine1');
        const captain2 = interaction.options.getMember('capitaine2');

        const voiceChannel = interaction.member.voice?.channel;
        if (!voiceChannel) {
            return interaction.reply({ content: '❌ Tu dois être dans un salon vocal pour lancer un draft.', ephemeral: true });
        }

        const members = [...voiceChannel.members.values()].filter(
            m => !m.user.bot && m.id !== captain1.id && m.id !== captain2.id
        );
        if (members.length < 2) {
            return interaction.reply({ content: '❌ Il faut au moins **2 joueurs** (hors capitaines) dans le vocal.', ephemeral: true });
        }

        const roleTeam1 = await getOrCreateTeamRole(interaction.guild, 'blue');
        const roleTeam2 = await getOrCreateTeamRole(interaction.guild, 'red');

        // Capitaine qui commence au hasard
        const first = Math.random() < 0.5 ? captain1 : captain2;
        const second = first.id === captain1.id ? captain2 : captain1;
        const captains = { 1: first, 2: second };

        // Séquence de picks
        const sequence = [];
        while (sequence.length < members.length) sequence.push(...PICK_PATTERN);
        sequence.length = members.length;

        let available = members.map(m => ({ label: m.displayName, value: m.id }));
        const team1 = [captain1.displayName];
        const team2 = [captain2.displayName];

        await captain1.roles.add(roleTeam1);
        await captain2.roles.add(roleTeam2);

        let pickIndex = 0;

        const buildEmbed = () => new EmbedBuilder()
            .setTitle('🏆 Draft League of Legends')
            .setDescription(`Capitaines : **${captain1.displayName}** (${TEAM_EMOJI.blue} Team 1) vs **${captain2.displayName}** (${TEAM_EMOJI.red} Team 2)\nPremier pick : **${first.displayName}**`)
            .addFields(
                { name: 'Tour de', value: pickIndex < sequence.length ? captains[sequence[pickIndex]].displayName : '—', inline: false },
                { name: `${TEAM_EMOJI.blue} Team 1`, value: team1.join('\n'), inline: true },
                { name: `${TEAM_EMOJI.red} Team 2`, value: team2.join('\n'), inline: true },
            )
            .setColor('#0099ff');

        const buildRow = () => {
            if (!available.length) return [];
            const menu = new StringSelectMenuBuilder()
                .setCustomId('draft_select')
                .setPlaceholder('Choisissez un joueur')
                .addOptions(available.slice(0, 25)); // limite Discord de 25 options
            return [new ActionRowBuilder().addComponents(menu)];
        };

        const draftMessage = await interaction.reply({ embeds: [buildEmbed()], components: buildRow(), fetchReply: true });

        const collector = draftMessage.createMessageComponentCollector({ time: 5 * 60 * 1000 });

        collector.on('collect', async (i) => {
            const currentCaptain = captains[sequence[pickIndex]];
            if (i.customId !== 'draft_select' || i.user.id !== currentCaptain.id) {
                return i.reply({ content: '⛔ Ce n\'est pas ton tour de choisir !', ephemeral: true });
            }

            const selected = available.find(pl => pl.value === i.values[0]);
            const member = interaction.guild.members.cache.get(selected.value);
            available = available.filter(pl => pl.value !== selected.value);

            if (sequence[pickIndex] === 1) {
                team1.push(selected.label);
                await member.roles.add(roleTeam1).catch(() => {});
            } else {
                team2.push(selected.label);
                await member.roles.add(roleTeam2).catch(() => {});
            }
            pickIndex++;

            if (available.length === 0) {
                collector.stop('done');
                const finalEmbed = new EmbedBuilder()
                    .setTitle('🏆 Draft terminé !')
                    .addFields(
                        { name: `${TEAM_EMOJI.blue} Team 1`, value: team1.join('\n'), inline: true },
                        { name: `${TEAM_EMOJI.red} Team 2`, value: team2.join('\n'), inline: true },
                    )
                    .setDescription('Utilise `/moveteam` pour déplacer les équipes, puis `/result` après la game.')
                    .setColor('#00ff00');
                return i.update({ embeds: [finalEmbed], components: [] });
            }

            await i.update({ embeds: [buildEmbed()], components: buildRow() });
        });

        collector.on('end', (_, reason) => {
            if (reason !== 'done') {
                draftMessage.edit({
                    content: '⌛ Draft interrompu (temps écoulé).',
                    embeds: [buildEmbed()],
                    components: [],
                }).catch(() => {});
            }
        });
    },
};
