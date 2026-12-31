# Talked

A Discord bot that listens for a few phrases in voice chat:

| Say | What happens |
|---|---|
| **"deafen me"** | You move to a quiet channel, where your friends can't hear you and you can't hear them. Only you can send yourself there. |
| **"undeafen me"** | You're back. |
| **"undeafen 2"** (or "deafen 2") | Person 2 is back. Anyone can say it. |

If the bot mishears you, say it again or type `/undeafen`.

The quiet channel is optional and needs a second bot (step 5). Without it, "deafen
me" deafens you where you are, and your friends can still hear you.

It's free to run. The listening happens on the computer running the bot, with no
paid service and no GPU. Nothing is recorded or saved. Friends only need the
normal Discord app, including on iPhone. Let everyone in the call know the bot is
listening.

## Setup

### 1. Create the bot in Discord

1. Open <https://discord.com/developers/applications>, click **New Application** and name it.
2. On the **Bot** page, click **Reset Token** and copy the token. Treat it like a password.
3. On the **OAuth2** page, under **URL Generator**, tick `bot` and `applications.commands`.
   Then tick these permissions: **View Channels**, **Connect**,
   **Deafen Members** and **Move Members**.
4. Open the link it generates and add the bot to your server.

### 2. Install it on your Linux computer

You need Node.js 22.12 or newer (check with `node -v`). If yours is older or
missing, get it from <https://nodejs.org/en/download>.

```bash
git clone https://github.com/CadeWardC/Talked.git
cd Talked
npm install
cp .env.example .env
nano .env        # paste your token after DISCORD_TOKEN=
npm start
```

It should say `Ready`. Press Ctrl+C to stop it.

### 3. Check that it can hear a deafened person

Do this once, before relying on it. Set `DEBUG=1` in `.env`, run `npm start`, and
in Discord:

1. Join a voice channel and type `/join`.
2. Say "deafen me". You should get deafened.
3. Say "undeafen me". You should come back, and the bot should print a
   `Hearing ... (deafened)` line.

If you don't come back, type `/undeafen`.

You can skip the quiet channel until this works.

### 4. Keep it running all day

```bash
./scripts/install-service.sh
```

This runs the bot in the background and starts it when the computer boots. Make
sure the computer doesn't go to sleep. After changing `.env`, run the script again.

### 5. Quiet channel

A bot can only be in one voice channel per server, so a second one listens in the
quiet channel. Both run from this same program.

1. Repeat step 1 to create a second bot, for example "Talked Quiet". It only needs
   the **View Channels** and **Connect** permissions.
2. Paste its token after `QUIET_BOT_TOKEN=` in `.env`, and restart the program.
3. In Discord, create an empty voice channel, for example "Quiet".
4. Type `/quiet` and choose that channel.

If you're alone in there, you aren't deafened. If there are two or more of you, the
bot deafens you all so you don't hear each other. Coming back by voice then relies
on the check in step 3. If that failed, use `/undeafen` or have a friend say your
number.

## Commands

| Command | What it does |
|---|---|
| `/join` | Brings the bot into your voice channel. It remembers the channel after a restart. |
| `/leave` | Brings everyone back and leaves. |
| `/quiet` | Chooses the quiet channel. Without a channel, turns it off. |
| `/number` | Picks your number, 1 to 10. Two people can't have the same one. |
| `/numbers` | Shows who has which number. |
| `/undeafen` | Brings back you, or a friend, without using voice. |

## Good to know

- **Don't mute yourself** if you want to come back by voice. Discord sends no
  audio from muted people, so the bot can't hear them.
- Switching out of the quiet channel by hand also brings you back.
- Stopping the bot brings everyone back.

## Tests

`npm test` checks the rules and plays short computer-generated voice clips
through the phrase model. The clips were made with the Piper `libritts_r` voice
(LibriTTS-R, CC BY 4.0).
