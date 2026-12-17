const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players } = require('../db/database');
const riotApi = require('../services/riotApi');
const { formatRank, formatQueue, formatWinrate } = require('../utils/format');
const { LANE_LABELS } = require('../utils/constants');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('profile')
        .setDescription('Profil d\'un joueur enregistré (elo, rang LoL, lanes, W/L).')
        .addUserOption(o => o.setName('joueur').setDescription('Le joueur à afficher (toi par défaut)').setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();
        const target = interaction.options.getUser('joueur') || interaction.user;
        const p = players.get(target.id);
        if (!p) {
            return interaction.editReply(`❌ ${target} n'est pas encore enregistré. Utilise \`/register\`.`);
        }

        // Rafraîchit le rang classé si on a une clé API (solo + flex, shard auto via active-shards)
        let soloLine = '—', flexLine = '—';
        let storedLine = formatRank(p.rank_tier, p.rank_division, p.rank_lp);
        if (p.rank_tier) storedLine += ` (${formatQueue(p.rank_queue)})`;
        if (riotApi.hasApiKey() && p.summoner_id) {
            try {
                const entries = await riotApi.getLeagueEntries(p.summoner_id, p.puuid);
                const solo = entries.find(e => e.queueType === 'RANKED_SOLO_5x5') || null;
                const flex = entries.find(e => e.queueType === 'RANKED_FLEX_SR') || null;
                const best = riotApi.bestRankedEntry(entries);
                players.setRank(target.id, best);
                soloLine = solo ? formatRank(solo.tier, solo.rank, solo.leaguePoints) : 'Non classé';
                flexLine = flex ? formatRank(flex.tier, flex.rank, flex.leaguePoints) : 'Non classé';
                storedLine = best ? `${formatRank(best.tier, best.rank, best.leaguePoints)} (${formatQueue(best.queueType)})` : 'Non classé';
            } catch (err) {
                // on garde le rang en BDD, mais on signale l'erreur API si c'est une erreur de clé
                if (/401|403/.test(err.message)) storedLine = `⚠️ ${err.message}`;
            }
        }

        const total = p.wins + p.losses;
        const embed = new EmbedBuilder()
            .setTitle(`👤 Profil de ${target.displayName}`)
            .setThumbnail(target.displayAvatarURL({ size: 128 }))
            .addFields(
                { name: '🎮 Riot ID', value: `${p.game_name}#${p.tag_line}`, inline: true },
                { name: '📊 Niveau LoL', value: p.summoner_level ? String(p.summoner_level) : '—', inline: true },
                { name: '🏅 Rang solo (live)', value: soloLine, inline: true },
                { name: '🏅 Rang flex (live)', value: flexLine, inline: true },
                { name: '🏅 Dernier rang connu (BDD)', value: storedLine, inline: true },
                { name: '⭐ Elo interne', value: `${p.elo} (peak ${p.peak_elo})`, inline: true },
                { name: '🎯 Lane principale', value: p.main_lane ? (LANE_LABELS[p.main_lane] || p.main_lane) : '—', inline: true },
                { name: '🔄 Lane secondaire', value: p.secondary_lane ? (LANE_LABELS[p.secondary_lane] || p.secondary_lane) : '—', inline: true },
                { name: '🏆 5v5 internes', value: `${p.wins}W / ${p.losses}L`, inline: true },
                { name: '📈 Winrate', value: formatWinrate(p.wins, p.losses), inline: true },
                { name: '🎮 Games enregistrées', value: String(total), inline: true },
            )
            .setColor('#5865f2')
            .setFooter({ text: `Enregistré le ${p.created_at}` });

        await interaction.editReply({ embeds: [embed] });
    },
};
