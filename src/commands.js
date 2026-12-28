import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { undeafen } from './room.js';

export const MAX_NUMBER = 10;

export const commands = [
  new SlashCommandBuilder().setName('join').setDescription('Bring the bot into your voice channel'),
  new SlashCommandBuilder().setName('leave').setDescription('Undeafen everyone and leave the voice channel'),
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

export async function handleCommand(interaction, { store, openRoom, closeRoom }) {
  const { guild, user } = interaction;

  switch (interaction.commandName) {
    case 'join': {
      const member = await guild.members.fetch(user.id);
      const { channel } = member.voice;
      if (!channel) return interaction.reply(quiet('Join a voice channel first, then use `/join`.'));
      await interaction.deferReply();
      await openRoom(guild, channel);
      return interaction.editReply(HELP);
    }

    case 'leave':
      await interaction.deferReply();
      await closeRoom(guild);
      return interaction.editReply('Everyone is undeafened, and I\'ve left the channel.');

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
      if (!store.isDeafened(guild.id, person.id)) {
        return interaction.reply(quiet(`I haven't deafened <@${person.id}>.`));
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const done = await undeafen(guild, store, person.id);
      return interaction.editReply(
        done ? `<@${person.id}> is back.` : `<@${person.id}> will be undeafened when they next join voice.`,
      );
    }
  }
}
