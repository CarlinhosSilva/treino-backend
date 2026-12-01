import { access, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { fileTypeFromFile } from 'file-type'
import multer from 'multer'
import { pool } from '../db.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import { authenticate, requireRole } from '../middleware/authenticate.js'
import { emitDashboardUpdated } from '../services/realtimeServer.js'
import {
  createVideoFilename,
  deleteVideoFile,
  getVideoDelivery,
  removeTemporaryVideo,
  saveVideoFile,
  temporaryVideoDirectory,
} from '../services/videoStorage.js'

const router = Router()
const allowedMimeTypes = new Set(['video/mp4', 'video/webm', 'video/quicktime'])
const allowedExtensions = new Set(['mp4', 'webm', 'mov'])

const upload = multer({
  storage: multer.diskStorage({
    destination: temporaryVideoDirectory,
    filename: (req, file, callback) => callback(null, `${randomUUID()}.upload`),
  }),
  limits: { fileSize: 100 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      const error = new Error('Use um vídeo MP4, WebM ou MOV.')
      error.statusCode = 400
      return callback(error)
    }
    return callback(null, true)
  },
})

router.get('/', authenticate, requireRole('teacher'), asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT id, name, instructions, video_path IS NOT NULL AS "hasVideo"
     FROM exercise_library
     WHERE teacher_id = $1
     ORDER BY created_at DESC`,
    [req.user.id],
  )
  return res.json({ exercises: result.rows })
}))

router.post('/', authenticate, requireRole('teacher'), asyncHandler(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions.trim() : ''
  const validationError = validateLibraryExercise(req.body)
  if (validationError) return res.status(400).json({ error: validationError })

  const result = await pool.query(
    `INSERT INTO exercise_library (teacher_id, name, instructions)
     VALUES ($1, $2, $3)
     RETURNING id, name, instructions, FALSE AS "hasVideo"`,
    [req.user.id, name, instructions],
  )
  emitDashboardUpdated(req.user.id)
  return res.status(201).json({ exercise: result.rows[0] })
}))

router.delete('/:exerciseId', authenticate, requireRole('teacher'), asyncHandler(async (req, res) => {
  const client = await pool.connect()
  let videoPathToDelete
  try {
    await client.query('BEGIN')
    const exerciseResult = await client.query(
      `SELECT id, video_path AS "videoPath"
       FROM exercise_library
       WHERE id = $1 AND teacher_id = $2
       FOR UPDATE`,
      [req.params.exerciseId, req.user.id],
    )
    if (!exerciseResult.rowCount) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Exercício não encontrado.' })
    }

    const usageResult = await client.query(
      'SELECT 1 FROM exercises WHERE library_exercise_id = $1 LIMIT 1',
      [req.params.exerciseId],
    )
    if (usageResult.rowCount) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Não é possível excluir um exercício usado em um plano.' })
    }

    videoPathToDelete = exerciseResult.rows[0].videoPath
    await client.query(
      'DELETE FROM exercise_library WHERE id = $1 AND teacher_id = $2',
      [req.params.exerciseId, req.user.id],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  if (videoPathToDelete) {
    try {
      await deleteVideoFile(videoPathToDelete)
    } catch (error) {
      console.error('Não foi possível remover vídeo após excluir exercício:', error)
    }
  }
  emitDashboardUpdated(req.user.id)
  return res.json({ deleted: true })
}))

router.post(
  '/library/:exerciseId/video',
  authenticate,
  requireRole('teacher'),
  asyncHandler(async (req, res, next) => {
    const result = await pool.query(
      `SELECT id, video_path AS "videoPath"
       FROM exercise_library
       WHERE id = $1 AND teacher_id = $2`,
      [req.params.exerciseId, req.user.id],
    )
    if (!result.rowCount) return res.status(404).json({ error: 'Exercício não encontrado.' })
    req.exercise = result.rows[0]
    return next()
  }),
  upload.single('video'),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Selecione um vídeo para enviar.' })

    let temporaryPath = req.file.path
    let savedPath
    try {
      const detectedType = await fileTypeFromFile(temporaryPath)
      if (
        !detectedType ||
        !allowedMimeTypes.has(detectedType.mime) ||
        !allowedExtensions.has(detectedType.ext)
      ) {
        return res.status(400).json({ error: 'O arquivo não é um vídeo MP4, WebM ou MOV válido.' })
      }

      const filename = createVideoFilename(detectedType.ext)
      await saveVideoFile(temporaryPath, filename, detectedType.mime)
      savedPath = filename
      temporaryPath = null

      try {
        const updated = await pool.query(
          `UPDATE exercise_library
           SET video_path = $1, video_mime = $2
           WHERE id = $3 AND teacher_id = $4
           RETURNING id`,
          [filename, detectedType.mime, req.exercise.id, req.user.id],
        )
        if (!updated.rowCount) {
          const error = new Error('Exercício não encontrado.')
          error.statusCode = 404
          throw error
        }
      } catch (error) {
        try {
          await deleteVideoFile(savedPath)
        } catch (cleanupError) {
          console.error('Não foi possível remover vídeo após falha ao salvar:', cleanupError)
        }
        throw error
      }

      if (req.exercise.videoPath) {
        try {
          await deleteVideoFile(req.exercise.videoPath)
        } catch (error) {
          console.error('Não foi possível remover o vídeo substituído:', error)
        }
      }
      const assignmentResult = await pool.query(
        `SELECT DISTINCT pa.student_id AS "studentId"
         FROM exercises e
         JOIN plan_days pd ON pd.id = e.plan_day_id
         JOIN training_plans p ON p.id = pd.plan_id
         JOIN plan_assignments pa ON pa.plan_id = p.id
         WHERE e.library_exercise_id = $1 AND p.teacher_id = $2`,
        [req.exercise.id, req.user.id],
      )
      emitDashboardUpdated(req.user.id)
      for (const { studentId } of assignmentResult.rows) {
        emitDashboardUpdated(studentId)
      }
      return res.json({ hasVideo: true })
    } finally {
      if (temporaryPath) await removeTemporaryVideo(temporaryPath)
    }
  }),
)

router.get('/library/:exerciseId/video', authenticate, asyncHandler(async (req, res, next) => {
  const result = await pool.query(
    `SELECT video_path AS "videoPath", video_mime AS "videoMime"
     FROM exercise_library
     WHERE id = $1 AND teacher_id = $2 AND video_path IS NOT NULL AND $3 = 'teacher'`,
    [req.params.exerciseId, req.user.id, req.user.role],
  )
  const video = result.rows[0]
  if (!video) return res.status(404).json({ error: 'Vídeo não encontrado.' })

  const delivery = await getVideoDelivery(video.videoPath)
  if (delivery.url) return res.redirect(302, delivery.url)

  try {
    await access(delivery.path)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return res.status(404).json({ error: 'O arquivo de vídeo não está disponível.' })
    }
    throw error
  }

  res.setHeader('Content-Type', video.videoMime)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  return res.sendFile(delivery.path, (error) => {
    if (error) next(error)
  })
}))

async function authorizeTeacherExercise(req, res, next) {
  const result = await pool.query(
    `SELECT e.id, e.video_path AS "videoPath", p.id AS "planId"
     FROM exercises e
     JOIN plan_days pd ON pd.id = e.plan_day_id
     JOIN training_plans p ON p.id = pd.plan_id
     WHERE e.id = $1 AND p.teacher_id = $2`,
    [req.params.exerciseId, req.user.id],
  )
  if (!result.rowCount) return res.status(404).json({ error: 'Exercício não encontrado.' })
  req.exercise = result.rows[0]
  return next()
}

router.post(
  '/:exerciseId/video',
  authenticate,
  requireRole('teacher'),
  asyncHandler(authorizeTeacherExercise),
  upload.single('video'),
  asyncHandler(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Selecione um vídeo para enviar.' })

    let temporaryPath = req.file.path
    let savedPath
    try {
      const detectedType = await fileTypeFromFile(temporaryPath)
      if (
        !detectedType ||
        !allowedMimeTypes.has(detectedType.mime) ||
        !allowedExtensions.has(detectedType.ext)
      ) {
        return res.status(400).json({ error: 'O arquivo não é um vídeo MP4, WebM ou MOV válido.' })
      }

      const filename = createVideoFilename(detectedType.ext)
      await saveVideoFile(temporaryPath, filename, detectedType.mime)
      savedPath = filename
      temporaryPath = null

      let updated
      try {
        updated = await pool.query(
          `UPDATE exercises e
           SET video_path = $1, video_mime = $2
           FROM plan_days pd, training_plans p
           WHERE e.id = $3
             AND e.plan_day_id = pd.id
             AND pd.plan_id = p.id
             AND p.teacher_id = $4
           RETURNING e.id`,
          [filename, detectedType.mime, req.exercise.id, req.user.id],
        )
        if (!updated.rowCount) {
          const error = new Error('Exercício não encontrado.')
          error.statusCode = 404
          throw error
        }
      } catch (error) {
        try {
          await deleteVideoFile(savedPath)
        } catch (cleanupError) {
          console.error('Não foi possível remover vídeo após falha ao salvar:', cleanupError)
        }
        throw error
      }

      if (req.exercise.videoPath) {
        try {
          await deleteVideoFile(req.exercise.videoPath)
        } catch (error) {
          console.error('Não foi possível remover o vídeo substituído:', error)
        }
      }
      const assignmentResult = await pool.query(
        'SELECT student_id AS "studentId" FROM plan_assignments WHERE plan_id = $1',
        [req.exercise.planId],
      )
      emitDashboardUpdated(req.user.id)
      for (const { studentId } of assignmentResult.rows) {
        emitDashboardUpdated(studentId)
      }
      return res.json({ hasVideo: true })
    } finally {
      if (temporaryPath) await removeTemporaryVideo(temporaryPath)
    }
  }),
)

router.get('/:exerciseId/video', authenticate, asyncHandler(async (req, res, next) => {
  const result = await pool.query(
    `SELECT COALESCE(el.video_path, e.video_path) AS "videoPath",
            COALESCE(el.video_mime, e.video_mime) AS "videoMime"
     FROM exercises e
     JOIN plan_days pd ON pd.id = e.plan_day_id
     JOIN training_plans p ON p.id = pd.plan_id
     LEFT JOIN exercise_library el ON el.id = e.library_exercise_id
     WHERE e.id = $1
       AND COALESCE(el.video_path, e.video_path) IS NOT NULL
       AND (
         (p.teacher_id = $2 AND $3 = 'teacher')
         OR EXISTS (
           SELECT 1 FROM plan_assignments pa
           WHERE pa.plan_id = p.id AND pa.student_id = $2 AND $3 = 'student'
             AND EXISTS (
               SELECT 1 FROM teacher_students ts
               WHERE ts.teacher_id = pa.teacher_id
                 AND ts.student_id = pa.student_id
                 AND ts.is_active = TRUE
             )
         )
       )`,
    [req.params.exerciseId, req.user.id, req.user.role],
  )
  const video = result.rows[0]
  if (!video) return res.status(404).json({ error: 'Vídeo não encontrado.' })

  const delivery = await getVideoDelivery(video.videoPath)
  if (delivery.url) return res.redirect(302, delivery.url)

  try {
    await access(delivery.path)
  } catch (error) {
    if (error.code === 'ENOENT') {
      return res.status(404).json({ error: 'O arquivo de vídeo não está disponível.' })
    }
    throw error
  }

  res.setHeader('Content-Type', video.videoMime)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  return res.sendFile(delivery.path, (error) => {
    if (error) next(error)
  })
}))

export default router
