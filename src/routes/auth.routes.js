import { access, unlink, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { fileTypeFromBuffer } from 'file-type'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import { Router } from 'express'
import { env } from '../config/env.js'
import { pool } from '../db.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import { authenticate } from '../middleware/authenticate.js'
import {
  createProfilePhotoFilename,
  ensureProfilePhotoDirectory,
  profilePhotoPath,
} from '../services/profilePhotoStorage.js'

const router = Router()
const allowedPhotoTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!allowedPhotoTypes.has(file.mimetype)) {
      const error = new Error('Envie uma foto JPEG, PNG ou WebP.')
      error.statusCode = 400
      return callback(error)
    }
    return callback(null, true)
  },
})

function handlePhotoUpload(req, res, next) {
  photoUpload.single('photo')(req, res, (error) => {
    if (!error) return next()
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'A foto deve ter no máximo 5 MB.' })
    }
    if (error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Envie a foto no campo photo.' })
    }
    return next(error)
  })
}

async function removeProfilePhotoFile(path, context) {
  try {
    await unlink(path)
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(context, error)
  }
}

function issueToken(user) {
  return jwt.sign({ role: user.role }, env.jwtSecret, {
    subject: user.id,
    expiresIn: '8h',
  })
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    ...(user.role === 'student'
      ? { age: user.age, weight: user.weight, height: user.height }
      : {}),
    ...(user.role === 'teacher' ? { inviteCode: user.invite_code } : {}),
    hasProfilePhoto: Boolean(user.profile_photo_path),
  }
}

router.post('/register', asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {}
  const { name, email, password, role } = body
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
    return res.status(400).json({ error: 'Informe um nome válido.' })
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ error: 'Informe um e-mail válido.' })
  }
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'A senha deve ter pelo menos 8 caracteres.' })
  }
  if (!['teacher', 'student'].includes(role)) {
    return res.status(400).json({ error: 'Escolha aluno ou professor.' })
  }

  let age = null
  let weight = null
  let height = null
  if (role === 'student') {
    age = body.age
    weight = body.weight
    height = body.height
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      return res.status(400).json({ error: 'Informe uma idade válida entre 1 e 120 anos.' })
    }
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 20 || weight > 500) {
      return res.status(400).json({ error: 'Informe um peso válido entre 20 e 500 kg.' })
    }
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 50 || height > 250) {
      return res.status(400).json({ error: 'Informe uma altura válida entre 50 e 250 cm.' })
    }
  }

  const inviteCode = role === 'teacher' ? randomBytes(8).toString('hex').toUpperCase() : null
  const passwordHash = await bcrypt.hash(password, 12)
  const result = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, invite_code, age, weight, height)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, name, email, role, invite_code, age, weight, height, profile_photo_path`,
    [name.trim(), email.trim().toLowerCase(), passwordHash, role, inviteCode, age, weight, height],
  )
  const user = result.rows[0]
  return res.status(201).json({ user: publicUser(user), token: issueToken(user) })
}))

router.post('/login', asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {}
  const { email, password } = body
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Informe e-mail e senha.' })
  }

  const result = await pool.query(
    `SELECT id, name, email, password_hash, role, invite_code, age, weight, height,
            profile_photo_path
     FROM users WHERE email = $1`,
    [email.trim().toLowerCase()],
  )
  const user = result.rows[0]
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'E-mail ou senha incorretos.' })
  }

  return res.json({ user: publicUser(user), token: issueToken(user) })
}))

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT id, name, email, role, invite_code, age, weight, height, profile_photo_path
     FROM users WHERE id = $1`,
    [req.user.id],
  )
  if (!result.rowCount) return res.status(401).json({ error: 'Conta não encontrada.' })
  return res.json({ user: publicUser(result.rows[0]) })
}))

