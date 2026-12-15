const {
  default: makeWASocket, useMultiFileAuthState, DisconnectReason,
  fetchLatestBaileysVersion, downloadMediaMessage
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');
const yts = require('yt-search');
const ytdl = require('@distube/ytdl-core');
const { Sticker } = require('wa-sticker-formatter');
const config = require('./config');

const P = config.prefix;
const logger = pino({ level: 'silent' });

function menuText() {
  return `╭━━━〔 🤖 *${config.botName}* 〕━━━╮
┃
┃ ✨ Prefix : *${P}*
┃
┣━━ 🛠️ *MAIN*
┃ ${P}menu  ${P}ping  ${P}alive
┃
┣━━ 🎨 *MEDIA*
┃ ${P}sticker  (photo ekata reply)
┃ ${P}song <nama>
┃
┣━━ 🎮 *GAMES*
┃ ${P}dice  ${P}coin  ${P}slot
┃ ${P}rps <rock/paper/scissors>
┃ ${P}guess <1-10>
┃ ${P}8ball <prashnaya>
┃ ${P}truth  ${P}dare
┃
┣━━ 👥 *GROUP TOOLS*
┃ ${P}tagall  ${P}hidetag <msg>
┃ ${P}kick @user  ${P}promote @user
┃ ${P}demote @user  ${P}link
┃ ${P}mute  ${P}unmute
┃
╰━━━━━━━━━━━━━━━━━━╯
> Made with ❤️ by Baniya`;
}

const truths = ['Oyage ekama rahasa eka monawada?', 'Hithuwakkarayekta kiyanna beri de?', 'Aluth wela adinna giya waradda?'];
const dares = ['Oyage lassanama photo eka status danna!', 'Yaluwekta "I love you" kiyala message ekak ewanna!', 'Minitu 1ka kakulai inna!'];
const balls = ['Ow, hariyatama!', 'Nehe.', 'Thawa podi wela balanna.', 'Hodai wage.', 'Epa, harima amaru.'];
let guessNumber = {};

async function getMedia(sock, m, from) {
  const msg = m.message;
  let target = null;
  if (msg.imageMessage) target = { key: m.key, message: msg };
  else {
    const ctx = msg.extendedTextMessage?.contextInfo;
    if (ctx?.quotedMessage && ctx.quotedMessage.imageMessage) {
      target = {
        key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant },
        message: ctx.quotedMessage
      };
    }
  }
  if (!target) return null;
  return downloadMediaMessage(target, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('session');
  const { version } = await fetchLatestBaileysVersion();
  const sock = makeWASocket({
    version, logger, auth: state, printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '20.0.04']
  });

  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(config.ownerNumber.replace(/\D/g, ''));
        console.log('\n==============================');
        console.log('PAIRING CODE: ' + code);
        console.log('WhatsApp > Linked devices > Link with phone number > me code eka danna');
        console.log('==============================\n');
      } catch (e) { console.log('Pairing code error:', e.message); }
    }, 3000);
  }

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') console.log('✅ ' + config.botName + ' connected!');
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.log('Logged out. "session" folder eka delete karala aye start karanna.');
      } else start();
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    const m = messages[0];
    if (!m?.message) return;
    m.message = m.message.ephemeralMessage?.message || m.message;
    const from = m.key.remoteJid;
    if (from === 'status@broadcast') return;

    const text = m.message.conversation || m.message.extendedTextMessage?.text ||
      m.message.imageMessage?.caption || m.message.videoMessage?.caption || '';
    if (!text.startsWith(P)) return;

    const args = text.slice(P.length).trim().split(/\s+/);
    const cmd = args.shift().toLowerCase();
    const q = args.join(' ');
    const isGroup = from.endsWith('@g.us');
    const sender = m.key.fromMe ? sock.user.id.split(':')[0] + '@s.whatsapp.net'
      : (isGroup ? m.key.participant : from);
    const reply = (t) => sock.sendMessage(from, { text: t }, { quoted: m });

    try {
      let meta = null, isAdmin = false, botAdmin = false;
      if (isGroup) {
        meta = await sock.groupMetadata(from);
        const botId = sock.user.id.split(':')[0];
        const admins = meta.participants.filter(p => p.admin);
        isAdmin = m.key.fromMe || admins.some(p => p.id.split(':')[0].split('@')[0] === sender.split('@')[0]);
        botAdmin = admins.some(p => p.id.split(':')[0].split('@')[0] === botId);
      }
      const needGroup = () => { if (!isGroup) { reply('Meka group ekaka withrai.'); return true; } };
      const needAdmin = () => {
        if (needGroup()) return true;
        if (!isAdmin) { reply('Meka admin lata withrai.'); return true; }
        if (!botAdmin) { reply('Mata admin dennna, ita passe meka karanna puluwan.'); return true; }
      };
      const mentioned = () => {
        const ctx = m.message.extendedTextMessage?.contextInfo;
        return ctx?.mentionedJid?.length ? ctx.mentionedJid : (ctx?.participant ? [ctx.participant] : []);
      };

      switch (cmd) {
        case 'menu': case 'help': {
          if (fs.existsSync('./menu.jpg')) {
            await sock.sendMessage(from, { image: fs.readFileSync('./menu.jpg'), caption: menuText() }, { quoted: m });
          } else await reply(menuText());
          break;
        }
        case 'ping': await reply('🏓 Pong!'); break;
        case 'alive': await reply(`✅ ${config.botName} online! ${P}menu kiyala type karanna.`); break;

        case 'sticker': case 's': {
          const buf = await getMedia(sock, m, from);
          if (!buf) return reply(`Photo ekak ${P}sticker caption ekkath ewanna, nattam photo ekakata reply karala ${P}sticker kiyanna.`);
          const st = new Sticker(buf, { pack: config.stickerPack, author: config.stickerAuthor, type: 'full', quality: 60 });
          await sock.sendMessage(from, { sticker: await st.toBuffer() }, { quoted: m });
          break;
        }

        case 'song': case 'play': {
          if (!q) return reply(`Udaharana: ${P}song shape of you`);
          await reply('🔎 Hoyanawa...');
          const r = (await yts(q)).videos[0];
          if (!r) return reply('Hambune na 😢');
          if (r.seconds > 600) return reply('Meka lamai (minitu 10 ta wada). Wena ekak try karanna.');
          await reply(`🎵 *${r.title}*\n⏱️ ${r.timestamp}\nDownload wenawa...`);
          const chunks = [];
          const stream = ytdl(r.url, { quality: '140' });
          for await (const c of stream) chunks.push(c);
          await sock.sendMessage(from, {
            audio: Buffer.concat(chunks), mimetype: 'audio/mp4', fileName: r.title + '.m4a'
          }, { quoted: m });
          break;
        }

        case 'dice': await reply('🎲 Oyata awe: *' + (1 + Math.floor(Math.random() * 6)) + '*'); break;
        case 'coin': await reply(Math.random() < 0.5 ? '🪙 *Heads*' : '🪙 *Tails*'); break;
        case 'slot': {
          const s = ['🍒', '🍋', '🍉', '⭐', '💎'];
          const r = [0, 0, 0].map(() => s[Math.floor(Math.random() * s.length)]);
          await reply(`🎰 ${r.join(' | ')}\n` + (r[0] === r[1] && r[1] === r[2] ? '🎉 JACKPOT!' : 'Thawa try karanna!'));
          break;
        }
        case 'rps': {
          const o = ['rock', 'paper', 'scissors'];
          const u = args[0]?.toLowerCase();
          if (!o.includes(u)) return reply(`${P}rps rock / paper / scissors`);
          const b = o[Math.floor(Math.random() * 3)];
          const res = u === b ? 'Samanai 🤝' : ((u === 'rock' && b === 'scissors') || (u === 'paper' && b === 'rock') || (u === 'scissors' && b === 'paper')) ? 'Oya jayagaththa! 🎉' : 'Mama jayagaththa 😎';
          await reply(`Oya: ${u}\nBot: ${b}\n${res}`);
          break;
        }
        case 'guess': {
          const n = parseInt(args[0]);
          if (!(n >= 1 && n <= 10)) return reply(`${P}guess 1 idan 10 dakwa number ekak`);
          const secret = 1 + Math.floor(Math.random() * 10);
          await reply(n === secret ? `🎉 Hariyata! Number eka ${secret}` : `❌ Waradi. Number eka ${secret}`);
          break;
        }
        case '8ball': await reply('🎱 ' + balls[Math.floor(Math.random() * balls.length)]); break;
        case 'truth': await reply('🧐 *Truth:* ' + truths[Math.floor(Math.random() * truths.length)]); break;
        case 'dare': await reply('😈 *Dare:* ' + dares[Math.floor(Math.random() * dares.length)]); break;

        case 'tagall': {
          if (needGroup()) return;
          if (!isAdmin) return reply('Admin la ta withrai.');
          const ids = meta.participants.map(p => p.id);
          await sock.sendMessage(from, { text: '📢 *' + (q || 'Okkoma enna!') + '*\n\n' + ids.map(i => '@' + i.split('@')[0]).join('\n'), mentions: ids });
          break;
        }
        case 'hidetag': {
          if (needGroup()) return;
          if (!isAdmin) return reply('Admin la ta withrai.');
          await sock.sendMessage(from, { text: q || '👀', mentions: meta.participants.map(p => p.id) });
          break;
        }
        case 'kick': case 'promote': case 'demote': {
          if (needAdmin()) return;
          const users = mentioned();
          if (!users.length) return reply(`Kenek tag karanna (@) nattam message ekakata reply karanna.`);
          const action = cmd === 'kick' ? 'remove' : cmd;
          await sock.groupParticipantsUpdate(from, users, action);
          await reply('✅ Hari!');
          break;
        }
        case 'link': {
          if (needAdmin()) return;
          await reply('https://chat.whatsapp.com/' + await sock.groupInviteCode(from));
          break;
        }
        case 'mute': case 'unmute': {
          if (needAdmin()) return;
          await sock.groupSettingUpdate(from, cmd === 'mute' ? 'announcement' : 'not_announcement');
          await reply(cmd === 'mute' ? '🔇 Group eka mute kala (admin la withrai kathakaranna puluwan).' : '🔊 Group eka unmute kala.');
          break;
        }
        default: break;
      }
    } catch (e) {
      console.log('Error:', e.message);
      reply('😢 Podi error ekak awa. Aye try karanna.').catch(() => {});
    }
  });
}

start();
