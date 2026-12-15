const { EventEmitter } = require('events');
const config = require('../config');
const live = require('./liveClient');
const eloService = require('./elo');
const { players, matches, gameEvents, liveGames } = require('../db/database');

/**
 * Surveille la Live Client Data API (127.0.0.1:2999) en local :
 *  - détecte le début d'une game (l'API répond),
 *  - suit les events (/liveclientdata/eventdata, dont l'event GameEnd avec Result Win/Lose),
 *  - à la fin de la game : vainqueur, stats par joueur, attribution de l'elo interne,
 *    match enregistré en BDD, résumé stocké, et event 'gameEnd' émis (posté sur Discord par index.js).
 *
 * ⚠️ Ne voit que les games de la machine où tourne le bot.
 * Les customs n'étant pas exposés par match-v5, le vainqueur vient de l'event GameEnd
 * (Result du point de vue du joueur local), fallback sur les scores d'équipe.
 */

const MIN_GAME_MS = 60_000;      // ignore les games < 60 s (remake, test)
const COOLDOWN_AFTER_END_MS = 30_000; // évite de redétecter pendant l'écran de fin

class GameMonitor extends EventEmitter {
    constructor({ liveClient = live, pollMs = config.LIVE_POLL_INTERVAL_MS, enabled = config.LIVE_WATCH_ENABLED } = {}) {
        super();
        this.live = liveClient;
        this.pollMs = pollMs;
        this.enabled = enabled;
        this.state = 'idle'; // 'idle' | 'in_game'
        this.timer = null;
        this.busy = false;
        this.game = null;
        this.cooldownUntil = 0;
    }

    start() {
        if (!this.enabled || this.timer) return false;
        this.timer = setInterval(() => this.tick(), this.pollMs);
        this.timer.unref?.();
        console.log(`👁️  Surveillance Live Client API activée (poll toutes les ${this.pollMs} ms)`);
        return true;
    }

    stop() {
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
        this.state = 'idle';
        this.game = null;
    }

    setEnabled(on) { this.enabled = on; if (on) this.start(); else this.stop(); }

    status() {
        return {
            enabled: this.enabled,
            running: Boolean(this.timer),
            state: this.state,
            game: this.game ? { startedAt: this.game.startedAt, activePlayer: this.game.activeName } : null,
        };
    }

    async tick() {
        if (this.busy) return;
        this.busy = true;
        try {
            const up = await this.live.isGameRunning().catch(() => false);
            if (up && this.state === 'idle') {
                if (Date.now() < this.cooldownUntil) return; // écran de fin encore actif
                await this._onStart();
            } else if (up && this.state === 'in_game') {
                await this._onTick();
            } else if (!up && this.state === 'in_game') {
                await this._onEnd('api_down');
            }
        } catch (err) {
            console.error('gameMonitor tick:', err.message);
        } finally {
            this.busy = false;
        }
    }

    async _onStart() {
        const [allData, active, stats] = await Promise.all([
            this.live.allGameData().catch(() => null),
            this.live.activePlayer().catch(() => null),
            this.live.gameStats().catch(() => null),
        ]);
        this.game = {
            startedAt: Date.now(),
            startGameTime: stats?.gameTime || 0,
            activePuuid: active?.puuid || null,
            activeName: active?.summonerName || null,
            activeTeam: allData?.activePlayer?.team || null, // 'ORDER' (bleu) | 'CHAOS' (rouge)
            lastAll: allData,
            lastScores: null,
            lastEventId: 0,
            endResult: null,
            finalized: false,
        };
        this.state = 'in_game';
        console.log(`🎮 Game détectée (joueur local: ${this.game.activeName || 'spectateur'})`);
    }

    async _onTick() {
        const g = this.game;
        if (!g) return;
        // 1. events (avec détection GameEnd)
        try {
            const ev = await this.live.eventData();
            for (const e of ev?.Events || []) {
                if (e.EventID > g.lastEventId) {
                    g.lastEventId = e.EventID;
                    gameEvents.add(e.EventTime ?? null, e);
                    if (e.EventName === 'GameEnd' && e.Result) {
                        g.endResult = e.Result; // 'Win' | 'Lose' (point de vue du joueur local)
                        await this._onEnd('game_end_event');
                        return;
                    }
                }
            }
        } catch { /* API momentanément indisponible */ }
        // 2. snapshot stats courante
        try {
            const [allData, scores] = await Promise.all([
                this.live.allGameData().catch(() => null),
                this.live.teamScores().catch(() => null),
            ]);
            if (allData) g.lastAll = allData;
            if (scores) g.lastScores = scores;
        } catch { /* idem */ }
    }

