const tencentcloud = require('tencentcloud-sdk-nodejs-asr');
const AsrClient = tencentcloud.asr.v20190614.Client;

const ALLOWED_FORMATS = ['wav', 'pcm', 'amr', 'silk', 'mp3'];

// 腾讯云「一句话识别」（≤60s 语音），密钥从云函数环境变量读取
exports.main = async (event) => {
  const format = ALLOWED_FORMATS.indexOf(event.format) > -1 ? event.format : 'pcm';

  const client = new AsrClient({
    credential: {
      secretId: process.env.TENCENT_SECRET_ID,
      secretKey: process.env.TENCENT_SECRET_KEY
    },
    region: 'ap-guangzhou'
  });

  const audio = Buffer.from(event.voiceBase64, 'base64');
  const res = await client.SentenceRecognition({
    ProjectId: 0,
    SubServiceType: 2,       // 一句话识别
    EngSerViceType: '16k_zh', // 中文普通话 16k
    VoiceFormat: format,
    SourceType: 1,           // 直接上传语音数据
    UsrAudioKey: 'supplier-intake',
    Data: event.voiceBase64,
    DataLen: audio.length
  });

  return { text: res.Result || '' };
};
