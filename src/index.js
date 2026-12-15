const { Client, Collection, GatewayIntentBits, Events } = require('discord.js');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const monitor = require('./services/gameMonitor');
const { buildGameEndEmbed } = require('./utils/embeds');

require('./db/database'); // initialise la BDD au démarrage

/**
 * Bot discord.js v14 — commandes slash (refactor de l'ancien handler préfixe "!" de BOT-PP).
 * Chaque fichier de src/commands/ exporte { data: SlashCommandBuilder, execute(interaction) }.
 */

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildVoiceStates,
    ],
});

client.commands = new Collection();

const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'));

for (const file of commandFiles) {
    const command = require(path.join(commandsPath, file));
    if (command?.data?.name && command?.execute) {
        client.commands.set(command.data.name, command);
    } else {
        console.warn(`⚠️  Commande ignorée (data/execute manquants) : ${file}`);
    }
}

client.once(Events.ClientReady, () => {
    console.log(`✅ Bot connecté en tant que ${client.user.tag}`);
    console.log(`📦 ${client.commands.size} commandes chargées : ${[...client.commands.keys()].join(', ')}`);

    // Surveillance auto des games (fin de custom -> résumé + elo + stats)
    monitor.start();
});

// À chaque fin de game détectée localement, poste le résumé dans le salon configuré
monitor.on('gameEnd', async (payload) => {
    if (!config.LIVE_RESULT_CHANNEL_ID) return;
    try {
        const channel = await client.channels.fetch(config.LIVE_RESULT_CHANNEL_ID);
        if (channel?.isTextBased?.()) {
            await channel.send({ embeds: [buildGameEndEmbed(payload, client.guilds.cache.get(config.GUILD_ID))] });
        }
    } catch (err) {
        console.error('❌ Envoi du résumé de game :', err.message);
    }
});

client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    const command = client.commands.get(interaction.commandName);
    if (!command) {
        return interaction.reply({ content: '❌ Commande inconnue.', ephemeral: true });
    }

    try {
        await command.execute(interaction);
    } catch (err) {
        console.error(`❌ Erreur sur /${interaction.commandName} :`, err);
        const payload = { content: '❌ Une erreur est survenue pendant la commande.', ephemeral: true };
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
        else await interaction.reply(payload);
    }
});

client.login(config.DISCORD_BOT_TOKEN);
