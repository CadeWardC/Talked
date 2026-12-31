import { ChannelType, MessageFlags, SlashCommandBuilder } from 'discord.js';

export const MAX_NUMBER = 10;

export const commands = [
  new SlashCommandBuilder().setName('join').setDescription('Bring the bot into your voice channel'),
  new SlashCommandBuilder().setName('leave').setDescription('Bring everyone back and leave the voice channel'),
  new SlashCommandBuilder()
    .setName('quiet')
    .setDescription('Choose the channel people are moved to when they say "deafen me"')
    .addChannelOption((option) =>
      option
        .setName('channel')
        .setDescription('An empty voice channel. Leave out to turn the quiet channel off')
        .addChannelTypes(ChannelType.GuildVoice),
    ),
  new SlashCommandBuilder()
    .setName('number')
    .setDescription('Pick your number, so friends can say "undeafen 2" to bring you back')
    .addIntegerOption((option) =>
      option.setName('choose').setDescription(`1 to ${MAX_NUMBER}`).setMinValue(1).setMaxValue(MAX_NUMBER).setRequired(true),
    ),
  new SlashCommandBuilder().setName('numbers').setDescription('See who has which number'),
  new SlashCommandBuilder()
    .setName('undeafen')
    .setDescription('Undeafen yourself or a friend without using your voice')
    .addUserOption((option) => option.setName('person').setDescription('Leave empty for yourself')),
].map((command) => command.toJSON());

const HELP =
  'I\'m listening. Say **"deafen me"** to stop hearing the call and **"undeafen me"** to come back. ' +
  'Pick a number with `/number`, then friends can say **"undeafen 2"** to bring you back. ' +
  'I listen for these phrases only. Nothing is recorded or saved.';

const quiet = (content) => ({
  content,
  flags: MessageFlags.Ephemeral,
  allowedMentions: { parse: [] },
});

/** True only when Discord confirms the person has left the server. */
async function hasLeft(guild, userId) {
  try {
    await guild.members.fetch(userId);
    return false;
  } catch (error) {
    return error.code === 10007 || error.code === 10013;
  }
}

export async function handleCommand(interaction, { store, callFor, openRooms, closeRooms, setQuietChannel }) {
  const { guild, user } = interaction;

  switch (interaction.commandName) {
    case 'join': {
      const member = await guild.members.fetch(user.id);
      const { channel } = member.voice;
      if (!channel) return interaction.reply(quiet('Join a voice channel first, then use `/join`.'));
      await interaction.deferReply();
      if (channel.id === store.guild(guild.id).quietChannelId) {
        return interaction.editReply('That\'s the quiet channel. Join your normal voice channel, then use `/join`.');
      }
      const warning = await openRooms(guild, channel);
      return interaction.editReply(warning ? `${HELP}\n\n⚠️ ${warning}` : HELP);
    }

    case 'leave':
      await interaction.deferReply();
      await closeRooms(guild);
      return interaction.editReply('Everyone is back, and I\'ve left the call.');

    case 'quiet': {
      const channel = interaction.options.getChannel('channel');
      if (channel && channel.id === store.guild(guild.id).channelId) {
        return interaction.reply(quiet('That\'s the channel I\'m listening in. Pick a different one.'));
      }
      await interaction.deferReply();
      await setQuietChannel(guild, channel?.id ?? null);
      return interaction.editReply(
        channel
          ? `Saying **"deafen me"** now moves you to <#${channel.id}>. Say **"undeafen me"** there to come back.`
          : 'Quiet channel turned off. **"Deafen me"** now deafens you where you are.',
      );
    }

    case 'number': {
      const number = interaction.options.getInteger('choose', true);
      let holder = store.claim(guild.id, user.id, number);
      if (holder && (await hasLeft(guild, holder))) {
        store.release(guild.id, number);
        holder = store.claim(guild.id, user.id, number);
      }
      if (holder) return interaction.reply(quiet(`${number} is already taken by <@${holder}>. Pick another one.`));
      return interaction.reply({
        content: `<@${user.id}> is now number **${number}**.`,
        allowedMentions: { parse: [] },
      });
    }

    case 'numbers': {
      const rows = Object.entries(store.guild(guild.id).numbers).map(([n, id]) => `**${n}** <@${id}>`);
      return interaction.reply(quiet(rows.join('\n') || 'Nobody has a number yet. Pick one with `/number`.'));
    }

    case 'undeafen': {
      const person = interaction.options.getUser('person') ?? user;
      if (!store.isAway(guild.id, person.id)) {
        return interaction.reply(quiet(`I haven't deafened <@${person.id}>.`));
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const done = await callFor(guild).bringBack(person.id);
      return interaction.editReply(
        done ? `<@${person.id}> is back.` : `<@${person.id}> will be undeafened when they next join voice.`,
      );
    }
  }
}
