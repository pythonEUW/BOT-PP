const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ping')
        .setDescription('Vérifie que le bot répond et affiche la latence.'),

    async execute(interaction) {
        const sent = await interaction.reply({ content: '🏓 Pong !', fetchReply: true });
        const latency = sent.createdTimestamp - interaction.createdTimestamp;
        const embed = new EmbedBuilder()
            .setTitle('🏓 Pong !')
            .setDescription(`Latence : **${latency} ms**\nAPI Discord : **${Math.round(interaction.client.ws.ping)} ms**`)
            .setColor('#57f287');
        await interaction.editReply({ content: '', embeds: [embed] });
    },
};
