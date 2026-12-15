const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const live = require('../services/liveClient');
const { formatKda, truncate } = require('../utils/format');

/**
 * Interroge la Live Client Data API de Riot (https://127.0.0.1:2999).
 * ⚠️ Disponible UNIQUEMENT sur la machine où une game est en cours :
 * le bot doit donc tourner sur la machine du joueur concerné.
 */

async function noGame(interaction) {
    return interaction.editReply({
        content: '🎮 Aucune partie détectée sur `127.0.0.1:2999`.\n'
            + 'Lance une game sur **cette machine** (celle où tourne le bot), puis réessaie.',
    });
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('live')
        .setDescription('Infos live de la game en cours via la Live Client Data API (127.0.0.1:2999).')
        .addSubcommand(s => s.setName('status').setDescription('Résumé de la game en cours (gamestats, scores, joueur actif).'))
        .addSubcommand(s => s.setName('players').setDescription('Liste des 10 joueurs de la game (champion, niveau, KDA).'))
        .addSubcommand(s => s.setName('events').setDescription('Derniers événements de la game (kills, objectifs...).'))
        .addSubcommand(s => s.setName('me').setDescription('Infos du joueur local (activeplayer + compétences).'))
        .addSubcommand(s => s.setName('all').setDescription('Toutes les données de la game (/allgamedata, résumé).'))
        .addSubcommand(s => s
            .setName('watch')
            .setDescription('Active/désactive la surveillance auto des games (fin de custom -> résumé + elo).')
            .addStringOption(o => o
                .setName('action')
                .setDescription('Que faire ?')
                .setRequired(true)
                .addChoices(
                    { name: 'on', value: 'on' },
                    { name: 'off', value: 'off' },
                    { name: 'status', value: 'status' },
                ))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'watch') {
            const monitor = require('../services/gameMonitor');
            const action = interaction.options.getString('action');
            if (action === 'on') { monitor.setEnabled(true); return interaction.reply('👁️ Surveillance des games **activée** : à chaque fin de partie, résumé + elo + stats seront enregistrés.'); }
            if (action === 'off') { monitor.setEnabled(false); return interaction.reply('⏸️ Surveillance des games **désactivée**.'); }
            const st = monitor.status();
            return interaction.reply(`📊 Status : enabled=${st.enabled}, running=${st.running}, state=${st.state}${st.game ? ` (game en cours depuis ${new Date(st.game.startedAt).toLocaleTimeString()}, joueur local: ${st.game.activePlayer})` : ''}`);
        }

        await interaction.deferReply();
        if (!(await live.isGameRunning())) return noGame(interaction);

        try {
            if (sub === 'status') {
                const [stats, scores, active] = await Promise.all([
                    live.gameStats(), live.teamScores(), live.activePlayer().catch(() => null),
                ]);
                const min = Math.floor((stats.gameTime || 0) / 60);
                const sec = Math.floor((stats.gameTime || 0) % 60);
                const embed = new EmbedBuilder()
                    .setTitle('🎮 Game en cours')
                    .addFields(
                        { name: '⏱️ Timer', value: `${min}:${String(sec).padStart(2, '0')}`, inline: true },
                        { name: '🗺️ Mode', value: stats.gameMode || '—', inline: true },
                        { name: '🆚 Score', value: `🔵 ${scores?.blueScore ?? '?'} — ${scores?.redScore ?? '?'} 🔴`, inline: true },
                        { name: '👤 Joueur local', value: active
                            ? `${active.summonerName} — ${active.championName} niv. ${active.level} — ${formatKda(active.championsKilled, active.deaths, active.assists)}`
                            : '—', inline: false },
                    )
                    .setColor('#2ecc71');
                return interaction.editReply({ embeds: [embed] });
            }

            if (sub === 'players') {
                const list = await live.playerList();
                const lines = list.map(p => {
                    const team = p.team === 'ORDER' ? '🔵' : '🔴';
                    return `${team} **${p.summonerName}** — ${p.championName} niv. ${p.level} — ${formatKda(p.scores?.kills ?? 0, p.scores?.deaths ?? 0, p.scores?.assists ?? 0)} — or ${p.scores?.gold ?? 0}`;
                });
                const embed = new EmbedBuilder()
                    .setTitle('👥 Joueurs de la game')
                    .setDescription(truncate(lines.join('\n'), 4000))
                    .setColor('#3498db');
                return interaction.editReply({ embeds: [embed] });
            }

            if (sub === 'events') {
                const data = await live.eventData();
                const events = (data.Events || []).slice(-15).reverse();
                const lines = events.map(e => `\`[${Math.floor((e.gameTime || 0) / 60)}:${String(Math.floor((e.gameTime || 0) % 60)).padStart(2, '0')}]\` ${e.type}${e.killerName ? ` — ${e.killerName}` : ''}${e.victimName ? ` a tué ${e.victimName}` : ''}${e.monsterType ? ` (${e.monsterType})` : ''}`);
                const embed = new EmbedBuilder()
                    .setTitle('📜 Derniers événements')
                    .setDescription(truncate(lines.join('\n') || 'Aucun événement.', 4000))
                    .setColor('#e67e22');
                return interaction.editReply({ embeds: [embed] });
            }

            if (sub === 'me') {
                const [active, abilities] = await Promise.all([
                    live.activePlayer(),
                    live.activePlayerAbilities().catch(() => null),
                ]);
                const spells = abilities
                    ? ['Q', 'W', 'E', 'R'].map((l, i) => `${l}: niv. ${abilities.abilityLevel?.[i] ?? '?'}`).join(' — ')
                    : '—';
                const embed = new EmbedBuilder()
                    .setTitle(`👤 ${active.summonerName}`)
                    .addFields(
                        { name: 'Champion', value: `${active.championName} niv. ${active.level}`, inline: true },
                        { name: 'KDA', value: formatKda(active.championsKilled, active.deaths, active.assists), inline: true },
                        { name: 'Or', value: String(active.currentGold ?? 0), inline: true },
                        { name: 'Sorts', value: spells, inline: false },
                    )
                    .setColor('#9b59b6');
                return interaction.editReply({ embeds: [embed] });
            }

            // sub === 'all'
            const all = await live.allGameData();
            const active = all.activePlayer;
            const embed = new EmbedBuilder()
                .setTitle('🎮 /allgamedata (résumé)')
                .addFields(
                    { name: 'Joueur actif', value: active ? `${active.summonerName} — ${active.championName} niv. ${active.level}` : '—', inline: false },
                    { name: 'Joueurs', value: String(all.allPlayers?.length ?? 0), inline: true },
                    { name: 'Timer', value: `${Math.floor((all.gameData?.gameTime || 0) / 60)} min`, inline: true },
                )
                .setColor('#2ecc71');
            return interaction.editReply({ embeds: [embed] });
        } catch (err) {
            console.error('Erreur /live :', err.message);
            return interaction.editReply(`❌ Erreur Live Client API : ${err.message}`);
        }
    },
};
