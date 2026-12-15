const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const { getOrCreateTeamRole, TEAM_EMOJI } = require('../utils/teams');

/**
 * Refactor de l'ancien `!draft` de BOT-PP :
 * deux capitaines, ordre de pick en serpent (1-2-2-1-1-2-2-1... = 🟦🟥🟥🟦🟦🟥🟥🟦),
 * rôles "blue side" / "red side" attribués au fil des picks.
 */

/**
 * Séquence de picks en serpent standard (blocs 1-2-2-1 répétés).
 * 1 = capitaine blue side, 2 = capitaine red side. Pour 8 joueurs à répartir
 * (5v5, capitaines déjà placés) : [1,2,2,1,1,2,2,1] -> 4 picks chacun.
 * Si la troncature avantagerait red side, on rend le dernier pick à blue side
 * (avantage du first pick).
 */
function buildPickSequence(n) {
    const block = [1, 2, 2, 1];
    const seq = [];
    for (let i = 0; i < n; i++) seq.push(block[i % block.length]);
    const c1 = seq.filter(x => x === 1).length;
    const c2 = seq.filter(x => x === 2).length;
    if (c2 > c1 && seq[seq.length - 1] === 2) seq[seq.length - 1] = 1;
    return seq;
}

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

        const roleBlue = await getOrCreateTeamRole(interaction.guild, 'blue');   // "blue side"
        const roleRed = await getOrCreateTeamRole(interaction.guild, 'red');      // "red side"

        // Capitaine qui commence au hasard
        const first = Math.random() < 0.5 ? captain1 : captain2;
        const second = first.id === captain1.id ? captain2 : captain1;
        const captains = { 1: first, 2: second };

        // Séquence de picks en serpent : 1-2-2-1-1-2-2-1... pour 8 joueurs (5v5)
        const sequence = buildPickSequence(members.length);
        const orderStr = sequence.map(t => t === 1 ? '🟦' : '🟥').join(' ');

        let available = members.map(m => ({ label: m.displayName, value: m.id }));
        const teamBlue = [{ id: captain1.id, label: captain1.displayName }];
        const teamRed = [{ id: captain2.id, label: captain2.displayName }];

        await captain1.roles.add(roleBlue).catch(() => {});
        await captain2.roles.add(roleRed).catch(() => {});

        let pickIndex = 0;

        const buildEmbed = () => new EmbedBuilder()
            .setTitle('🏆 Draft League of Legends')
            .setDescription(`Capitaines : **${captain1.displayName}** (${TEAM_EMOJI.blue} Blue side) vs **${captain2.displayName}** (${TEAM_EMOJI.red} Red side)\nPremier pick : **${first.displayName}**\nOrdre des picks : ${orderStr}`)
            .addFields(
                { name: 'Tour de', value: pickIndex < sequence.length ? `${captains[sequence[pickIndex]].displayName} (${sequence[pickIndex] === 1 ? '🟦' : '🟥'})` : '—', inline: false },
                { name: `${TEAM_EMOJI.blue} Blue side`, value: teamBlue.map(p => p.label).join('\n'), inline: true },
                { name: `${TEAM_EMOJI.red} Red side`, value: teamRed.map(p => p.label).join('\n'), inline: true },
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
            // Membre pas forcément en cache -> fetch (peut échouer s'il a quitté le serveur)
            const member = interaction.guild.members.cache.get(selected.value)
                || await interaction.guild.members.fetch(selected.value).catch(() => null);
            available = available.filter(pl => pl.value !== selected.value);

            if (sequence[pickIndex] === 1) {
                teamBlue.push({ id: selected.value, label: selected.label });
                await member?.roles.add(roleBlue).catch(() => {});
            } else {
                teamRed.push({ id: selected.value, label: selected.label });
                await member?.roles.add(roleRed).catch(() => {});
            }
            pickIndex++;

            if (available.length === 0) {
                collector.stop('done');
                // Vérification finale : chaque joueur des deux côtés a bien son rôle
                let rolesFixed = 0;
                for (const p of teamBlue) {
                    const m = interaction.guild.members.cache.get(p.id)
                        || await interaction.guild.members.fetch(p.id).catch(() => null);
                    if (m && !m.roles.cache.has(roleBlue.id)) { await m.roles.add(roleBlue).catch(() => {}); rolesFixed++; }
                }
                for (const p of teamRed) {
                    const m = interaction.guild.members.cache.get(p.id)
                        || await interaction.guild.members.fetch(p.id).catch(() => null);
                    if (m && !m.roles.cache.has(roleRed.id)) { await m.roles.add(roleRed).catch(() => {}); rolesFixed++; }
                }
                const finalEmbed = new EmbedBuilder()
                    .setTitle('🏆 Draft terminé !')
                    .addFields(
                        { name: `${TEAM_EMOJI.blue} Blue side (rôle \`blue side\`)`, value: teamBlue.map(p => p.label).join('\n'), inline: true },
                        { name: `${TEAM_EMOJI.red} Red side (rôle \`red side\`)`, value: teamRed.map(p => p.label).join('\n'), inline: true },
                        { name: '🏷️ Rôles', value: `Rôles \`blue side\` / \`red side\` attribués à ${teamBlue.length + teamRed.length} joueur(s)${rolesFixed ? ` (${rolesFixed} réattribué(s) en sécurité)` : ''}.`, inline: false },
                    )
                    .setDescription('Utilise `/moveteam` pour déplacer les équipes vers les salons vocaux, puis `/result` après la game.')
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

// exporté pour les tests
module.exports.buildPickSequence = buildPickSequence;
