// SQLite embarqué dans Node (>= 22.5) : aucune dépendance native à compiler.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const config = require('../config');

// Le dossier de la BDD est créé si besoin (data/ est gitignoré)
fs.mkdirSync(path.dirname(config.DB_PATH), { recursive: true });

const db = new DatabaseSync(config.DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS players (
    discord_id        TEXT PRIMARY KEY,            -- ID Discord du joueur
    game_name         TEXT NOT NULL,               -- Riot ID (partie avant le #)
    tag_line          TEXT NOT NULL,               -- Riot ID (tag après le #)
    puuid             TEXT,                        -- PUUID Riot
    summoner_id       TEXT,                        -- Summoner ID
    summoner_level    INTEGER,
    main_lane         TEXT,                        -- lane principale (TOP/JUNGLE/MID/ADC/SUPPORT)
    secondary_lane    TEXT,                        -- lane secondaire
    elo               INTEGER NOT NULL DEFAULT 1000, -- elo interne du serveur
    peak_elo          INTEGER NOT NULL DEFAULT 1000,
    wins              INTEGER NOT NULL DEFAULT 0,   -- victoires en 5v5 interne
    losses            INTEGER NOT NULL DEFAULT 0,   -- défaites en 5v5 interne
    rank_tier         TEXT,                        -- dernier tier classé connu (GOLD...)
    rank_division     TEXT,                        -- IV..I
    rank_lp           INTEGER,                       -- LP
    rank_queue        TEXT,                        -- file concernée: RANKED_SOLO_5x5 | RANKED_FLEX_SR
    rank_updated_at   TEXT,                        -- date de la dernière synchro du rank
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS matches (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    played_at     TEXT NOT NULL DEFAULT (datetime('now')),
    winner        TEXT,                            -- 'blue' | 'red' | NULL
    team_blue     TEXT NOT NULL,                   -- JSON: [{discord_id, elo_before}]
    team_red      TEXT NOT NULL,                   -- JSON: [{discord_id, elo_before}]
    avg_elo_blue  REAL,
    avg_elo_red   REAL
);

CREATE TABLE IF NOT EXISTS game_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
    game_time   REAL,                              -- temps de game (s) au moment de l'event
    event_json  TEXT NOT NULL                     -- event brut de la Live Client Data API
);

-- Games custom détectées automatiquement via la Live Client Data API
CREATE TABLE IF NOT EXISTS live_games (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at   TEXT,
    ended_at     TEXT NOT NULL DEFAULT (datetime('now')),
    duration_s   INTEGER,                          -- durée de la game (s)
    winner       TEXT,                             -- 'blue' | 'red' | NULL
    reason       TEXT,                             -- 'game_end_event' | 'api_down'
    active_player TEXT,                            -- joueur local (machine du bot)
    blue         TEXT NOT NULL,                    -- JSON: [{summonerName, championName, kda, cs, gold, discord_id, elo}]
    red          TEXT NOT NULL,                    -- JSON idem
    elo_updates  TEXT                               -- JSON: [{discord_id, eloBefore, eloAfter, delta}]
);

CREATE INDEX IF NOT EXISTS idx_matches_played_at ON matches(played_at);
CREATE INDEX IF NOT EXISTS idx_events_recorded_at ON game_events(recorded_at);
`);

// Migration : ajoute rank_queue si la table existait déjà sans la colonne
try {
    const cols = db.prepare(`PRAGMA table_info(players)`).all().map(c => c.name);
    if (!cols.includes('rank_queue')) db.exec(`ALTER TABLE players ADD COLUMN rank_queue TEXT`);
} catch (e) {
    console.error('Migration rank_queue:', e.message);
}

/* ------------------------------ players ------------------------------ */

const stmts = {
    upsertPlayer: db.prepare(`
        INSERT INTO players (discord_id, game_name, tag_line, puuid, summoner_id, summoner_level, elo, peak_elo)
        VALUES (@discord_id, @game_name, @tag_line, @puuid, @summoner_id, @summoner_level, @elo, @elo)
        ON CONFLICT(discord_id) DO UPDATE SET
            game_name = excluded.game_name,
            tag_line = excluded.tag_line,
            puuid = excluded.puuid,
            summoner_id = excluded.summoner_id,
            summoner_level = excluded.summoner_level,
            updated_at = datetime('now')
    `),
    setRiotIds: db.prepare(`
        UPDATE players SET puuid = @puuid, summoner_id = @summoner_id,
            summoner_level = @summoner_level, updated_at = datetime('now')
        WHERE discord_id = @discord_id
    `),
    getPlayer: db.prepare(`SELECT * FROM players WHERE discord_id = ?`),
    getPlayerByPuuid: db.prepare(`SELECT * FROM players WHERE puuid = ?`),
    listPlayers: db.prepare(`SELECT * FROM players ORDER BY elo DESC, wins DESC`),
    setLane: db.prepare(`
        UPDATE players SET main_lane = @main_lane, secondary_lane = @secondary_lane,
            updated_at = datetime('now') WHERE discord_id = @discord_id
    `),
    setRank: db.prepare(`
        UPDATE players SET rank_tier = @rank_tier, rank_division = @rank_division,
            rank_lp = @rank_lp, rank_queue = @rank_queue, rank_updated_at = datetime('now'),
            updated_at = datetime('now') WHERE discord_id = @discord_id
    `),
    applyResult: db.prepare(`
        UPDATE players SET elo = @elo, peak_elo = MAX(peak_elo, @elo),
            wins = wins + @win, losses = losses + @loss,
            updated_at = datetime('now') WHERE discord_id = @discord_id
    `),
    deletePlayer: db.prepare(`DELETE FROM players WHERE discord_id = ?`),

    /* ------------------------------ matches ------------------------------ */

    addMatch: db.prepare(`
        INSERT INTO matches (winner, team_blue, team_red, avg_elo_blue, avg_elo_red)
        VALUES (@winner, @team_blue, @team_red, @avg_elo_blue, @avg_elo_red)
    `),
    getMatch: db.prepare(`SELECT * FROM matches WHERE id = ?`),
    listMatches: db.prepare(`SELECT * FROM matches ORDER BY played_at DESC LIMIT ?`),
    getPlayerMatches: db.prepare(`
        SELECT * FROM matches
        WHERE team_blue LIKE '%' || ? || '%' OR team_red LIKE '%' || ? || '%'
        ORDER BY played_at DESC LIMIT ?
    `),
    countPlayerGames: db.prepare(`
        SELECT COUNT(*) AS n FROM matches
        WHERE team_blue LIKE '%' || ? || '%' OR team_red LIKE '%' || ? || '%'
    `),

    /* ------------------------------ game_events ------------------------------ */

    addGameEvent: db.prepare(`
        INSERT INTO game_events (game_time, event_json) VALUES (@game_time, @event_json)
    `),
    listGameEvents: db.prepare(`SELECT * FROM game_events ORDER BY id DESC LIMIT ?`),
    clearGameEvents: db.prepare(`DELETE FROM game_events`),

    /* ------------------------------ live_games ------------------------------ */

    addLiveGame: db.prepare(`
        INSERT INTO live_games (started_at, ended_at, duration_s, winner, reason, active_player, blue, red, elo_updates)
        VALUES (@started_at, datetime('now'), @duration_s, @winner, @reason, @active_player, @blue, @red, @elo_updates)
    `),
    getLiveGame: db.prepare(`SELECT * FROM live_games WHERE id = ?`),
    listLiveGames: db.prepare(`SELECT * FROM live_games ORDER BY ended_at DESC LIMIT ?`),
};

const players = {
    upsert(p) { return stmts.upsertPlayer.run(p); },
    setRiotIds(discordId, puuid, summonerId, level) {
        return stmts.setRiotIds.run({ discord_id: discordId, puuid, summoner_id: summonerId, summoner_level: level });
    },
    get(discordId) { return stmts.getPlayer.get(discordId); },
    getByPuuid(puuid) { return stmts.getPlayerByPuuid.get(puuid); },
    list() { return stmts.listPlayers.all(); },
    setLane(discordId, main, secondary) {
        return stmts.setLane.run({ discord_id: discordId, main_lane: main, secondary_lane: secondary });
    },
    setRank(discordId, entry) {
        return stmts.setRank.run({
            discord_id: discordId,
            rank_tier: entry ? entry.tier : null,
            rank_division: entry ? entry.rank : null,
            rank_lp: entry ? entry.leaguePoints : null,
            rank_queue: entry ? (entry.queueType || null) : null,
        });
    },
    applyResult(discordId, newElo, won) {
        return stmts.applyResult.run({
            discord_id: discordId, elo: newElo,
            win: won ? 1 : 0, loss: won ? 0 : 1,
        });
    },
    remove(discordId) { return stmts.deletePlayer.run(discordId); },
};

const matches = {
    add({ winner, teamBlue, teamRed, avgEloBlue, avgEloRed }) {
        const info = stmts.addMatch.run({
            winner,
            team_blue: JSON.stringify(teamBlue),
            team_red: JSON.stringify(teamRed),
            avg_elo_blue: avgEloBlue,
            avg_elo_red: avgEloRed,
        });
        return stmts.getMatch.get(info.lastInsertRowid);
    },
    list(limit = 20) { return stmts.listMatches.all(limit); },
    forPlayer(discordId, limit = 10) { return stmts.getPlayerMatches.all(discordId, discordId, limit); },
    countForPlayer(discordId) { return stmts.countPlayerGames.get(discordId, discordId).n; },
};

const gameEvents = {
    add(gameTime, event) {
        return stmts.addGameEvent.run({ game_time: gameTime, event_json: JSON.stringify(event) });
    },
    list(limit = 50) { return stmts.listGameEvents.all(limit); },
    clear() { return stmts.clearGameEvents.run(); },
};

const liveGames = {
    add({ started_at, duration_s, winner, reason, active_player, blue, red, elo_updates }) {
        const info = stmts.addLiveGame.run({
            started_at,
            duration_s,
            winner,
            reason,
            active_player,
            blue: JSON.stringify(blue),
            red: JSON.stringify(red),
            elo_updates: JSON.stringify(elo_updates || []),
        });
        return stmts.getLiveGame.get(info.lastInsertRowid);
    },
    get(id) { return stmts.getLiveGame.get(id); },
    list(limit = 20) { return stmts.listLiveGames.all(limit); },
};

module.exports = { db, players, matches, gameEvents, liveGames };
