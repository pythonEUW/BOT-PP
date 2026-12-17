const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { players } = require('../db/database');
const riotApi = require('../services/riotApi');
const elo = require('../services/elo');
const { formatRank } = require('../utils/format');
const config = require('../config');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('register')
        .setDescription('Lie ton compte Discord à ton Riot ID (ex: Faker#KR1).')
        .addStringOption(o => o.setName('game_name').setDescription('Riot ID (partie avant le #)').setRequired(true))
        .addStringOption(o => o.setName('tag_line').setDescription('Tag Riot (après le #)').setRequired(true))
        .addBooleanOption(o => o.setName('seed_elo').setDescription('Seeding de l\'elo interne depuis ton rang classé (recommandé, défaut: oui)').setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();
        const gameName = interaction.options.getString('game_name').trim();
        const tagLine = interaction.options.getString('tag_line').trim().replace(/^#/, '');
        const seed = interaction.options.getBoolean('seed_elo') ?? true;

        if (!riotApi.hasApiKey()) {
            return interaction.editReply('❌ `RIOT_API_KEY` non configurée côté bot.');
        }

        let profile;
        try {
            profile = await riotApi.getRiotProfile(gameName, tagLine);
        } catch (err) {
            return interaction.editReply(`❌ ${err.message} Vérifie ton Riot ID (ex: \`/register Faker KR1\`) et ta région (le shard actif est auto-détecté via active-shards).`);
        }

        const { account, summoner, soloQueue, flexQueue, bestQueue } = profile;
        const discordId = interaction.user.id;

        const existing = players.get(discordId);
        const startElo = (!existing && seed) ? elo.seedEloFromRank(bestQueue) : (existing?.elo ?? config.ELO_START);

        players.upsert({
            discord_id: discordId,
            game_name: account.gameName,
            tag_line: account.tagLine,
            puuid: account.puuid,
            summoner_id: summoner.id,
            summoner_level: summoner.summonerLevel,
            elo: startElo,
        });
        players.setRank(discordId, bestQueue);

        const embed = new EmbedBuilder()
            .setTitle('✅ Compte enregistré')
            .setDescription(`**${interaction.user.displayName}** est maintenant lié à **${account.gameName}#${account.tagLine}**`)
            .addFields(
                { name: '🎮 Riot ID', value: `${account.gameName}#${account.tagLine}`, inline: true },
                { name: '📊 Niveau', value: String(summoner.summonerLevel), inline: true },
                { name: '🏅 Rang solo', value: soloQueue ? formatRank(soloQueue.tier, soloQueue.rank, soloQueue.leaguePoints) : 'Non classé', inline: true },
                { name: '🏅 Rang flex', value: flexQueue ? formatRank(flexQueue.tier, flexQueue.rank, flexQueue.leaguePoints) : 'Non classé', inline: true },
                { name: '⭐ Elo interne', value: `${startElo}${seed && !existing ? ` (seed depuis ${bestQueue ? 'le rang' : '1000, non classé'})` : ''}`, inline: true },
            )
            .setColor('#57f287');

        await interaction.editReply({ embeds: [embed] });
    },
};
