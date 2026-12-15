/**
 * Constantes partagées : lanes, tiers classés, équipes.
 */

const LANES = ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUPPORT'];

const LANE_LABELS = {
    TOP: 'Top',
    JUNGLE: 'Jungle',
    MID: 'Mid',
    ADC: 'ADC',
    SUPPORT: 'Support',
};

// Tiers classés LoL, du plus bas au plus haut (ordre = "classe" pour le filtrage)
const TIERS = [
    'IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM',
    'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER',
];

const TIERS_FR = {
    IRON: 'Fer', BRONZE: 'Bronze', SILVER: 'Argent', GOLD: 'Or', PLATINUM: 'Platine',
    EMERALD: 'Émeraude', DIAMOND: 'Diamant', MASTER: 'Master', GRANDMASTER: 'Grand Maître',
    CHALLENGER: 'Challenger',
};

// Divisions IV -> I (I = la plus haute)
const DIVISIONS = ['IV', 'III', 'II', 'I'];

const QUEUE_SOLO = 'RANKED_SOLO_5x5';

module.exports = { LANES, LANE_LABELS, TIERS, TIERS_FR, DIVISIONS, QUEUE_SOLO };
