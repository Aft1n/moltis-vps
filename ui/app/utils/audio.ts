const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|webm|wav|flac)$/i

/** Recordings and audio files are never stored in a chat; only their transcription is sent. */
export function isAudioFile(file: { name?: string; type?: string }): boolean {
  return (file.type || '').toLowerCase().startsWith('audio/') || AUDIO_EXT.test(file.name || '')
}