    async _onEnd(reason) {
        const g = this.game;
        if (!g || g.finalized) return;
        g.finalized = true;
        this.state = 'idle';
        this.cooldownUntil = Date.now() + COOLDOWN_AFTER_END_MS;

        const lastAll = g.lastAll;
        const gameTime = lastAll?.gameData?.gameTime ?? g.startGameTime ?? 0;
        const durationMs = Date.now() - g.startedAt;
        if (durationMs < MIN_GAME_MS) {
            console.log('⏭️ Game trop courte (< 60 s), ignorée.');
            this.game = null;
            return;
        }

        // --- vainqueur ---
        let winner = null; // 'blue' | 'red'
        const activeTeam = g.activeTeam || lastAll?.activePlayer?.team;
        if (g.endResult && activeTeam) {
            const activeWon = g.endResult === 'Win';
            winner = (activeTeam === 'ORDER') === activeWon ? 'blue' : 'red';
        } else if (g.lastScores) {
            winner = (g.lastScores.blueScore ?? 0) >= (g.lastScores.redScore ?? 0) ? 'blue' : 'red';
        }

        // --- joueurs de la game ---
        const teamOf = (p) => (p.team === 'ORDER' ? 'blue' : 'red');
        const all = (lastAll?.allPlayers || []).map((p) => {
            const reg = p.puuid ? players.getByPuuid(p.puuid) : null;
            return {
                summonerName: p.summonerName,
                championName: p.championName,
                level: p.level,
                team: teamOf(p),
                puuid: p.puuid || null,
                discord_id: reg?.discord_id || null,
                elo: reg?.elo ?? null,
                kills: p.scores?.kills ?? 0,
                deaths: p.scores?.deaths ?? 0,
                assists: p.scores?.assists ?? 0,
                cs: p.scores?.creepScore ?? 0,
                gold: Math.round(p.scores?.gold ?? 0),
            };
        });
        const blue = all.filter((p) => p.team === 'blue');
        const red = all.filter((p) => p.team === 'red');

        // --- elo interne (joueurs enregistrés uniquement) ---
        const blueReg = blue.filter((p) => p.discord_id).map((p) => ({ discord_id: p.discord_id, elo: p.elo }));
        const redReg = red.filter((p) => p.discord_id).map((p) => ({ discord_id: p.discord_id, elo: p.elo }));
        let updates = [];
        let matchRow = null;
        if (winner && blueReg.length > 0 && redReg.length > 0) {
            updates = eloService.updateTeamElo(blueReg, redReg, winner === 'blue' ? 1 : 0);
            for (const u of updates) {
                const inBlue = blueReg.some((p) => p.discord_id === u.discord_id);
                players.applyResult(u.discord_id, u.eloAfter, (winner === 'blue') === inBlue);
            }
            const avg = (arr) => arr.reduce((s, p) => s + p.elo, 0) / arr.length;
            matchRow = matches.add({
                winner,
                teamBlue: blueReg,
                teamRed: redReg,
                avgEloBlue: avg(blueReg),
                avgEloRed: avg(redReg),
            });
        }

        // --- persistance du résumé ---
        const row = liveGames.add({
            started_at: new Date(g.startedAt).toISOString(),
            duration_s: Math.round(gameTime || durationMs / 1000),
            winner,
            reason,
            active_player: g.activeName,
            blue,
            red,
            elo_updates: updates,
        });

        this.game = null;
        this.emit('gameEnd', {
            row, winner, reason,
            blue, red, updates,
            durationS: Math.round(gameTime || durationMs / 1000),
            activePlayer: g.activeName,
            matchRow,
        });
        console.log(`🏁 Fin de game enregistrée (vainqueur: ${winner || 'inconnu'}, ${updates.length} elo(s) mis à jour)`);
    }
}

const monitor = new GameMonitor();
module.exports = monitor;
module.exports.GameMonitor = GameMonitor;
