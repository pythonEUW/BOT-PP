const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players } = require('../db/database');
const riotApi = require('../services/riotApi');
const { formatRank, formatWinrate } = require('../utils/format');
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

        // Rafraîchit le rang classé si on a une clé API
        let rankLine = formatRank(p.rank_tier, p.rank_division, p.rank_lp);
        if (riotApi.hasApiKey() && p.summoner_id) {
            try {
                const entry = await riotApi.getSoloQueueEntry(p.summoner_id);
                players.setRank(target.id, entry);
                rankLine = formatRank(entry?.tier, entry?.rank, entry?.leaguePoints);
            } catch { /* on garde le rang en BDD */ }
        }

        const total = p.wins + p.losses;
        const embed = new EmbedBuilder()
            .setTitle(`👤 Profil de ${target.displayName}`)
            .setThumbnail(target.displayAvatarURL({ size: 128 }))
            .addFields(
                { name: '🎮 Riot ID', value: `${p.game_name}#${p.tag_line}`, inline: true },
                { name: '📊 Niveau LoL', value: p.summoner_level ? String(p.summoner_level) : '—', inline: true },
                { name: '🏅 Rang solo', value: rankLine, inline: true },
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