router.put('/profile', authenticate, asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {}
  const { name, email } = body
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
    return res.status(400).json({ error: 'Informe um nome válido.' })
  }
  if (
    typeof email !== 'string'
    || email.trim().length > 255
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    return res.status(400).json({ error: 'Informe um e-mail válido.' })
  }

  let age = null
  let weight = null
  let height = null
  if (req.user.role === 'student') {
    age = body.age
    weight = body.weight
    height = body.height
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      return res.status(400).json({ error: 'Informe uma idade válida entre 1 e 120 anos.' })
    }
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 20 || weight > 500) {
      return res.status(400).json({ error: 'Informe um peso válido entre 20 e 500 kg.' })
    }
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 50 || height > 250) {
      return res.status(400).json({ error: 'Informe uma altura válida entre 50 e 250 cm.' })
    }
  }

  let passwordHash = null
  if (body.newPassword !== undefined && typeof body.newPassword !== 'string') {
    return res.status(400).json({ error: 'A nova senha deve ter pelo menos 8 caracteres.' })
  }
  if (body.currentPassword !== undefined && typeof body.currentPassword !== 'string') {
    return res.status(400).json({ error: 'Informe a senha atual para alterá-la.' })
  }
  const hasNewPassword = typeof body.newPassword === 'string' && body.newPassword.length > 0
  if (hasNewPassword) {
    if (typeof body.currentPassword !== 'string' || !body.currentPassword) {
      return res.status(400).json({ error: 'Informe a senha atual para alterá-la.' })
    }
    if (body.newPassword.length < 8) {
      return res.status(400).json({ error: 'A nova senha deve ter pelo menos 8 caracteres.' })
    }
    const currentResult = await pool.query(
      'SELECT password_hash FROM users WHERE id = $1',
      [req.user.id],
    )
    if (!currentResult.rowCount || !(await bcrypt.compare(body.currentPassword, currentResult.rows[0].password_hash))) {
      return res.status(400).json({ error: 'A senha atual está incorreta.' })
    }
    passwordHash = await bcrypt.hash(body.newPassword, 12)
  } else if (body.currentPassword) {
    return res.status(400).json({ error: 'Informe a nova senha para concluir a alteração.' })
  }

  const result = await pool.query(
    `UPDATE users
     SET name = $1, email = $2, age = $3, weight = $4, height = $5,
         password_hash = COALESCE($6, password_hash)
     WHERE id = $7
     RETURNING id, name, email, role, invite_code, age, weight, height, profile_photo_path`,
    [
      name.trim(),
      email.trim().toLowerCase(),
      age,
      weight,
      height,
      passwordHash,
      req.user.id,
    ],
  )
  if (!result.rowCount) return res.status(404).json({ error: 'Conta não encontrada.' })
  return res.json({ user: publicUser(result.rows[0]) })
}))

router.get('/profile/photo', authenticate, asyncHandler(async (req, res, next) => {
  const result = await pool.query(
    'SELECT profile_photo_path FROM users WHERE id = $1',
    [req.user.id],
  )
  const filename = result.rows[0]?.profile_photo_path
  if (!filename) return res.status(404).json({ error: 'Foto de perfil não encontrada.' })

  const path = profilePhotoPath(filename)
  try {
    await access(path)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return res.status(404).json({ error: 'Foto de perfil não encontrada.' })
    }
    throw error
  }

  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  return res.sendFile(path, (error) => {
    if (error) next(error)
  })
}))

router.put(
  '/profile/photo',
  authenticate,
  handlePhotoUpload,
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Selecione uma foto de perfil.' })

    const detectedType = await fileTypeFromBuffer(req.file.buffer)
    const extension = detectedType && allowedPhotoTypes.get(detectedType.mime)
    if (!extension) {
      return res.status(400).json({ error: 'O arquivo não é uma foto JPEG, PNG ou WebP válida.' })
    }

    await ensureProfilePhotoDirectory()
    const filename = createProfilePhotoFilename(extension)
    const newPath = profilePhotoPath(filename)
    await writeFile(newPath, req.file.buffer, { flag: 'wx' })

    let client
    try {
      client = await pool.connect()
    } catch (error) {
      await removeProfilePhotoFile(newPath, 'Não foi possível remover foto após falha ao conectar ao banco:')
      throw error
    }
    let previousFilename
    let userExists = false
    try {
      await client.query('BEGIN')
      const userResult = await client.query(
        'SELECT profile_photo_path FROM users WHERE id = $1 FOR UPDATE',
        [req.user.id],
      )
      if (!userResult.rowCount) {
        await client.query('ROLLBACK')
      } else {
        userExists = true
        previousFilename = userResult.rows[0].profile_photo_path
        await client.query(
          'UPDATE users SET profile_photo_path = $1 WHERE id = $2',
          [filename, req.user.id],
        )
        await client.query('COMMIT')
      }
    } catch (error) {
      await client.query('ROLLBACK')
      await removeProfilePhotoFile(newPath, 'Não foi possível remover foto após falha ao salvar:')
      throw error
    } finally {
      client.release()
    }

    if (!userExists) {
      await removeProfilePhotoFile(newPath, 'Não foi possível remover foto de perfil sem conta associada:')
      return res.status(404).json({ error: 'Conta não encontrada.' })
    }

    if (previousFilename) {
      await removeProfilePhotoFile(
        profilePhotoPath(previousFilename),
        'Não foi possível remover a foto de perfil substituída:',
      )
    }
    return res.json({ hasProfilePhoto: true })
  }),
)

export default router
