// utils/chatMedia.js
//
// Helpers for permanently removing chat media (images / voice notes):
//  - from Supabase Storage (so the file is really gone, not just hidden)
//  - from this device's file cache (so an unsent photo can't be opened from disk)
//
// `localMediaIndex` remembers url -> local file path for the current session so list rows
// don't have to hit the file system every time they are drawn.
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '../confi/supabase';

export const localMediaIndex = new Map();

const IMAGE_BUCKET = 'message_image';
const VOICE_BUCKET = 'message_voice';

export function extractStoragePath(publicUrl, bucket) {
  if (!publicUrl || typeof publicUrl !== 'string') return null;
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  return publicUrl.substring(idx + marker.length).split('?')[0];
}

export async function removeMediaFromStorage(urls = []) {
  const images = [];
  const voices = [];
  urls.filter(Boolean).forEach((url) => {
    const img = extractStoragePath(url, IMAGE_BUCKET);
    if (img) images.push(img);
    const voice = extractStoragePath(url, VOICE_BUCKET);
    if (voice) voices.push(voice);
  });

  try {
    if (images.length > 0) await supabase.storage.from(IMAGE_BUCKET).remove(images);
  } catch (e) {
    console.warn('removeMediaFromStorage (images) error:', e?.message);
  }
  try {
    if (voices.length > 0) await supabase.storage.from(VOICE_BUCKET).remove(voices);
  } catch (e) {
    console.warn('removeMediaFromStorage (voice) error:', e?.message);
  }
}

export async function removeLocalMedia(urls = []) {
  await Promise.all(
    urls.filter(Boolean).map(async (url) => {
      localMediaIndex.delete(url);
      try {
        const filename = url.split('/').pop().split('?')[0];
        await FileSystem.deleteAsync(`${FileSystem.cacheDirectory}${filename}`, { idempotent: true });
      } catch (e) {
        // already gone / never downloaded
      }
    })
  );
}