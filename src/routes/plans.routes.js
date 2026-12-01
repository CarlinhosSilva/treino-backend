import { unlink } from 'node:fs/promises'
import { Router } from 'express'
import { pool } from '../db.js'
import { asyncHandler } from '../middleware/asyncHandler.js'
import { authenticate, requireRole } from '../middleware/authenticate.js'
import { addCurrentVideoAvailability, getPlanSnapshot } from '../services/planQueries.js'
import { validatePlan } from '../services/planValidation.js'
import { emitDashboardUpdated } from '../services/realtimeServer.js'
import { videoPath } from '../services/videoStorage.js'

const router = Router()

router.get('/', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role === 'teacher') {
    const result = await pool.query(
      'SELECT id FROM training_plans WHERE teacher_id = $1 ORDER BY created_at DESC',
      [req.user.id],
    )
    const plans = await Promise.all(result.rows.map(async ({ id }) => {
      const plan = await getPlanSnapshot(pool, id)
      return plan
    }))
    return res.json({ plans })
  }

  const result = await pool.query(
    `SELECT pa.id, pa.plan_id AS "planId", pa.plan_snapshot AS snapshot,
            pa.assigned_at AS "assignedAt", u.name AS "teacherName"
     FROM plan_assignments pa
     JOIN users u ON u.id = pa.teacher_id
     WHERE pa.student_id = $1
       AND EXISTS (
         SELECT 1 FROM teacher_students ts
         WHERE ts.teacher_id = pa.teacher_id
           AND ts.student_id = pa.student_id
           AND ts.is_active = TRUE
       )
     ORDER BY pa.assigned_at DESC`,
    [req.user.id],
  )
  const plans = result.rows.map(({ id, planId, snapshot, assignedAt, teacherName }) => ({
    ...snapshot,
    id,
    planId,
    assignedAt,
    teacherName,
  }))
  return res.json({ plans: await addCurrentVideoAvailability(pool, plans) })
}))

router.delete('/:planId', authenticate, requireRole('teacher'), asyncHandler(async (req, res) => {
  const client = await pool.connect()
  let videoFilenames
  try {
    await client.query('BEGIN')
    const planResult = await client.query(
      'SELECT id FROM training_plans WHERE id = $1 AND teacher_id = $2 FOR UPDATE',
      [req.params.planId, req.user.id],
    )
    if (!planResult.rowCount) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Plano não encontrado.' })
    }

    const assignmentResult = await client.query(
      'SELECT 1 FROM plan_assignments WHERE plan_id = $1 LIMIT 1',
      [req.params.planId],
    )
    if (assignmentResult.rowCount) {
      await client.query('ROLLBACK')
      return res.status(409).json({ error: 'Não é possível excluir um plano atribuído a um aluno.' })
    }

    const videoResult = await client.query(
      `SELECT e.video_path AS "videoPath"
       FROM exercises e
       JOIN plan_days pd ON pd.id = e.plan_day_id
       WHERE pd.plan_id = $1 AND e.video_path IS NOT NULL`,
      [req.params.planId],
    )
    videoFilenames = videoResult.rows.map(({ videoPath: filename }) => filename)

    await client.query(
      'DELETE FROM training_plans WHERE id = $1 AND teacher_id = $2',
      [req.params.planId, req.user.id],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }

  emitDashboardUpdated(req.user.id)
  for (const filename of videoFilenames) {
    try {
      await unlink(videoPath(filename))
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error('Não foi possível remover vídeo após excluir plano:', error)
      }
    }
  }

  return res.json({ deleted: true })
}))

router.post('/', authenticate, requireRole('teacher'), asyncHandler(async (req, res) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {}
  const validationError = validatePlan(body)
  if (validationError) return res.status(400).json({ error: validationError })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const planResult = await client.query(
      `INSERT INTO training_plans (teacher_id, title, description)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [req.user.id, body.title.trim(), (body.description || '').trim()],
    )
    const planId = planResult.rows[0].id

    for (const [dayIndex, day] of body.days.entries()) {
      const dayResult = await client.query(
        `INSERT INTO plan_days (plan_id, title, position)
         VALUES ($1, $2, $3) RETURNING id`,
        [planId, day.title.trim(), dayIndex],
      )
      const dayId = dayResult.rows[0].id
      for (const [exerciseIndex, exercise] of day.exercises.entries()) {
        const exerciseResult = await client.query(
          `INSERT INTO exercises
             (plan_day_id, library_exercise_id, name, sets, repetitions,
              rest_seconds, instructions, position)
           SELECT $1, el.id, el.name, $3, '', $4, el.instructions, $5
           FROM exercise_library el
           WHERE el.id = $2 AND el.teacher_id = $6
           RETURNING id`,
          [
            dayId,
            exercise.libraryExerciseId,
            exercise.sets,
            exercise.restSeconds,
            exerciseIndex,
            req.user.id,
          ],
        )
        if (!exerciseResult.rowCount) {
          const error = new Error('Um dos exercícios selecionados não está mais disponível.')
          error.statusCode = 400
          throw error
        }
      }
    }

    await client.query('COMMIT')
    emitDashboardUpdated(req.user.id)
    const plan = await getPlanSnapshot(pool, planId)
    return res.status(201).json({ plan })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

router.post('/:planId/assignments', authenticate, requireRole('teacher'), asyncHandler(async (req, res) => {
  const studentId = req.body?.studentId
  if (typeof studentId !== 'string') {
    return res.status(400).json({ error: 'Selecione um aluno.' })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const planResult = await client.query(
      `SELECT id FROM training_plans
       WHERE id = $1 AND teacher_id = $2
       FOR UPDATE`,
      [req.params.planId, req.user.id],
    )
    if (!planResult.rowCount) {
      await client.query('ROLLBACK')
      return res.status(404).json({ error: 'Plano não encontrado.' })
    }

    const linkResult = await client.query(
      `SELECT 1 FROM teacher_students
       WHERE teacher_id = $1 AND student_id = $2 AND is_active = TRUE`,
      [req.user.id, studentId],
    )
    if (!linkResult.rowCount) {
      await client.query('ROLLBACK')
      return res.status(403).json({ error: 'Este aluno não está vinculado a você.' })
    }

    const snapshot = await getPlanSnapshot(client, req.params.planId)
    await client.query(
      `INSERT INTO plan_assignments (plan_id, teacher_id, student_id, plan_snapshot)
       VALUES ($1, $2, $3, $4)`,
      [req.params.planId, req.user.id, studentId, JSON.stringify(snapshot)],
    )
    await client.query('COMMIT')
    emitDashboardUpdated(req.user.id)
    emitDashboardUpdated(studentId)
    return res.status(201).json({ assigned: true })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

export default router
