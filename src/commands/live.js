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

/**
 * Snapshot normalisé de la game en cours, en croisant les bons endpoints :
 * - /liveclientdata/activeplayer          -> summonerName, level, currentGold (PAS de championName ni de KDA)
 * - /liveclientdata/allgamedata           -> activePlayer (championName, level, team, scores), allPlayers, gameData
 * - /liveclientdata/playerscores/{name}   -> kills, deaths, assists, creepScore, wardScore
 * - /liveclientdata/activeplayerabilities -> { Q: {abilityLevel}, W: ..., E: ..., R: ... }
 * - score par équipe : somme des kills de allPlayers par team (pas d'endpoint teamscores fiable)
 */
async function liveSnapshot() {
    const [active, all, abilities] = await Promise.all([
        live.activePlayer().catch(() => null),
        live.allGameData().catch(() => null),
        live.activePlayerAbilities().catch(() => null),
    ]);
    const me = all?.activePlayer || {};
    const name = active?.summonerName || me.riotId || me.summonerName || null;
    const scores = name ? await live.playerScores(name).catch(() => null) : null;

    const allPlayers = all?.allPlayers || [];
    const teamKills = (team) => allPlayers
        .filter(p => p.team === team)
        .reduce((s, p) => s + (p.scores?.kills ?? 0), 0);

    return {
        active,
        all,
        gameData: all?.gameData || {},
        allPlayers,
        blueScore: teamKills('ORDER'),
        redScore: teamKills('CHAOS'),
        me: {
            summonerName: name,
            riotId: me.riotId || null,
            championName: me.championName || '—',
            level: me.level ?? active?.level ?? 0,
            team: me.team || null,
            kills: scores?.kills ?? me.scores?.kills ?? 0,
            deaths: scores?.deaths ?? me.scores?.deaths ?? 0,
            assists: scores?.assists ?? me.scores?.assists ?? 0,
            cs: scores?.creepScore ?? me.scores?.creepScore ?? 0,
            gold: Math.round(active?.currentGold ?? me.currentGold ?? 0),
            spells: ['Q', 'W', 'E', 'R'].map(l => `${l}: niv. ${abilities?.[l]?.abilityLevel ?? 0}`),
        },
    };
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
                const [stats, snap] = await Promise.all([
                    live.gameStats().catch(() => ({})),
                    liveSnapshot(),
                ]);
                const gameTime = stats.gameTime ?? snap.gameData.gameTime ?? 0;
                const min = Math.floor(gameTime / 60);
                const sec = Math.floor(gameTime % 60);
                const me = snap.me;
                const embed = new EmbedBuilder()
                    .setTitle('🎮 Game en cours')
                    .addFields(
                        { name: '⏱️ Timer', value: `${min}:${String(sec).padStart(2, '0')}`, inline: true },
                        { name: '🗺️ Mode', value: stats.gameMode || snap.gameData.gameMode || '—', inline: true },
                        { name: '🆚 Score', value: `🔵 ${snap.blueScore} — ${snap.redScore} 🔴`, inline: true },
                        { name: '👤 Joueur local', value: me.summonerName
                            ? `${me.summonerName} — ${me.championName} niv. ${me.level} — ${formatKda(me.kills, me.deaths, me.assists)}`
                            : '—', inline: false },
                    )
                    .setColor('#2ecc71');
                return interaction.editReply({ embeds: [embed] });
            }

            if (sub === 'players') {
                const snap = await liveSnapshot();
                const byName = new Map(snap.allPlayers.map(p => [p.summonerName, p]));
                const list = await live.playerList().catch(() => snap.allPlayers);
                const lines = list.map(p => {
                    const full = byName.get(p.summonerName) || p;
                    const team = full.team === 'ORDER' ? '🔵' : '🔴';
                    const gold = Math.round(full.scores?.gold ?? 0);
                    return `${team} **${p.riotId || p.summonerName}** — ${full.championName || '?'} niv. ${full.level ?? '?'} — ${formatKda(full.scores?.kills, full.scores?.deaths, full.scores?.assists)} — or ${gold}`;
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
                const lines = events.map(e => {
                    const t = e.EventTime ?? 0;
                    return `\`[${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}]\` ${e.EventName || 'Event'}${e.KillerName ? ` — ${e.KillerName}` : ''}${e.VictimName ? ` a tué ${e.VictimName}` : ''}${e.MonsterType ? ` (${e.MonsterType})` : ''}`;
                });
                const embed = new EmbedBuilder()
                    .setTitle('📜 Derniers événements')
                    .setDescription(truncate(lines.join('\n') || 'Aucun événement.', 4000))
                    .setColor('#e67e22');
                return interaction.editReply({ embeds: [embed] });
            }

            if (sub === 'me') {
                const snap = await liveSnapshot();
                const me = snap.me;
                const embed = new EmbedBuilder()
                    .setTitle(`👤 ${me.summonerName || '—'}`)
                    .addFields(
                        { name: 'Champion', value: `${me.championName} niv. ${me.level}`, inline: true },
                        { name: 'KDA', value: formatKda(me.kills, me.deaths, me.assists), inline: true },
                        { name: 'Or', value: String(me.gold), inline: true },
                        { name: 'CS', value: String(me.cs), inline: true },
                        { name: 'Sorts', value: me.spells.join(' — '), inline: false },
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
