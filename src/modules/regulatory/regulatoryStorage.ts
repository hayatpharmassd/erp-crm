import { supabase } from '@/lib/supabase'

const BUCKET = 'regulatory-vault'

export async function uploadRegulatoryDocument(
  path: string,
  file: File,
): Promise<{ storagePath: string }> {
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    upsert: true,
    contentType: file.type || 'application/octet-stream',
  })
  if (error) throw error
  return { storagePath: path }
}

// regulatory-vault is private — signed URLs required (1-hour expiry)
export async function regulatoryDocumentSignedUrl(
  storagePath: string,
  expiresIn = 3600,
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, expiresIn)
  if (error) throw error
  return data.signedUrl
}
