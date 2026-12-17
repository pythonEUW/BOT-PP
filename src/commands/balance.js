const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players } = require('../db/database');
const riotApi = require('../services/riotApi');
const eloService = require('../services/elo');
const { getOrCreateTeamRole, TEAM_EMOJI } = require('../utils/teams');
const { TIERS, TIERS_FR, LANE_LABELS } = require('../utils/constants');

const tierChoices = TIERS.map(t => ({ name: TIERS_FR[t] || t, value: t }));

module.exports = {
    data: new SlashCommandBuilder()
        .setName('balance')
        .setDescription('Équilibre deux équipes 5v5 à partir des joueurs d\'un salon vocal')
        .addChannelOption(o => o
            .setName('salon')
            .setDescription('Salon vocal à balancer (défaut : celui où tu es)')
            .addChannelTypes(2) // GuildVoice
            .setRequired(false))
        .addStringOption(o => o
            .setName('source')
            .setDescription('Source du score d\'équilibrage (défaut : elo interne)')
            .addChoices(
                { name: '⭐ Elo interne (5v5 du serveur)', value: 'internal' },
                { name: '🏅 Elo LoL classé (tier + LP)', value: 'ranked' },
            )
            .setRequired(false))
        .addStringOption(o => o.setName('tier_min').setDescription('Filtre : classe minimale incluse (ex: Gold)').addChoices(...tierChoices).setRequired(false))
        .addStringOption(o => o.setName('tier_max').setDescription('Filtre : classe maximale incluse (ex: Platine)').addChoices(...tierChoices).setRequired(false))
        .addBooleanOption(o => o.setName('attribuer_roles').setDescription('Donner les rôles blue side / red side (défaut : oui)').setRequired(false))
        .addBooleanOption(o => o.setName('afficher_lanes').setDescription('Proposer une répartition des lanes (défaut : oui)').setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();

        const source = interaction.options.getString('source') || 'internal';
        const minTier = interaction.options.getString('tier_min');
        const maxTier = interaction.options.getString('tier_max');
        const assignRoles = interaction.options.getBoolean('attribuer_roles') ?? true;
        const showLanes = interaction.options.getBoolean('afficher_lanes') ?? true;

        // 1. Salon vocal cible
        const channel = interaction.options.getChannel('salon') || interaction.member.voice?.channel;
        if (!channel) {
            return interaction.editReply('❌ Tu dois être dans un salon vocal (ou en préciser un) pour balancer les équipes.');
        }

        // 2. Joueurs du vocal enregistrés en BDD
        const members = [...channel.members.values()].filter(m => !m.user.bot);
        const registered = [];
        const unregistered = [];
        for (const m of members) {
            const p = players.get(m.id);
            if (p) registered.push({ ...p, member: m });
            else unregistered.push(m.displayName);
        }
        if (registered.length < 4) {
            return interaction.editReply(`❌ Il faut au moins **4 joueurs enregistrés** dans le salon vocal (${registered.length} trouvé(s)). Pense à \`/register\`.`);
        }

        // 3. Rafraîchit le rang classé si nécessaire (filtre de classe ou source ranked)
        const needsRank = source === 'ranked' || minTier || maxTier;
        if (needsRank) {
            if (!riotApi.hasApiKey()) {
                return interaction.editReply('❌ Le filtre par classe / la source "rang LoL" nécessite `RIOT_API_KEY` côté bot.');
            }
            for (const p of registered) {
                if (!p.rank_tier && p.summoner_id) {
                    try {
                        const entry = await riotApi.getBestRankedEntry(p.summoner_id, p.puuid);
                        players.setRank(p.discord_id, entry);
                        Object.assign(p, {
                            rank_tier: entry?.tier ?? null,
                            rank_division: entry?.rank ?? null,
                            rank_lp: entry?.leaguePoints ?? null,
                            rank_queue: entry?.queueType ?? null,
                        });
                    } catch { /* non classé ou erreur -> gardé tel quel */ }
                }
            }
        }

        // 4. Filtre par classe (tier LoL)
        let pool = registered;
        let filteredOut = [];
        if (minTier || maxTier) {
            pool = registered.filter(p => eloService.isTierInRange(p.rank_tier, minTier, maxTier));
            filteredOut = registered.filter(p => !eloService.isTierInRange(p.rank_tier, minTier, maxTier))
                .map(p => p.member.displayName);
            if (pool.length < 4) {
                return interaction.editReply(`❌ Après filtre de classe (${minTier || '—'} → ${maxTier || '—'}), il reste ${pool.length} joueur(s). Il en faut au moins 4.`);
            }
        }

        // 5. Score d'équilibrage
        const getScore = source === 'ranked'
            ? (p) => eloService.rankedToScore({ tier: p.rank_tier, rank: p.rank_division, leaguePoints: p.rank_lp })
                ?? (p.elo - 1000) / 4 + 400 // fallback : ramène l'elo interne dans l'échelle "rang"
            : (p) => p.elo;

        // 6. Ajuste la taille : max 10 (5v5), pair obligatoire
        const notes = [];
        pool.sort((a, b) => getScore(b) - getScore(a));
        if (pool.length > 10) {
            notes.push(`ℹ️ Plus de 10 joueurs : seuls les 10 premiers (score le plus haut) sont pris en compte. Exclus : ${pool.slice(10).map(p => p.member.displayName).join(', ')}.`);
            pool = pool.slice(0, 10);
        }
        if (pool.length % 2 !== 0) {
            const dropped = pool.pop();
            notes.push(`ℹ️ Nombre impair : **${dropped.member.displayName}** est laissé de côté pour garder des équipes égales.`);
        }

        // 7. Split optimal
        const { teamA, teamB, diffA, diffB, diff } = eloService.balanceTeams(pool, getScore);

        // 8. Lanes
        const lanesA = showLanes ? eloService.assignLanes(teamA, getScore) : new Map();
        const lanesB = showLanes ? eloService.assignLanes(teamB, getScore) : new Map();

        const fmtScore = (p) => source === 'ranked'
            ? (eloService.rankedToScore({ tier: p.rank_tier, rank: p.rank_division, leaguePoints: p.rank_lp })?.toFixed(1) ?? '?')
            : String(p.elo);

        const teamLine = (team, lanes) => team.map(p => {
            const lane = [...lanes.entries()].find(([, pl]) => pl.discord_id === p.discord_id);
            return `${lane ? `**${LANE_LABELS[lane[0]] || lane[0]}** — ` : ''}<@${p.discord_id}> (${fmtScore(p)})`;
        }).join('\n');

        const embed = new EmbedBuilder()
            .setTitle('⚖️ Équilibrage des équipes')
            .setDescription(`Source : ${source === 'ranked' ? '🏅 elo LoL classé (tier + LP)' : '⭐ elo interne'}${minTier || maxTier ? ` — filtre classe : ${minTier || '—'} → ${maxTier || '—'}` : ''}`)
            .addFields(
                { name: `${TEAM_EMOJI.blue} Blue side — somme ${diffA.toFixed(1)}`, value: teamLine(teamA, lanesA), inline: true },
                { name: `${TEAM_EMOJI.red} Red side — somme ${diffB.toFixed(1)}`, value: teamLine(teamB, lanesB), inline: true },
                { name: '📏 Différence', value: `**${diff.toFixed(1)}** point(s) — split optimal`, inline: false },
            )
            .setColor('#f39c12');

        if (unregistered.length) notes.push(`⚠️ Non enregistrés (ignorés) : ${unregistered.join(', ')} — utilise \`/register\`.`);
        if (filteredOut.length) notes.push(`🚫 Hors filtre de classe : ${filteredOut.join(', ')}.`);
        if (notes.length) embed.setFooter({ text: notes.join('\n') });

        // 9. Attribution des rôles
        if (assignRoles) {
            const roleBlue = await getOrCreateTeamRole(interaction.guild, 'blue');
            const roleRed = await getOrCreateTeamRole(interaction.guild, 'red');
            for (const p of teamA) await p.member.roles.add(roleBlue).catch(() => {});
            for (const p of teamB) await p.member.roles.add(roleRed).catch(() => {});
            embed.addFields({ name: '🏷️ Rôles', value: 'Rôles `blue side` / `red side` attribués. `/moveteam` pour déplacer tout le monde, `/result` après la game.' });
        }

        await interaction.editReply({ embeds: [embed] });
    },
};
