module.exports = {
  version: '054_message_audio_transcription',
  description: 'Persist WhatsApp audio transcriptions on tenant-scoped messages',
  up: async (client) => {
    await client.query(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS transcription TEXT`);
  },
  down: async (client) => {
    await client.query(`ALTER TABLE messages DROP COLUMN IF EXISTS transcription`);
  },
};
