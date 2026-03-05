import 'dotenv/config';
import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
} from 'discord.js';

// ===== ENV =====
const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

const locoVoteBotId = process.env.LOCO_VOTE_BOT_ID || '';
const pollChannelIds = (process.env.POLL_CHANNEL_IDS || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

// ===== FORMATIONS =====
const FORMATIONS = {
  '352': ['GK', 'CB1', 'CB2', 'CB3', 'LM', 'CDM1', 'CDM2', 'RM', 'CAM', 'ST1', 'ST2'],
  '4231': ['GK', 'LB', 'CB1', 'CB2', 'RB', 'CDM1', 'CDM2', 'LM', 'CAM', 'RM', 'ST'],
  '433': ['GK', 'LB', 'CB1', 'CB2', 'RB', 'CM1', 'CM2', 'CM3', 'LW', 'ST', 'RW'],
};

// ===== CLIENT =====
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

client.once('ready', () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
});

// ===== HELPERS =====
function extractMentionIds(content) {
  // Extract <@123> and <@!123> mentions
  const ids = new Set();
  const re = /<@!?(\d+)>/g;
  let m;
  while ((m = re.exec(content)) !== null) ids.add(m[1]);
  return Array.from(ids);
}

async function findLatestLocoVoteMessage(channel) {
  // Search newest messages in this channel for the latest one by the Loco Vote Bot
  let lastId = undefined;

  for (let page = 0; page < 6; page++) {
    const batch = await channel.messages.fetch({ limit: 50, before: lastId });
    if (batch.size === 0) break;

    const messages = Array.from(batch.values()).sort(
      (a, b) => b.createdTimestamp - a.createdTimestamp
    );

    const hit = messages.find(msg => {
      if (locoVoteBotId && msg.author?.id !== locoVoteBotId) return false;
      // Must contain mentions, otherwise useless for us
      return /<@!?(\d+)>/.test(msg.content);
    });

    if (hit) return hit;

    lastId = messages[messages.length - 1].id; // oldest id in this batch
  }

  return null;
}

// ===== INTERACTIONS =====
client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  // /ping
  if (interaction.commandName === 'ping') {
    await interaction.reply('🏓 Pong! Loco Starting XI ist online.');
    return;
  }

  // /xi open
  if (interaction.commandName === 'xi' && interaction.options.getSubcommand() === 'open') {
    const formation = interaction.options.getString('formation') ?? '352';

    if (!FORMATIONS[formation]) {
      await interaction.reply({ content: `❌ Unknown formation: ${formation}`, ephemeral: true });
      return;
    }

    if (!pollChannelIds.length) {
      await interaction.reply({ content: '❌ POLL_CHANNEL_IDS is not set in .env', ephemeral: true });
      return;
    }

    const currentChannelId = interaction.channelId;

    if (!pollChannelIds.includes(currentChannelId)) {
      await interaction.reply({
        content: `❌ Bitte nutze /xi open in einem eurer Zusage-Channels.`,
        ephemeral: true,
      });
      return;
    }

    if (!locoVoteBotId) {
      await interaction.reply({
        content: `❌ LOCO_VOTE_BOT_ID ist nicht gesetzt. (User-ID vom Loco Vote Bot fehlt)`,
        ephemeral: true,
      });
      return;
    }

    const channel = interaction.channel;
    await interaction.deferReply({ ephemeral: true });

    const pollMsg = await findLatestLocoVoteMessage(channel);

    if (!pollMsg) {
      await interaction.editReply(
        `⚠️ Ich finde hier noch keine Loco-Vote-Poll-Nachricht mit @Mentions.\n` +
        `Sobald die Umfrage da ist und Zusagen drin stehen, klappt’s.`
      );
      return;
    }

    const mentionIds = extractMentionIds(pollMsg.content);

    if (mentionIds.length === 0) {
      await interaction.editReply(
        `⚠️ Poll gefunden (Message ID: \`${pollMsg.id}\`), aber keine Mentions erkannt.`
      );
      return;
    }

    const playerList = mentionIds.map(id => `<@${id}>`).join('\n');

    await interaction.editReply(
      `✅ **Poll gefunden** (Message ID: \`${pollMsg.id}\`)\n` +
      `📌 Channel: <#${currentChannelId}>\n` +
      `📌 Formation: **${formation}**\n\n` +
      `👥 **Erkannte Spieler (Mentions):**\n${playerList}`
    );
  }
});

// ===== COMMAND REGISTRATION =====
async function registerCommands() {
  if (!token || !clientId || !guildId) {
    console.error('❌ Missing DISCORD_TOKEN / CLIENT_ID / GUILD_ID in .env');
    process.exit(1);
  }

  const commands = [
    new SlashCommandBuilder()
      .setName('ping')
      .setDescription('Check if the bot works.'),

    new SlashCommandBuilder()
      .setName('xi')
      .setDescription('Starting XI tools')
      .addSubcommand(sub =>
        sub
          .setName('open')
          .setDescription('Read latest Loco Vote poll in THIS channel')
          .addStringOption(opt =>
            opt
              .setName('formation')
              .setDescription('Formation')
              .setRequired(false)
              .addChoices(
                { name: '3-5-2', value: '352' },
                { name: '4-2-3-1', value: '4231' },
                { name: '4-3-3', value: '433' }
              )
          )
      ),
  ].map(c => c.toJSON());

  const rest = new REST({ version: '10' }).setToken(token);
  await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
  console.log('✅ Slash commands registered (guild)');
}

await registerCommands();
client.login(token);