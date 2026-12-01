import { mkdir, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const backendDirectory = fileURLToPath(new URL('../../', import.meta.url))
export const videoDirectory = join(backendDirectory, 'storage', 'videos')
export const temporaryVideoDirectory = join(backendDirectory, 'storage', 'tmp')

export async function ensureVideoDirectories() {
  await Promise.all([
    mkdir(videoDirectory, { recursive: true }),
    mkdir(temporaryVideoDirectory, { recursive: true }),
  ])
}

export function createVideoFilename(extension) {
  return `${randomUUID()}.${extension}`
}

export function videoPath(filename) {
  if (!filename || basename(filename) !== filename) {
    throw new Error('Nome de arquivo de vídeo inválido no banco de dados.')
  }
  return join(videoDirectory, filename)
}

export async function removeTemporaryVideo(path) {
  try {
    await unlink(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
