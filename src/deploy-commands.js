const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
const config = require('./config');

/**
 * Enregistre les commandes slash sur le serveur privé (GUILD_ID).
 * Usage : npm run deploy   (à relancer à chaque ajout/modification de commande)
 */

const commands = [];
const commandsPath = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))) {
    const command = require(path.join(commandsPath, file));
    if (command?.data) commands.push(command.data.toJSON());
}

const rest = new REST().setToken(config.DISCORD_BOT_TOKEN);

(async () => {
    try {
        console.log(`⏳ Enregistrement de ${commands.length} commandes slash sur le serveur ${config.GUILD_ID}...`);
        const data = await rest.put(
            Routes.applicationGuildCommands(config.CLIENT_ID, config.GUILD_ID),
            { body: commands }
        );
        console.log(`✅ ${data.length} commandes enregistrées : ${data.map(c => `/${c.name}`).join(', ')}`);
    } catch (err) {
        console.error('❌ Échec du déploiement des commandes :', err);
        process.exitCode = 1;
    }
})();
