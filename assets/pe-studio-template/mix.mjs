// Voice (if voice/voice.mp3 exists) + SFX bus ducked under the voice -> out/mix.wav at -15 LUFS, TP -1.5 dB
import fs from 'fs'; import { execFileSync } from 'child_process';
const dur = JSON.parse(fs.readFileSync('timing.json', 'utf8')).duration;
const hasVoice = fs.existsSync('voice/voice.mp3');
const args = ['-y', '-loglevel', 'error', '-i', 'sfx/sfx_bus.wav'];
let fc;
if (hasVoice) {
  args.push('-i', 'voice/voice.mp3');
  fc = `[0:a]aformat=sample_rates=48000:channel_layouts=stereo[sf];[1:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[v][vk];` +
       `[sf][vk]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=300:makeup=1[sd];[sd]volume=-4dB[sd2];[v][sd2]amix=inputs=2:normalize=0:duration=longest,apad=whole_dur=${dur}[m]`;
} else fc = `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=6dB,apad=whole_dur=${dur}[m]`;
fc += `;[m]atrim=0:${dur},loudnorm=I=-13.9:TP=-2.5:LRA=7[o]`;
args.push('-filter_complex', fc, '-map', '[o]', '-ar', '48000', 'out/mix.wav');
execFileSync('ffmpeg', args, { stdio: 'inherit' });
console.log(hasVoice ? 'mixed with voice' : 'mixed WITHOUT voice (voice/voice.mp3 missing)');
