import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const storageDirectory = await mkdtemp(join(tmpdir(), 'treino-media-test-'))
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-with-at-least-32-characters'
process.env.STORAGE_DRIVER = 'local'
process.env.STORAGE_DIR = storageDirectory

const profilePhotos = await import('../src/services/profilePhotoStorage.js')
const videos = await import('../src/services/videoStorage.js')

test('stores, delivers, and removes local profile photos and videos', async (t) => {
  t.after(() => rm(storageDirectory, { recursive: true, force: true }))

  const photoBytes = Buffer.from('profile photo')
  const photoFilename = profilePhotos.createProfilePhotoFilename('jpg')
  await profilePhotos.saveProfilePhoto(photoFilename, photoBytes, 'image/jpeg')
  const photoDelivery = await profilePhotos.getProfilePhotoDelivery(photoFilename)
  assert.deepEqual(await readFile(photoDelivery.path), photoBytes)
  await profilePhotos.deleteProfilePhoto(photoFilename)

  await videos.ensureVideoDirectories()
  const videoBytes = Buffer.from('video')
  const temporaryPath = join(videos.temporaryVideoDirectory, 'test.upload')
  const videoFilename = videos.createVideoFilename('mp4')
  await writeFile(temporaryPath, videoBytes)
  await videos.saveVideoFile(temporaryPath, videoFilename, 'video/mp4')
  const videoDelivery = await videos.getVideoDelivery(videoFilename)
  assert.deepEqual(await readFile(videoDelivery.path), videoBytes)
  await videos.deleteVideoFile(videoFilename)

  await assert.rejects(() => videos.getVideoDelivery('../outside.mp4'), /inválido/)
  await assert.rejects(
    () => profilePhotos.getProfilePhotoDelivery('../outside.jpg'),
    /inválido/,
  )
})
